import { and, eq, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { invoiceItems, invoices, numberSeries, organizations, parties, recurringRules } from '../db/schema.ts';
import { calculateInvoiceTotals, formatINR, formatInvoiceSeriesNumber, getIndianFinancialYear } from '../shared/gst.ts';
import { escapeHtml } from '../shared/scheduler-utils.ts';
import { dispatchEmail } from './mailer.ts';

async function allocateNextInvoiceNumber(orgId: number, prefix: string, financialYear: string): Promise<string> {
  const existing = await db
    .select()
    .from(numberSeries)
    .where(
      and(
        eq(numberSeries.orgId, orgId),
        eq(numberSeries.docType, 'invoice'),
        eq(numberSeries.financialYear, financialYear),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0]!;
    const num = row.nextNumber;
    await db
      .update(numberSeries)
      .set({ nextNumber: num + 1 })
      .where(eq(numberSeries.id, row.id));
    return formatInvoiceSeriesNumber(row.prefix || prefix, financialYear, num);
  }

  await db.insert(numberSeries).values({
    orgId,
    docType: 'invoice',
    prefix,
    financialYear,
    nextNumber: 2,
  });
  return formatInvoiceSeriesNumber(prefix, financialYear, 1);
}

export async function runDueRecurringInvoices(): Promise<{ checked: number; generated: number }> {
  const today = new Date().toISOString().slice(0, 10);
  const dueRules = await db
    .select()
    .from(recurringRules)
    .where(and(eq(recurringRules.status, 'active'), lte(recurringRules.nextRunDate, today)));

  let generated = 0;

  for (const rule of dueRules) {
    try {
      const [org] = await db.select().from(organizations).where(eq(organizations.id, rule.orgId));
      if (!org) continue;
      const [party] = await db.select().from(parties).where(eq(parties.id, rule.partyId));
      const payload = (rule.templatePayload || {}) as {
        items?: Array<{
          itemId?: number | null;
          name: string;
          hsnSac?: string;
          quantity: number;
          unit?: string;
          unitPrice: number;
          discountPct?: number;
          gstRate?: number;
          cessRate?: number;
        }>;
      };
      const itemsList = Array.isArray(payload.items) ? payload.items : [];
      if (itemsList.length === 0) continue;

      const calc = calculateInvoiceTotals({
        supplierStateCode: org.stateCode,
        placeOfSupplyCode: party?.stateCode ?? org.stateCode,
        items: itemsList.map((it) => ({
          itemId: it.itemId ?? null,
          name: it.name || 'Service',
          hsnSac: it.hsnSac || '9983',
          quantity: Number(it.quantity) || 1,
          unit: it.unit || 'NOS',
          unitPrice: Number(it.unitPrice) || 0,
          discountPct: Number(it.discountPct) || 0,
          gstRate: Number(it.gstRate) || 18,
          cessRate: Number(it.cessRate) || 0,
        })),
      });

      const fy = getIndianFinancialYear(today);
      const invoiceNumber = await allocateNextInvoiceNumber(org.id, 'VF', fy);
      const dueDate = new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10);

      const [inv] = await db
        .insert(invoices)
        .values({
          orgId: org.id,
          partyId: rule.partyId,
          invoiceNumber,
          seriesPrefix: 'VF',
          financialYear: fy,
          status: 'sent',
          issueDate: today,
          dueDate,
          placeOfSupplyCode: party?.stateCode ?? org.stateCode,
          taxableSubtotal: calc.taxableSubtotal,
          cgstTotal: calc.cgstTotal,
          sgstTotal: calc.sgstTotal,
          utgstTotal: calc.utgstTotal,
          igstTotal: calc.igstTotal,
          totalTax: calc.totalTax,
          grandTotal: calc.grandTotal,
          balanceDue: calc.grandTotal,
          isFinalized: true,
          notes: `Auto-generated from recurring profile: ${rule.profileName}`,
          createdBy: 'scheduler',
        })
        .returning();

      await db.insert(invoiceItems).values(
        calc.items.map((item) => ({
          invoiceId: inv.id,
          itemId: item.itemId ?? null,
          name: item.name,
          hsnSac: item.hsnSac,
          quantity: item.quantity,
          unit: item.unit ?? 'NOS',
          unitPrice: item.unitPrice,
          gstRate: item.effectiveGstRate,
          taxableValue: item.taxableValue,
          cgstAmount: item.cgstAmount,
          sgstAmount: item.sgstAmount,
          utgstAmount: item.utgstAmount,
          igstAmount: item.igstAmount,
          totalTax: item.totalTax,
          lineTotal: item.lineTotal,
        })),
      );

      const nextDate = new Date(Date.now() + Math.max(1, rule.intervalDays || 30) * 86400_000)
        .toISOString()
        .slice(0, 10);
      await db
        .update(recurringRules)
        .set({ lastRunAt: new Date(), nextRunDate: nextDate })
        .where(eq(recurringRules.id, rule.id));

      if (rule.autoSend && party?.email) {
        await dispatchEmail({
          orgId: org.id,
          invoiceId: inv.id,
          partyId: party.id,
          recipientEmail: party.email,
          subject: `Auto-Generated Invoice ${inv.invoiceNumber} from ${org.name}`,
          bodyHtml: `<p>Dear ${escapeHtml(party.companyName || party.name)},</p><p>Your scheduled invoice <strong>${escapeHtml(inv.invoiceNumber)}</strong> for <strong>${escapeHtml(formatINR(inv.grandTotal))}</strong> is ready. Due date: ${escapeHtml(dueDate)}.</p>`,
          templateEvent: 'recurring_generated',
          senderName: org.name,
        });
      }

      generated += 1;
    } catch (err) {
      console.error(`Recurring rule #${rule.id} auto-run failed:`, err);
    }
  }

  return { checked: dueRules.length, generated };
}

let recurringBootTimer: ReturnType<typeof setTimeout> | null = null;
let recurringIntervalTimer: ReturnType<typeof setInterval> | null = null;
let recurringRunning = false;

async function tickRecurringScheduler() {
  if (recurringRunning) return;
  recurringRunning = true;
  try {
    const out = await runDueRecurringInvoices();
    if (out.generated > 0) {
      console.log(`Recurring scheduler: generated ${out.generated} invoice(s) from ${out.checked} due rule(s).`);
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

  // Check every 6 hours for due recurring invoices
  recurringIntervalTimer = setInterval(() => {
    void tickRecurringScheduler();
  }, 6 * 60 * 60_000);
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
