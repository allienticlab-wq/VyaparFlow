import crypto from 'crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { organizations, subscriptionInvoices, subscriptions, users } from '../db/schema.ts';
import { formatINR } from '../shared/gst.ts';
import { getPlanById, getPlanPriceInr, type BillingCycle, type PlanId } from '../shared/plans.ts';
import { escapeHtml } from '../shared/scheduler-utils.ts';
import { dispatchEmail } from './mailer.ts';

function getAppBaseUrl(): string {
  return process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
    ? process.env['APP_URL'].replace(/\/$/, '')
    : 'https://vyaparflow.allienticlab.in';
}

export async function getPlatformAdminOrgId(): Promise<number | null> {
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isPlatformAdmin, true))
    .orderBy(users.id)
    .limit(1);

  if (admins.length > 0) {
    const orgs = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.ownerUserId, admins[0]!.id))
      .orderBy(organizations.id)
      .limit(1);
    if (orgs[0]?.id) return orgs[0].id;
  }

  const fallbackOrgs = await db
    .select({ id: organizations.id })
    .from(organizations)
    .orderBy(organizations.id)
    .limit(1);
  return fallbackOrgs[0]?.id ?? null;
}

export async function sendPlatformEmail(params: {
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  templateEvent: string;
  senderName?: string;
}) {
  const adminOrgId = await getPlatformAdminOrgId();
  if (!adminOrgId) {
    console.warn('No platform admin org found for SaaS email dispatch');
    return null;
  }
  return dispatchEmail({
    orgId: adminOrgId,
    recipientEmail: params.recipientEmail,
    subject: params.subject,
    bodyHtml: params.bodyHtml,
    templateEvent: params.templateEvent,
    senderName: params.senderName || 'VyaparFlow GST',
  });
}

export async function sendWelcomeEmail(params: {
  name: string;
  email: string;
  businessName: string;
  planId: PlanId;
  trialEndsAt?: Date | null;
}) {
  const plan = getPlanById(params.planId);
  const baseUrl = getAppBaseUrl();
  const safeName = escapeHtml(params.name || 'Founder');
  const safeBiz = escapeHtml(params.businessName || 'your business');
  const safePlan = escapeHtml(plan.name);
  const trialLine =
    plan.id === 'free'
      ? `Your workspace is active on the <strong>Free Forever</strong> plan (up to ${plan.limits.invoicesPerMonth} GST invoices/month, ₹0 cost).`
      : `Your 14-day free trial on the <strong>${safePlan}</strong> plan is active${params.trialEndsAt ? ` until <strong>${params.trialEndsAt.toISOString().slice(0, 10)}</strong>` : ''}.`;

  const bodyHtml = `
    <h2 style="margin: 0 0 12px; color: #0f172a; font-size: 20px;">Welcome to VyaparFlow GST, ${safeName}!</h2>
    <p style="margin: 0 0 14px; color: #334155;">
      Your business workspace <strong>${safeBiz}</strong> is ready. ${trialLine}
    </p>
    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 16px 0;">
      <div style="font-weight: 600; color: #0f172a; margin-bottom: 8px;">Quick-Start Checklist</div>
      <ol style="margin: 0; padding-left: 18px; color: #475569; line-height: 1.75;">
        <li>Add your <strong>Bank Details &amp; UPI QR ID</strong> in <em>Org Settings</em> so customers can pay you directly.</li>
        <li>Enter your GSTIN (optional) to auto-detect CGST, SGST, and IGST rates on every invoice.</li>
        <li>Create and share your first GST tax invoice via PDF, WhatsApp, or Email.</li>
        <li>Download <strong>GSTR-1 B2B, B2C &amp; HSN Excel/CSV</strong> reports anytime from <em>Reports</em>.</li>
      </ol>
    </div>
    <p style="margin: 18px 0;">
      <a href="${escapeHtml(baseUrl)}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 8px; font-weight: 600; font-size: 14px;">
        Open My Workspace
      </a>
    </p>
    <p style="margin: 14px 0 0; font-size: 12px; color: #64748b;">
      Need help getting started? Simply reply to this email.
    </p>
  `;

  return sendPlatformEmail({
    recipientEmail: params.email,
    subject: `Welcome to VyaparFlow GST — ${params.businessName} is ready`,
    bodyHtml,
    templateEvent: 'saas_welcome',
  });
}

export async function createSubscriptionRenewalInvoiceAndEmail(params: {
  orgId: number;
  planId?: PlanId;
  billingCycle?: BillingCycle;
  dueDays?: number;
  notes?: string;
  markPastDueIfExpired?: boolean;
}) {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, params.orgId));
  if (!org) throw new Error('Organization not found');

  const [owner] = await db.select().from(users).where(eq(users.id, org.ownerUserId));
  if (!owner || !owner.email) throw new Error('Organization owner email not found');

  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, org.id));
  if (!sub) throw new Error('Subscription record not found for organization');

  const targetPlanId: PlanId =
    params.planId ?? (sub.planId === 'free' ? 'starter' : (sub.planId as PlanId));
  if (targetPlanId === 'free') {
    throw new Error('Cannot issue a payment invoice for the ₹0 Free plan. Select Starter, Growth, or Enterprise.');
  }
  const billingCycle: BillingCycle = params.billingCycle ?? (sub.billingCycle === 'annual' ? 'annual' : 'monthly');
  const plan = getPlanById(targetPlanId);

  const subtotalInr = getPlanPriceInr(targetPlanId, billingCycle);
  const gstInr = Math.round(subtotalInr * 0.18 * 100) / 100;
  const totalInr = Math.round((subtotalInr + gstInr) * 100) / 100;

  const dueDays = Math.max(1, Math.min(60, params.dueDays ?? 7));
  const dueDateObj = new Date(Date.now() + dueDays * 86400_000);
  const dueDate = dueDateObj.toISOString().slice(0, 10);
  const receiptNumber = `VF-REN-${new Date().getFullYear().toString().slice(-2)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const notes =
    params.notes?.trim() ||
    `Subscription renewal for ${plan.name} (${billingCycle}) — ${org.name}`;

  const [createdInvoice] = await db
    .insert(subscriptionInvoices)
    .values({
      orgId: org.id,
      subscriptionId: sub.id,
      receiptNumber,
      planId: targetPlanId,
      billingCycle,
      subtotalInr,
      gstInr,
      totalInr,
      paymentProvider: 'pending',
      gatewayRef: '',
      status: 'pending',
      dueDate,
      notes,
      emailedAt: new Date(),
      paidAt: null,
    })
    .returning();

  const now = new Date();
  if (params.markPastDueIfExpired && new Date(sub.currentPeriodEnd).getTime() <= now.getTime()) {
    await db
      .update(subscriptions)
      .set({ status: 'past_due', updatedAt: now })
      .where(eq(subscriptions.id, sub.id));
  }

  const baseUrl = getAppBaseUrl();
  const bodyHtml = `
    <h2 style="margin: 0 0 10px; color: #0f172a; font-size: 20px;">Subscription Renewal Invoice</h2>
    <p style="margin: 0 0 14px; color: #334155;">
      Hi ${escapeHtml(owner.name || 'Customer')},<br />
      Your VyaparFlow GST subscription for <strong>${escapeHtml(org.name)}</strong> is due for renewal. Please complete payment by <strong>${escapeHtml(dueDate)}</strong> to avoid service interruption.
    </p>
    <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; border: 1px solid #e2e8f0;">
      <tbody>
        <tr style="background: #f8fafc;">
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Invoice Number</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-weight: 600; text-align: right;">${escapeHtml(receiptNumber)}</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Plan &amp; Cycle</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">${escapeHtml(plan.name)} (${escapeHtml(billingCycle)})</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Subtotal</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">${escapeHtml(formatINR(subtotalInr))}</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">GST (18%)</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">${escapeHtml(formatINR(gstInr))}</td>
        </tr>
        <tr style="background: #eef2ff;">
          <td style="padding: 10px 12px; font-weight: 700; color: #0f172a;">Total Payable</td>
          <td style="padding: 10px 12px; font-weight: 700; color: #4f46e5; text-align: right; font-size: 15px;">${escapeHtml(formatINR(totalInr))}</td>
        </tr>
      </tbody>
    </table>
    <p style="margin: 18px 0;">
      <a href="${escapeHtml(baseUrl)}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 8px; font-weight: 600; font-size: 14px;">
        Pay via PayU / Zoho Payments
      </a>
    </p>
    <p style="margin: 10px 0 0; font-size: 12px; color: #64748b;">
      Sign in and open <strong>Plans &amp; Billing</strong> to pay this pending invoice immediately and renew your workspace.
    </p>
  `;

  const emailLog = await sendPlatformEmail({
    recipientEmail: owner.email,
    subject: `Action Required: Renewal Invoice ${receiptNumber} (${formatINR(totalInr)}) — ${org.name}`,
    bodyHtml,
    templateEvent: 'saas_renewal_invoice',
  });

  return {
    invoice: createdInvoice,
    emailSentTo: owner.email,
    emailStatus: emailLog?.status ?? 'skipped',
    emailProvider: emailLog?.provider ?? 'sandbox',
  };
}

export async function sendDowngradedToFreeEmail(params: {
  name: string;
  email: string;
  businessName: string;
  previousPlanId: PlanId;
}) {
  const prevPlan = getPlanById(params.previousPlanId);
  const baseUrl = getAppBaseUrl();
  const safeName = escapeHtml(params.name || 'Customer');
  const safeBiz = escapeHtml(params.businessName || 'your business');
  const bodyHtml = `
    <h2 style="margin: 0 0 10px; color: #0f172a; font-size: 20px;">Plan Moved to Free Forever</h2>
    <p style="margin: 0 0 14px; color: #334155;">
      Hi ${safeName},<br />
      Your <strong>${escapeHtml(prevPlan.name)}</strong> subscription for <strong>${safeBiz}</strong> has expired without payment, so we have automatically moved your workspace to our <strong>Free Forever (₹0/mo)</strong> plan.
    </p>
    <p style="margin: 0 0 14px; color: #334155;">
      All your invoices, customers, and GST reports remain completely safe and accessible (up to 25 invoices/month on Free Forever). You can upgrade back anytime from <strong>Plans &amp; Billing</strong>.
    </p>
    <p style="margin: 18px 0;">
      <a href="${escapeHtml(baseUrl)}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 8px; font-weight: 600; font-size: 14px;">
        Open Workspace &amp; Upgrade
      </a>
    </p>
    <p style="margin: 10px 0 0; font-size: 12px; color: #64748b;">
      VyaparFlow GST · Allientic Lab Technologies
    </p>
  `;
  return sendPlatformEmail({
    recipientEmail: params.email,
    subject: `Your plan for ${params.businessName} has moved to Free Forever`,
    bodyHtml,
    templateEvent: 'saas_downgraded_free',
    senderName: 'VyaparFlow GST · Allientic Lab Technologies',
  });
}

export async function resendSubscriptionInvoiceEmail(invoiceId: number) {
  const [inv] = await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, invoiceId));
  if (!inv) throw new Error('Subscription invoice not found');
  const [org] = await db.select().from(organizations).where(eq(organizations.id, inv.orgId));
  if (!org) throw new Error('Organization not found');
  const [owner] = await db.select().from(users).where(eq(users.id, org.ownerUserId));
  if (!owner?.email) throw new Error('Organization owner email not found');

  const plan = getPlanById(inv.planId as PlanId);
  const baseUrl = getAppBaseUrl();
  const bodyHtml = `
    <h2 style="margin: 0 0 10px; color: #0f172a; font-size: 20px;">Reminder: Subscription Renewal Invoice</h2>
    <p style="margin: 0 0 14px; color: #334155;">
      Hi ${escapeHtml(owner.name || 'Customer')},<br />
      This is a reminder for your subscription invoice <strong>${escapeHtml(inv.receiptNumber)}</strong> for <strong>${escapeHtml(org.name)}</strong>.
    </p>
    <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; border: 1px solid #e2e8f0;">
      <tbody>
        <tr style="background: #f8fafc;">
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Invoice Number</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-weight: 600; text-align: right;">${escapeHtml(inv.receiptNumber)}</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Plan &amp; Cycle</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">${escapeHtml(plan.name)} (${escapeHtml(inv.billingCycle)})</td>
        </tr>
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Due Date</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; text-align: right;">${escapeHtml(inv.dueDate || 'Due now')}</td>
        </tr>
        <tr style="background: #eef2ff;">
          <td style="padding: 10px 12px; font-weight: 700; color: #0f172a;">Total Payable (incl. 18% GST)</td>
          <td style="padding: 10px 12px; font-weight: 700; color: #4f46e5; text-align: right; font-size: 15px;">${escapeHtml(formatINR(Number(inv.totalInr || 0)))}</td>
        </tr>
      </tbody>
    </table>
    <p style="margin: 18px 0;">
      <a href="${escapeHtml(baseUrl)}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 8px; font-weight: 600; font-size: 14px;">
        Pay Invoice Now
      </a>
    </p>
  `;

  const emailLog = await sendPlatformEmail({
    recipientEmail: owner.email,
    subject: `Reminder: Invoice ${inv.receiptNumber} (${formatINR(Number(inv.totalInr || 0))}) — ${org.name}`,
    bodyHtml,
    templateEvent: 'saas_renewal_reminder',
    senderName: 'VyaparFlow GST · Allientic Lab Technologies',
  });

  await db
    .update(subscriptionInvoices)
    .set({ emailedAt: new Date() })
    .where(eq(subscriptionInvoices.id, inv.id));

  return {
    emailSentTo: owner.email,
    status: emailLog?.status ?? 'skipped',
  };
}

export async function syncSubscriptionPrices() {
  const allSubs = await db.select().from(subscriptions);
  let updatedCount = 0;
  for (const sub of allSubs) {
    const planId = (sub.planId || 'free') as PlanId;
    const cycle: BillingCycle = sub.billingCycle === 'annual' ? 'annual' : 'monthly';
    const expectedPrice = planId === 'free' ? 0 : getPlanPriceInr(planId, cycle);
    if (Number(sub.priceInr || 0) !== expectedPrice) {
      await db
        .update(subscriptions)
        .set({ priceInr: expectedPrice, updatedAt: new Date() })
        .where(eq(subscriptions.id, sub.id));
      updatedCount += 1;
    }
  }
  return { checked: allSubs.length, updatedCount };
}

export async function runExpiringSubscriptionCheck(params?: { withinDays?: number }) {
  const withinDays = Math.max(0, Math.min(30, params?.withinDays ?? 5));
  const nowMs = Date.now();
  const cutoff = nowMs + withinDays * 86400_000;

  const allSubs = await db
    .select()
    .from(subscriptions)
    .where(inArray(subscriptions.status, ['trialing', 'active', 'past_due']))
    .orderBy(desc(subscriptions.id));

  const results: Array<{
    orgId: number;
    receiptNumber: string;
    emailSentTo: string;
    totalInr: number;
  }> = [];
  const downgraded: Array<{
    orgId: number;
    previousPlanId: PlanId;
    emailSentTo: string;
  }> = [];

  for (const sub of allSubs) {
    if (sub.planId === 'free') continue;
    const endTime = new Date(sub.currentPeriodEnd).getTime();

    // Auto-downgrade expired unpaid subscriptions & trials to Free Forever with email notice
    if (endTime <= nowMs) {
      const previousPlanId = sub.planId as PlanId;
      await db
        .update(subscriptions)
        .set({
          planId: 'free',
          billingCycle: 'monthly',
          status: 'active',
          priceInr: 0,
          autoRenew: false,
          currentPeriodStart: new Date(nowMs),
          currentPeriodEnd: new Date(nowMs + 3650 * 86400_000),
          updatedAt: new Date(nowMs),
        })
        .where(eq(subscriptions.id, sub.id));

      try {
        const [org] = await db.select().from(organizations).where(eq(organizations.id, sub.orgId));
        const [owner] = org
          ? await db.select().from(users).where(eq(users.id, org.ownerUserId))
          : [];
        if (org && owner?.email) {
          await sendDowngradedToFreeEmail({
            name: owner.name || 'Customer',
            email: owner.email,
            businessName: org.name,
            previousPlanId,
          });
          downgraded.push({
            orgId: sub.orgId,
            previousPlanId,
            emailSentTo: owner.email,
          });
        }
      } catch (err) {
        console.error(`Downgrade email failed for org ${sub.orgId}:`, err);
      }
      continue;
    }

    if (endTime > cutoff) continue;

    // Avoid duplicate pending invoices for the same org
    const existingPending = await db
      .select({ id: subscriptionInvoices.id })
      .from(subscriptionInvoices)
      .where(
        and(
          eq(subscriptionInvoices.orgId, sub.orgId),
          inArray(subscriptionInvoices.status, ['pending', 'overdue']),
        ),
      )
      .limit(1);
    if (existingPending.length > 0) continue;

    try {
      const out = await createSubscriptionRenewalInvoiceAndEmail({
        orgId: sub.orgId,
        planId: sub.planId as PlanId,
        billingCycle: sub.billingCycle === 'annual' ? 'annual' : 'monthly',
        dueDays: 7,
        markPastDueIfExpired: false,
      });
      if (out.invoice) {
        results.push({
          orgId: sub.orgId,
          receiptNumber: out.invoice.receiptNumber,
          emailSentTo: out.emailSentTo,
          totalInr: out.invoice.totalInr,
        });
      }
    } catch (err) {
      console.error(`Auto-renewal invoice failed for org ${sub.orgId}:`, err);
    }
  }

  return {
    checked: allSubs.length,
    invoicesSent: results.length,
    downgradedCount: downgraded.length,
    results,
    downgraded,
  };
}

export async function sendPasswordResetEmail(params: {
  name: string;
  email: string;
  resetUrl: string;
}) {
  const safeName = escapeHtml(params.name || 'User');
  const safeUrl = escapeHtml(params.resetUrl);
  const bodyHtml = `
    <h2 style="margin: 0 0 10px; color: #0f172a; font-size: 20px;">Reset Your Password</h2>
    <p style="margin: 0 0 14px; color: #334155;">
      Hi ${safeName}, we received a request to reset the password for your VyaparFlow GST account. Click the button below to choose a new password. This link expires in <strong>30 minutes</strong>.
    </p>
    <p style="margin: 18px 0;">
      <a href="${safeUrl}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 8px; font-weight: 600; font-size: 14px;">
        Reset Password
      </a>
    </p>
    <p style="margin: 14px 0 0; font-size: 12px; color: #64748b;">
      If you did not request a password reset, you can safely ignore this email — your account stays secure.
    </p>
  `;
  return sendPlatformEmail({
    recipientEmail: params.email,
    subject: 'Reset your VyaparFlow GST password',
    bodyHtml,
    templateEvent: 'saas_password_reset',
    senderName: 'VyaparFlow GST · Allientic Lab Technologies',
  });
}

let renewalBootTimer: ReturnType<typeof setTimeout> | null = null;
let renewalIntervalTimer: ReturnType<typeof setInterval> | null = null;
let renewalRunning = false;

async function executeScheduledRenewalCheck() {
  if (renewalRunning) return;
  renewalRunning = true;
  try {
    await syncSubscriptionPrices();
    const report = await runExpiringSubscriptionCheck({ withinDays: 5 });
    if (report.invoicesSent > 0 || report.downgradedCount > 0) {
      console.log(
        `Daily renewal check: emailed ${report.invoicesSent} renewal invoice(s), downgraded ${report.downgradedCount} expired plan(s) to Free Forever.`,
      );
    }
  } catch (err) {
    console.error('Daily renewal check error:', err);
  } finally {
    renewalRunning = false;
  }
}

export function startRenewalScheduler() {
  if (renewalBootTimer || renewalIntervalTimer) return;
  // Sync stale pricing immediately & run check shortly after startup
  renewalBootTimer = setTimeout(() => {
    void executeScheduledRenewalCheck();
  }, 30_000);
  renewalBootTimer.unref?.();

  // Repeat every 24 hours automatically
  renewalIntervalTimer = setInterval(() => {
    void executeScheduledRenewalCheck();
  }, 24 * 60 * 60_000);
  renewalIntervalTimer.unref?.();
}

export function stopRenewalScheduler() {
  if (renewalBootTimer) {
    clearTimeout(renewalBootTimer);
    renewalBootTimer = null;
  }
  if (renewalIntervalTimer) {
    clearInterval(renewalIntervalTimer);
    renewalIntervalTimer = null;
  }
}

