import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { and, eq, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  emailJobs,
  emailLogs,
  emailTemplates,
  invoices,
  notifications,
  organizations,
  parties,
  shareLinks,
} from '../db/schema.ts';
import { formatINR } from '../shared/gst.ts';
import {
  computeIstSendTimeUtc,
  computeReminderSchedule,
  computeRetryBackoffMs,
  DEFAULT_REMINDER_CONFIG,
  escapeHtml,
  interpolateEmailTemplate,
  isWithinQuietHours,
  nextAllowedSendTime,
  normalizeReminderOffsets,
  shouldSendReminderForInvoice,
} from '../shared/scheduler-utils.ts';
import { getResolvedOrgIntegrations } from './payment-sdks.ts';
import { sendZohoCpaasEmail } from './zoho-cpaas.ts';

function sanitizeHeader(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

export function extractEmailAddress(raw: string): string {
  const cleaned = sanitizeHeader(raw);
  if (!cleaned) return '';
  const angleMatch = cleaned.match(/<([^<>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : cleaned).trim();
  return candidate.includes('@') ? candidate : '';
}

export function formatSmtpFromHeader(rawFrom: string, fallbackName: string): string {
  const cleaned = sanitizeHeader(rawFrom);
  const safeFallbackName = sanitizeHeader(fallbackName || 'VyaparFlow GST').replace(/"/g, '');
  if (!cleaned) return `"${safeFallbackName}" <billing@vyaparflow.allienticlab.in>`;
  const angleMatch = cleaned.match(/^([^<]*)<([^<>]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1].trim().replace(/^"|"$/g, '').replace(/"/g, '') || safeFallbackName;
    const email = angleMatch[2].trim();
    return `"${name}" <${email}>`;
  }
  return `"${safeFallbackName}" <${cleaned}>`;
}

function getAppBaseUrl(): string {
  return process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
    ? process.env['APP_URL'].replace(/\/$/, '')
    : 'https://vyaparflow.allienticlab.in';
}

export async function dispatchEmail(params: {
  orgId: number;
  invoiceId?: number | null;
  partyId?: number | null;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  templateEvent: string;
  cc?: string;
  bcc?: string;
  senderName?: string;
  replyTo?: string;
  attachPdfSummary?: boolean;
}) {
  const trackingId = crypto.randomBytes(10).toString('hex');
  const baseUrl = getAppBaseUrl();
  const safeSenderName = sanitizeHeader(params.senderName || 'VyaparFlow GST');
  const safeSubject = sanitizeHeader(params.subject);
  const safeRecipient = sanitizeHeader(params.recipientEmail);
  const safeCc = params.cc ? sanitizeHeader(params.cc) : '';
  const safeBcc = params.bcc ? sanitizeHeader(params.bcc) : '';
  const safeReplyTo = params.replyTo ? sanitizeHeader(params.replyTo) : '';

  const trackingPixel = `<img src="${baseUrl}/api/public/track/open/${trackingId}" width="1" height="1" alt="" style="display:none" />`;
  const wrappedHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a; background: #ffffff;">
      <div style="border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 20px;">
        <strong style="font-size: 16px; color: #4f46e5;">${escapeHtml(safeSenderName)}</strong>
      </div>
      <div style="font-size: 14px; line-height: 1.6;">
        ${params.bodyHtml}
      </div>
      ${trackingPixel}
    </div>
  `;

  let provider: 'smtp' | 'resend' | 'zoho_cpaas' | 'sandbox' = 'sandbox';
  let providerMessageId = `sbx_${crypto.randomBytes(8).toString('hex')}`;
  let status: 'sent' | 'delivered' | 'failed' = 'delivered';
  let errorMessage = '';

  const integrations = await getResolvedOrgIntegrations(params.orgId);
  const resendKey = integrations.emailProvider === 'resend' || (!integrations.smtpHost && !integrations.zohoCpaasApiKey && integrations.resendApiKey)
    ? integrations.resendApiKey
    : '';
  const smtpHost = integrations.smtpHost;
  const smtpUser = integrations.smtpUser;
  const smtpPass = integrations.smtpPass;
  const smtpPort = integrations.smtpPort || 587;
  const rawFrom =
    integrations.smtpFrom ||
    integrations.zohoCpaasFromEmail ||
    (smtpUser.includes('@') ? smtpUser : '') ||
    'billing@vyaparflow.allienticlab.in';
  const smtpFromHeader = formatSmtpFromHeader(rawFrom, safeSenderName);
  const smtpFromEmail = extractEmailAddress(rawFrom) || 'billing@vyaparflow.allienticlab.in';

  const hasSmtp = Boolean(smtpHost && smtpUser && smtpPass);
  const hasZohoApi = Boolean(integrations.zohoCpaasApiKey);
  const hasResend = Boolean(resendKey);

  try {
    if (integrations.emailProvider === 'smtp' && hasSmtp) {
      provider = 'smtp';
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        requireTLS: smtpPort !== 465,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 20_000,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      const info = await transporter.sendMail({
        from: smtpFromHeader,
        to: safeRecipient,
        cc: safeCc || undefined,
        bcc: safeBcc || undefined,
        replyTo: safeReplyTo || undefined,
        subject: safeSubject,
        html: wrappedHtml,
      });
      providerMessageId = info.messageId || providerMessageId;
      status = 'sent';
    } else if (integrations.emailProvider === 'zoho_cpaas' && hasZohoApi) {
      provider = 'zoho_cpaas';
      const result = await sendZohoCpaasEmail({
        region: integrations.zohoCpaasRegion,
        apiKey: integrations.zohoCpaasApiKey,
        fromEmail: integrations.zohoCpaasFromEmail || smtpFromEmail,
        fromName: params.senderName || integrations.zohoCpaasFromName || 'VyaparFlow GST',
        to: safeRecipient,
        cc: safeCc || undefined,
        bcc: safeBcc || undefined,
        replyTo: safeReplyTo || undefined,
        subject: safeSubject,
        htmlBody: wrappedHtml,
        clientReference: trackingId,
      });
      if (!result.ok) {
        throw new Error(result.error || 'Zoho CPaaS email dispatch failed');
      }
      providerMessageId = result.messageId || providerMessageId;
      status = 'sent';
    } else if (integrations.emailProvider === 'resend' && hasResend) {
      provider = 'resend';
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: smtpFromEmail,
          to: [safeRecipient],
          cc: safeCc ? safeCc.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
          bcc: safeBcc ? safeBcc.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
          reply_to: safeReplyTo || undefined,
          subject: safeSubject,
          html: wrappedHtml,
        }),
      });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`Resend HTTP ${resp.status}: ${text}`);
      }
      const data = (await resp.json()) as { id?: string };
      providerMessageId = data.id || providerMessageId;
      status = 'sent';
    } else if (hasSmtp) {
      provider = 'smtp';
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        requireTLS: smtpPort !== 465,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 20_000,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      const info = await transporter.sendMail({
        from: smtpFromHeader,
        to: safeRecipient,
        cc: safeCc || undefined,
        bcc: safeBcc || undefined,
        replyTo: safeReplyTo || undefined,
        subject: safeSubject,
        html: wrappedHtml,
      });
      providerMessageId = info.messageId || providerMessageId;
      status = 'sent';
    }
  } catch (err) {
    status = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Email provider failed';
    console.error('Email dispatch error:', err);
  }

  const [logRow] = await db
    .insert(emailLogs)
    .values({
      orgId: params.orgId,
      invoiceId: params.invoiceId ?? null,
      partyId: params.partyId ?? null,
      templateEvent: params.templateEvent,
      recipientEmail: params.recipientEmail,
      subject: params.subject,
      status,
      provider,
      providerMessageId,
      trackingId,
      errorMessage,
      sentAt: status === 'failed' ? null : new Date(),
    })
    .returning();

  await db.insert(notifications).values({
    orgId: params.orgId,
    title: status === 'failed' ? 'Email Delivery Failed' : 'Email Sent',
    message:
      status === 'failed'
        ? `Failed to send "${params.subject}" to ${params.recipientEmail}: ${errorMessage}`
        : `Sent "${params.subject}" to ${params.recipientEmail} via ${provider}.`,
    category: status === 'failed' ? 'error' : 'success',
    linkView: 'notifications',
  });

  return logRow;
}

export async function scheduleInvoiceReminders(
  orgId: number,
  invoiceId: number,
): Promise<{ scheduled: number; cancelled: number }> {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!org || !inv) return { scheduled: 0, cancelled: 0 };

  // Always cancel any stale pending jobs for this invoice first
  const cancelledRows = await db
    .update(emailJobs)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(and(eq(emailJobs.invoiceId, invoiceId), eq(emailJobs.status, 'pending')))
    .returning({ id: emailJobs.id });
  const cancelled = cancelledRows.length;

  const [party] = await db.select().from(parties).where(eq(parties.id, inv.partyId));
  if (!party || !party.remindersEnabled) return { scheduled: 0, cancelled };

  const cfg = org.reminderConfig ?? DEFAULT_REMINDER_CONFIG;
  if (!cfg.enabled) return { scheduled: 0, cancelled };

  if (
    !shouldSendReminderForInvoice({
      status: inv.status,
      balanceDue: inv.balanceDue,
      customerRemindersEnabled: party.remindersEnabled,
    })
  ) {
    return { scheduled: 0, cancelled };
  }

  const normalizedOffsets = normalizeReminderOffsets(cfg.offsets);
  const targets = computeReminderSchedule(inv.dueDate, normalizedOffsets);
  const sendHourIst = typeof cfg.sendHourIst === 'number' ? cfg.sendHourIst : 9;
  const now = new Date();
  const rowsToInsert = targets
    .map((t) => {
      const targetDate = computeIstSendTimeUtc(t.triggerDate, sendHourIst);
      if (targetDate.getTime() < now.getTime() - 86400_000) return null;
      const safeSend = nextAllowedSendTime(
        targetDate < now ? now : targetDate,
        cfg.quietHoursStart,
        cfg.quietHoursEnd,
      );
      return {
        orgId,
        invoiceId,
        partyId: party.id,
        jobType: 'reminder',
        offsetDays: t.offsetDays,
        scheduledFor: safeSend,
        status: 'pending',
        payload: { label: t.label },
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rowsToInsert.length > 0) {
    await db.insert(emailJobs).values(rowsToInsert);
  }
  return { scheduled: rowsToInsert.length, cancelled };
}

let isQueueRunning = false;

export async function processEmailJobQueue(orgIdFilter?: number): Promise<{ processed: number; deferred: number; failed: number }> {
  if (!orgIdFilter && isQueueRunning) {
    return { processed: 0, deferred: 0, failed: 0 };
  }
  if (!orgIdFilter) isQueueRunning = true;

  try {
  const now = new Date();
  const dueJobs = await db
    .select()
    .from(emailJobs)
    .where(
      orgIdFilter
        ? and(eq(emailJobs.orgId, orgIdFilter), eq(emailJobs.status, 'pending'), lte(emailJobs.scheduledFor, now))
        : and(eq(emailJobs.status, 'pending'), lte(emailJobs.scheduledFor, now)),
    );

  let processed = 0;
  let deferred = 0;
  let failed = 0;

  for (const job of dueJobs.slice(0, 20)) {
    try {
      const [org] = await db.select().from(organizations).where(eq(organizations.id, job.orgId));
      if (!org) {
        await db.update(emailJobs).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(emailJobs.id, job.id));
        continue;
      }
      const cfg = org.reminderConfig ?? DEFAULT_REMINDER_CONFIG;
      if (isWithinQuietHours(now, cfg.quietHoursStart, cfg.quietHoursEnd)) {
        const nextTime = nextAllowedSendTime(now, cfg.quietHoursStart, cfg.quietHoursEnd);
        await db.update(emailJobs).set({ scheduledFor: nextTime, updatedAt: new Date() }).where(eq(emailJobs.id, job.id));
        deferred++;
        continue;
      }

      if (!job.invoiceId || !job.partyId) {
        await db.update(emailJobs).set({ status: 'completed', updatedAt: new Date() }).where(eq(emailJobs.id, job.id));
        continue;
      }

      const [inv] = await db.select().from(invoices).where(eq(invoices.id, job.invoiceId));
      const [party] = await db.select().from(parties).where(eq(parties.id, job.partyId));

      if (
        !inv ||
        !party ||
        !party.email ||
        !shouldSendReminderForInvoice({
          status: inv.status,
          balanceDue: inv.balanceDue,
          customerRemindersEnabled: party.remindersEnabled,
        })
      ) {
        await db.update(emailJobs).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(emailJobs.id, job.id));
        continue;
      }

      const eventKey = job.offsetDays <= 0 ? 'due_soon' : 'overdue';
      const tplList = await db
        .select()
        .from(emailTemplates)
        .where(and(eq(emailTemplates.orgId, org.id), eq(emailTemplates.eventKey, eventKey)));
      const tpl = tplList[0];

      // Find or create share link
      let [share] = await db
        .select()
        .from(shareLinks)
        .where(and(eq(shareLinks.orgId, org.id), eq(shareLinks.docType, 'invoice'), eq(shareLinks.docId, inv.id), eq(shareLinks.revoked, false)));
      if (!share) {
        [share] = await db
          .insert(shareLinks)
          .values({
            orgId: org.id,
            docType: 'invoice',
            docId: inv.id,
            token: `inv-share-${crypto.randomBytes(8).toString('hex')}`,
          })
          .returning();
      }

      const payLink = `${getAppBaseUrl()}/?share=${share.token}`;
      const vars = {
        customer: party.companyName || party.name,
        invoice_no: inv.invoiceNumber,
        amount: formatINR(inv.balanceDue, inv.currency),
        due_date: inv.dueDate,
        pay_link: payLink,
        business_name: org.name,
      };

      const subject = interpolateEmailTemplate(
        tpl?.subject ?? `Reminder: Invoice {{invoice_no}} ({{amount}})`,
        vars,
        false,
      );
      const bodyHtml = interpolateEmailTemplate(
        tpl?.bodyHtml ?? `<p>Dear {{customer}},</p><p>Invoice {{invoice_no}} for {{amount}} is due on {{due_date}}.</p><p><a href="{{pay_link}}">View & Pay</a></p>`,
        vars,
        true,
      );

      await dispatchEmail({
        orgId: org.id,
        invoiceId: inv.id,
        partyId: party.id,
        recipientEmail: party.email,
        subject,
        bodyHtml,
        templateEvent: eventKey,
        senderName: tpl?.senderName || org.name,
        replyTo: tpl?.replyTo || org.email,
      });

      await db.update(emailJobs).set({ status: 'completed', updatedAt: new Date() }).where(eq(emailJobs.id, job.id));
      processed++;
    } catch (err) {
      const nextAttempts = job.attempts + 1;
      const exhausted = nextAttempts >= job.maxAttempts;
      const backoffMs = computeRetryBackoffMs(nextAttempts);
      await db
        .update(emailJobs)
        .set({
          attempts: nextAttempts,
          status: exhausted ? 'failed' : 'pending',
          scheduledFor: new Date(Date.now() + backoffMs),
          lastError: err instanceof Error ? err.message : 'Job failed',
          updatedAt: new Date(),
        })
        .where(eq(emailJobs.id, job.id));
      failed++;
    }
  }

  return { processed, deferred, failed };
  } finally {
    if (!orgIdFilter) isQueueRunning = false;
  }
}

let schedulerInterval: ReturnType<typeof setInterval> | null = null;

export function startEmailScheduler() {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(() => {
    processEmailJobQueue().catch((err) => {
      console.error('Background email scheduler cycle error:', err);
    });
  }, 60_000);
  schedulerInterval.unref();
}

export function stopEmailScheduler() {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
}
