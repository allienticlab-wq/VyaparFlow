import { and, eq, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  invoiceItems,
  invoices,
  notifications,
  numberSeries,
  organizations,
  parties,
  recurringRules,
} from '../db/schema.ts';
import {
  calculateInvoiceTotals,
  formatINR,
  formatInvoiceSeriesNumber,
  getIndianFinancialYear,
} from '../shared/gst.ts';
import {
  addDaysIso,
  computeDerivedIntervalDays,
  computeNextRunDate,
  evaluatePostRunLifecycle,
  parseRecurringTemplatePayload,
  renderRecurringSubject,
} from '../shared/recurring.ts';
import { escapeHtml } from '../shared/scheduler-utils.ts';
import { dispatchEmail, scheduleInvoiceReminders } from './mailer.ts';

export async function generateInvoiceFromRecurringRule(
  ruleId: number,
  options: {
    orgId?: number;
    triggeredBy?: 'scheduler' | 'manual';
    actorEmail?: string;
    actorRole?: string;
  } = {},
): Promise<{
  invoice: typeof invoices.$inferSelect;
  nextRunDate: string;
  nextStatus: 'active' | 'paused';
  emailDispatched: boolean;
  remindersScheduled: number;
} | null> {
  const triggeredBy = options.triggeredBy ?? 'scheduler';
  const whereClause = options.orgId
    ? and(eq(recurringRules.id, ruleId), eq(recurringRules.orgId, options.orgId))
    : eq(recurringRules.id, ruleId);

  const [rule] = await db.select().from(recurringRules).where(whereClause);
  if (!rule) return null;

  const [org] = await db.select().from(organizations).where(eq(organizations.id, rule.orgId));
  if (!org) return null;

  const [party] = await db
    .select()
    .from(parties)
    .where(and(eq(parties.id, rule.partyId), eq(parties.orgId, rule.orgId)));

  const parsed = parseRecurringTemplatePayload(rule);
  if (parsed.items.length === 0) {
    throw new Error('Recurring profile has no line items.');
  }

  const today = new Date().toISOString().slice(0, 10);
  const fy = getIndianFinancialYear(today);
  const seriesPrefix = parsed.dispatch.seriesPrefix || 'VF';
  const isFinalized = parsed.dispatch.mode !== 'draft_only';
  const initialStatus = isFinalized ? 'sent' : 'draft';
  const dueDate = addDaysIso(today, parsed.dispatch.paymentTermsDays);
  const placeOfSupplyCode = party?.stateCode ?? org.stateCode;

  const calc = calculateInvoiceTotals({
    supplierStateCode: org.stateCode,
    placeOfSupplyCode,
    isComposition: org.isComposition,
    pricingMode: parsed.dispatch.pricingMode,
    items: parsed.items.map((it) => ({
      itemId: it.itemId ?? null,
      name: it.name || 'Service',
      description: it.description ?? '',
      hsnSac: it.hsnSac || '9983',
      quantity: Number(it.quantity) || 1,
      unit: it.unit || 'NOS',
      unitPrice: Number(it.unitPrice) || 0,
      discountType: it.discountType ?? 'percent',
      discountValue: Number(it.discountValue ?? it.discountPct ?? 0) || 0,
      gstRate: Number(it.gstRate) || 0,
      cessRate: Number(it.cessRate) || 0,
      taxTreatment: it.taxTreatment ?? 'taxable',
    })),
  });

  // Base date for next cycle: keep schedule anchored on rule.nextRunDate during scheduled runs
  // (avoids calendar drift if the server ticks slightly late), fallback to today for manual runs or very stale dates.
  const anchorDate =
    triggeredBy === 'scheduler' && rule.nextRunDate && rule.nextRunDate <= today
      ? rule.nextRunDate
      : today;
  let nextRunDate = computeNextRunDate(anchorDate, parsed.schedule.frequency, parsed.schedule.intervalCount);
  // Ensure scheduled catch-up advances past today if server was offline for multiple cycles
  if (triggeredBy === 'scheduler' && nextRunDate <= today) {
    nextRunDate = computeNextRunDate(today, parsed.schedule.frequency, parsed.schedule.intervalCount);
  }
  const newRunCount = parsed.schedule.runCount + 1;
  const lifecycle = evaluatePostRunLifecycle({
    nextRunDate,
    endDate: parsed.schedule.endDate,
    runCount: newRunCount,
    maxRuns: parsed.schedule.maxRuns,
  });

  const { inv } = await db.transaction(async (tx) => {
    const [existingSeries] = await tx
      .select()
      .from(numberSeries)
      .where(
        and(
          eq(numberSeries.orgId, org.id),
          eq(numberSeries.docType, 'invoice'),
          eq(numberSeries.financialYear, fy),
        ),
      )
      .limit(1)
      .for('update');

    let invoiceNumber: string;
    if (existingSeries) {
      const seqNum = existingSeries.nextNumber;
      await tx
        .update(numberSeries)
        .set({ nextNumber: seqNum + 1 })
        .where(eq(numberSeries.id, existingSeries.id));
      invoiceNumber = formatInvoiceSeriesNumber(seriesPrefix || existingSeries.prefix, fy, seqNum);
    } else {
      await tx.insert(numberSeries).values({
        orgId: org.id,
        docType: 'invoice',
        prefix: seriesPrefix,
        financialYear: fy,
        nextNumber: 2,
      });
      invoiceNumber = formatInvoiceSeriesNumber(seriesPrefix, fy, 1);
    }

    const defaultNote = `Auto-generated from recurring profile: ${rule.profileName}`;
    const [createdInv] = await tx
      .insert(invoices)
      .values({
        orgId: org.id,
        partyId: rule.partyId,
        invoiceNumber,
        seriesPrefix,
        financialYear: fy,
        status: initialStatus,
        issueDate: today,
        dueDate,
        currency: parsed.dispatch.currency || 'INR',
        placeOfSupplyCode,
        pricingMode: parsed.dispatch.pricingMode,
        taxableSubtotal: calc.taxableSubtotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        utgstTotal: calc.utgstTotal,
        igstTotal: calc.igstTotal,
        cessTotal: calc.cessTotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        balanceDue: calc.grandTotal,
        isFinalized,
        notes: parsed.dispatch.notes.trim() || defaultNote,
        terms: parsed.dispatch.terms.trim() || org.defaultTerms || '',
        createdBy: triggeredBy === 'manual' ? options.actorEmail || 'manual' : 'scheduler',
      })
      .returning();

    await tx.insert(invoiceItems).values(
      calc.items.map((item) => ({
        invoiceId: createdInv.id,
        itemId: item.itemId ?? null,
        name: item.name,
        description: item.description ?? '',
        hsnSac: item.hsnSac,
        quantity: item.quantity,
        unit: item.unit ?? 'NOS',
        unitPrice: item.unitPrice,
        discountType: item.discountType ?? 'percent',
        discountValue: item.discountValue ?? 0,
        gstRate: item.effectiveGstRate,
        cessRate: item.cessRate ?? 0,
        taxTreatment: item.taxTreatment ?? 'taxable',
        taxableValue: item.taxableValue,
        cgstAmount: item.cgstAmount,
        sgstAmount: item.sgstAmount,
        utgstAmount: item.utgstAmount,
        igstAmount: item.igstAmount,
        cessAmount: item.cessAmount ?? 0,
        totalTax: item.totalTax,
        lineTotal: item.lineTotal,
      })),
    );

    const updatedPayload = {
      items: parsed.items,
      schedule: {
        ...parsed.schedule,
        runCount: newRunCount,
      },
      dispatch: parsed.dispatch,
      meta: {
        lastRunInvoiceId: createdInv.id,
        lastRunInvoiceNumber: createdInv.invoiceNumber,
        lastRunStatus: initialStatus,
        lastRunError: '',
        completedReason: lifecycle.completedReason,
      },
    };

    await tx
      .update(recurringRules)
      .set({
        lastRunAt: new Date(),
        nextRunDate,
        intervalDays: computeDerivedIntervalDays(parsed.schedule.frequency, parsed.schedule.intervalCount),
        status: lifecycle.nextStatus,
        autoSend: parsed.dispatch.mode === 'finalize_and_email',
        templatePayload: updatedPayload,
      })
      .where(eq(recurringRules.id, rule.id));

    await tx.insert(notifications).values({
      orgId: org.id,
      title: `Recurring Invoice ${isFinalized ? 'Generated' : 'Draft Created'}`,
      message: `${createdInv.invoiceNumber} (${formatINR(createdInv.grandTotal, createdInv.currency)}) generated from "${rule.profileName}"${lifecycle.nextStatus === 'paused' ? ' · schedule completed.' : '.'}`,
      category: 'info',
      linkView: 'invoices',
    });

    await tx.insert(auditLogs).values({
      orgId: org.id,
      actorEmail: triggeredBy === 'manual' ? options.actorEmail || 'admin@workspace' : 'recurring-scheduler@system',
      actorRole: triggeredBy === 'manual' ? options.actorRole || 'Sales' : 'System',
      action: 'RECURRING_INVOICE_GENERATED',
      entityType: 'invoice',
      entityId: String(createdInv.id),
      details: {
        ruleId: rule.id,
        profileName: rule.profileName,
        invoiceNumber: createdInv.invoiceNumber,
        dispatchMode: parsed.dispatch.mode,
        grandTotal: createdInv.grandTotal,
        runCount: newRunCount,
        nextRunDate,
        nextStatus: lifecycle.nextStatus,
        triggeredBy,
      },
    });

    return { inv: createdInv };
  });

  let emailDispatched = false;
  if (parsed.dispatch.mode === 'finalize_and_email' && party?.email) {
    try {
      const customerDisplay = party.companyName || party.name;
      const formattedAmt = formatINR(inv.grandTotal, inv.currency);
      const subject = renderRecurringSubject(parsed.dispatch.subjectTemplate, {
        invoiceNumber: inv.invoiceNumber,
        businessName: org.name,
        customerName: customerDisplay,
        profileName: rule.profileName,
        dueDate,
        amount: formattedAmt,
      });
      await dispatchEmail({
        orgId: org.id,
        invoiceId: inv.id,
        partyId: party.id,
        recipientEmail: party.email,
        cc: parsed.dispatch.ccEmails || undefined,
        bcc: parsed.dispatch.bccEmails || undefined,
        subject,
        bodyHtml: `<p>Dear ${escapeHtml(customerDisplay)},</p><p>Your scheduled GST invoice <strong>${escapeHtml(inv.invoiceNumber)}</strong> for <strong>${escapeHtml(formattedAmt)}</strong> from <strong>${escapeHtml(org.name)}</strong> is ready.</p><p><strong>Profile:</strong> ${escapeHtml(rule.profileName)}<br/><strong>Due Date:</strong> ${escapeHtml(dueDate)}</p>`,
        templateEvent: 'recurring_generated',
        senderName: org.name,
      });
      emailDispatched = true;
    } catch (emailErr) {
      console.error(`Recurring rule #${rule.id} email dispatch error:`, emailErr);
    }
  }

  let remindersScheduled = 0;
  if (isFinalized && parsed.dispatch.autoScheduleReminders) {
    try {
      const rem = await scheduleInvoiceReminders(org.id, inv.id);
      remindersScheduled = rem.scheduled;
    } catch (remErr) {
      console.error(`Recurring rule #${rule.id} reminder scheduling error:`, remErr);
    }
  }

  return {
    invoice: inv,
    nextRunDate,
    nextStatus: lifecycle.nextStatus,
    emailDispatched,
    remindersScheduled,
  };
}

export async function runDueRecurringInvoices(
  scopeOrgId?: number,
): Promise<{ checked: number; generated: number; paused: number; failed: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const conditions = [eq(recurringRules.status, 'active'), lte(recurringRules.nextRunDate, today)];
  if (scopeOrgId) {
    conditions.push(eq(recurringRules.orgId, scopeOrgId));
  }
  const dueRules = await db
    .select()
    .from(recurringRules)
    .where(and(...conditions));

  let generated = 0;
  let paused = 0;
  let failed = 0;

  for (const rule of dueRules) {
    try {
      const parsed = parseRecurringTemplatePayload(rule);
      if (parsed.schedule.endDate && today > parsed.schedule.endDate) {
        await db
          .update(recurringRules)
          .set({
            status: 'paused',
            templatePayload: {
              items: parsed.items,
              schedule: parsed.schedule,
              dispatch: parsed.dispatch,
              meta: { ...parsed.meta, completedReason: 'end_date' },
            },
          })
          .where(eq(recurringRules.id, rule.id));
        paused += 1;
        continue;
      }
      if (parsed.schedule.maxRuns && parsed.schedule.runCount >= parsed.schedule.maxRuns) {
        await db
          .update(recurringRules)
          .set({
            status: 'paused',
            templatePayload: {
              items: parsed.items,
              schedule: parsed.schedule,
              dispatch: parsed.dispatch,
              meta: { ...parsed.meta, completedReason: 'max_runs' },
            },
          })
          .where(eq(recurringRules.id, rule.id));
        paused += 1;
        continue;
      }

      const out = await generateInvoiceFromRecurringRule(rule.id, { triggeredBy: 'scheduler' });
      if (out) {
        generated += 1;
        if (out.nextStatus === 'paused') paused += 1;
      }
    } catch (err) {
      failed += 1;
      const errMsg = err instanceof Error ? err.message.slice(0, 200) : 'Generation failed';
      console.error(`Recurring rule #${rule.id} auto-run failed:`, err);
      try {
        const parsed = parseRecurringTemplatePayload(rule);
        await db
          .update(recurringRules)
          .set({
            templatePayload: {
              items: parsed.items,
              schedule: parsed.schedule,
              dispatch: parsed.dispatch,
              meta: { ...parsed.meta, lastRunStatus: 'failed', lastRunError: errMsg },
            },
          })
          .where(eq(recurringRules.id, rule.id));
      } catch {
        // Non-blocking error record
      }
    }
  }

  return { checked: dueRules.length, generated, paused, failed };
}

let recurringBootTimer: ReturnType<typeof setTimeout> | null = null;
let recurringIntervalTimer: ReturnType<typeof setInterval> | null = null;
let recurringRunning = false;

async function tickRecurringScheduler() {
  if (recurringRunning) return;
  recurringRunning = true;
  try {
    const out = await runDueRecurringInvoices();
    if (out.generated > 0 || out.paused > 0) {
      console.log(
        `Recurring scheduler: generated ${out.generated}, paused ${out.paused}, failed ${out.failed} from ${out.checked} due rule(s).`,
      );
    }
  } catch (err) {
    console.error('Recurring scheduler error:', err);
  } finally {
    recurringRunning = false;
  }
}

export function startRecurringScheduler() {
  if (recurringBootTimer || recurringIntervalTimer) return;
  recurringBootTimer = setTimeout(() => {
    void tickRecurringScheduler();
  }, 60_000);
  recurringBootTimer.unref?.();

  // Check every hour for due recurring invoices
  recurringIntervalTimer = setInterval(() => {
    void tickRecurringScheduler();
  }, 60 * 60_000);
  recurringIntervalTimer.unref?.();
}

export function stopRecurringScheduler() {
  if (recurringBootTimer) {
    clearTimeout(recurringBootTimer);
    recurringBootTimer = null;
  }
  if (recurringIntervalTimer) {
    clearInterval(recurringIntervalTimer);
    recurringIntervalTimer = null;
  }
}
