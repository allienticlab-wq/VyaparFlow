import { calculateInvoiceTotals } from './gst.ts';

export type RecurringFrequency =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'half_yearly'
  | 'yearly'
  | 'custom';

export type RecurringDispatchMode = 'draft_only' | 'finalize_only' | 'finalize_and_email';

export interface RecurringRuleLineItem {
  itemId?: number | null;
  name: string;
  description?: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
  discountPct?: number;
  gstRate: number;
  cessRate?: number;
  taxTreatment?: 'taxable' | 'nil_rated' | 'exempt' | 'non_gst';
}

export interface RecurringScheduleConfig {
  frequency: RecurringFrequency;
  intervalCount: number;
  endDate: string | null;
  maxRuns: number | null;
  runCount: number;
}

export interface RecurringDispatchRules {
  mode: RecurringDispatchMode;
  paymentTermsDays: number;
  autoScheduleReminders: boolean;
  ccEmails: string;
  bccEmails: string;
  subjectTemplate: string;
  seriesPrefix: string;
  notes: string;
  terms: string;
  currency: string;
  pricingMode: 'exclusive' | 'inclusive';
}

export interface RecurringRunMeta {
  lastRunInvoiceId?: number | null;
  lastRunInvoiceNumber?: string;
  lastRunStatus?: 'sent' | 'draft' | 'failed';
  lastRunError?: string;
  completedReason?: 'end_date' | 'max_runs' | '';
}

export interface ParsedRecurringTemplate {
  items: RecurringRuleLineItem[];
  schedule: RecurringScheduleConfig;
  dispatch: RecurringDispatchRules;
  meta: RecurringRunMeta;
}

export const RECURRING_FREQUENCIES: Array<{ value: RecurringFrequency; label: string; unit: string }> = [
  { value: 'daily', label: 'Daily', unit: 'day' },
  { value: 'weekly', label: 'Weekly', unit: 'week' },
  { value: 'biweekly', label: 'Bi-weekly (Every 2 weeks)', unit: '2-week cycle' },
  { value: 'monthly', label: 'Monthly', unit: 'month' },
  { value: 'quarterly', label: 'Quarterly (Every 3 months)', unit: 'quarter' },
  { value: 'half_yearly', label: 'Half-yearly (Every 6 months)', unit: '6-month cycle' },
  { value: 'yearly', label: 'Yearly', unit: 'year' },
  { value: 'custom', label: 'Custom interval (days)', unit: 'day' },
];

export const DEFAULT_SUBJECT_TEMPLATE = 'Invoice {{invoiceNumber}} from {{businessName}}';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeFrequency(raw: unknown): RecurringFrequency {
  const allowed: RecurringFrequency[] = [
    'daily',
    'weekly',
    'biweekly',
    'monthly',
    'quarterly',
    'half_yearly',
    'yearly',
    'custom',
  ];
  return typeof raw === 'string' && (allowed as string[]).includes(raw)
    ? (raw as RecurringFrequency)
    : 'monthly';
}

export function normalizeDispatchMode(raw: unknown, legacyAutoSend = true): RecurringDispatchMode {
  if (raw === 'draft_only' || raw === 'finalize_only' || raw === 'finalize_and_email') {
    return raw;
  }
  return legacyAutoSend ? 'finalize_and_email' : 'draft_only';
}

export function clampIntervalCount(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(365, n);
}

export function computeDerivedIntervalDays(frequency: RecurringFrequency, intervalCount = 1): number {
  const count = clampIntervalCount(intervalCount);
  switch (frequency) {
    case 'daily':
      return count;
    case 'weekly':
      return 7 * count;
    case 'biweekly':
      return 14 * count;
    case 'monthly':
      return 30 * count;
    case 'quarterly':
      return 90 * count;
    case 'half_yearly':
      return 182 * count;
    case 'yearly':
      return 365 * count;
    case 'custom':
      return count;
  }
}

function parseIsoParts(isoDate: string): { year: number; month: number; day: number } | null {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function daysInUtcMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function formatUtcIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addMonthsClamped(year: number, monthIndex0: number, day: number, monthsToAdd: number): string {
  const totalMonths = year * 12 + monthIndex0 + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInUtcMonth(targetYear, targetMonth);
  const clampedDay = Math.min(day, maxDay);
  return formatUtcIso(new Date(Date.UTC(targetYear, targetMonth, clampedDay)));
}

export function addDaysIso(isoDate: string, days: number): string {
  const parts = parseIsoParts(isoDate);
  const baseMs = parts
    ? Date.UTC(parts.year, parts.month - 1, parts.day)
    : Date.now();
  return formatUtcIso(new Date(baseMs + days * 86_400_000));
}

export function computeNextRunDate(
  baseDateIso: string,
  frequency: RecurringFrequency,
  intervalCount = 1,
): string {
  const count = clampIntervalCount(intervalCount);
  const parts = parseIsoParts(baseDateIso);
  if (!parts) {
    const today = new Date().toISOString().slice(0, 10);
    return addDaysIso(today, computeDerivedIntervalDays(frequency, count));
  }
  const monthIdx = parts.month - 1;
  switch (frequency) {
    case 'daily':
    case 'custom':
      return addDaysIso(baseDateIso, count);
    case 'weekly':
      return addDaysIso(baseDateIso, 7 * count);
    case 'biweekly':
      return addDaysIso(baseDateIso, 14 * count);
    case 'monthly':
      return addMonthsClamped(parts.year, monthIdx, parts.day, count);
    case 'quarterly':
      return addMonthsClamped(parts.year, monthIdx, parts.day, 3 * count);
    case 'half_yearly':
      return addMonthsClamped(parts.year, monthIdx, parts.day, 6 * count);
    case 'yearly':
      return addMonthsClamped(parts.year, monthIdx, parts.day, 12 * count);
  }
}

export function previewUpcomingRunDates(
  firstRunDate: string,
  frequency: RecurringFrequency,
  intervalCount: number,
  endDate: string | null,
  maxRuns: number | null,
  existingRunCount = 0,
  previewLimit = 3,
): string[] {
  if (!parseIsoParts(firstRunDate)) return [];
  const dates: string[] = [];
  let cursor = firstRunDate;
  const remainingRuns =
    maxRuns && maxRuns > 0 ? Math.max(0, maxRuns - existingRunCount) : previewLimit;
  const cap = Math.min(previewLimit, remainingRuns);

  for (let i = 0; i < cap; i++) {
    if (endDate && cursor > endDate) break;
    dates.push(cursor);
    cursor = computeNextRunDate(cursor, frequency, intervalCount);
  }
  return dates;
}

export function evaluatePostRunLifecycle(params: {
  nextRunDate: string;
  endDate: string | null;
  runCount: number;
  maxRuns: number | null;
}): { nextStatus: 'active' | 'paused'; completedReason: '' | 'end_date' | 'max_runs' } {
  if (params.maxRuns && params.maxRuns > 0 && params.runCount >= params.maxRuns) {
    return { nextStatus: 'paused', completedReason: 'max_runs' };
  }
  if (params.endDate && params.nextRunDate > params.endDate) {
    return { nextStatus: 'paused', completedReason: 'end_date' };
  }
  return { nextStatus: 'active', completedReason: '' };
}

export function formatFrequencyLabel(frequency: string, intervalCount = 1): string {
  const f = normalizeFrequency(frequency);
  const count = clampIntervalCount(intervalCount);
  if (f === 'custom') return count === 1 ? 'Daily' : `Every ${count} days`;
  if (f === 'biweekly') return count === 1 ? 'Bi-weekly' : `Every ${count * 2} weeks`;
  if (f === 'half_yearly') return count === 1 ? 'Half-yearly' : `Every ${count * 6} months`;
  if (count === 1) {
    return f.charAt(0).toUpperCase() + f.slice(1);
  }
  const unitMap: Record<string, string> = {
    daily: 'days',
    weekly: 'weeks',
    monthly: 'months',
    quarterly: 'quarters',
    yearly: 'years',
  };
  return `Every ${count} ${unitMap[f] || 'cycles'}`;
}

export function formatDispatchModeLabel(mode: RecurringDispatchMode): string {
  switch (mode) {
    case 'draft_only':
      return 'Save Draft';
    case 'finalize_only':
      return 'Issue Only';
    case 'finalize_and_email':
      return 'Issue & Email';
  }
}

export function cleanEmailList(raw: string): string {
  return String(raw || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');
}

export function isValidEmailList(raw: string): boolean {
  const cleaned = cleanEmailList(raw);
  if (!cleaned) return true;
  return cleaned.split(',').every((email) => EMAIL_RE.test(email.trim()));
}

export function sanitizeSeriesPrefix(raw: unknown): string {
  const cleaned = String(raw || 'VF')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 10);
  return cleaned || 'VF';
}

export function renderRecurringSubject(
  template: string,
  vars: {
    invoiceNumber: string;
    businessName: string;
    customerName: string;
    profileName: string;
    dueDate: string;
    amount: string;
  },
): string {
  const base = (template || '').trim() || DEFAULT_SUBJECT_TEMPLATE;
  return base
    .replace(/\{\{\s*invoiceNumber\s*\}\}/gi, vars.invoiceNumber)
    .replace(/\{\{\s*businessName\s*\}\}/gi, vars.businessName)
    .replace(/\{\{\s*customerName\s*\}\}/gi, vars.customerName)
    .replace(/\{\{\s*profileName\s*\}\}/gi, vars.profileName)
    .replace(/\{\{\s*dueDate\s*\}\}/gi, vars.dueDate)
    .replace(/\{\{\s*amount\s*\}\}/gi, vars.amount)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 200);
}

export function parseRecurringTemplatePayload(rule: {
  frequency: string;
  intervalDays?: number;
  autoSend: boolean;
  templatePayload?: Record<string, unknown> | null;
}): ParsedRecurringTemplate {
  const payload = (rule.templatePayload || {}) as Record<string, unknown>;
  const rawItems = Array.isArray(payload['items']) ? payload['items'] : [];
  const items: RecurringRuleLineItem[] = rawItems.map((entry) => {
    const it = (entry || {}) as Record<string, unknown>;
    const discountVal = Number(it['discountValue'] ?? it['discountPct'] ?? 0) || 0;
    return {
      itemId: typeof it['itemId'] === 'number' ? it['itemId'] : null,
      name: String(it['name'] || 'Recurring Service'),
      description: String(it['description'] || ''),
      hsnSac: String(it['hsnSac'] || '9983'),
      quantity: Math.max(0.01, Number(it['quantity']) || 1),
      unit: String(it['unit'] || 'NOS'),
      unitPrice: Math.max(0, Number(it['unitPrice']) || 0),
      discountType: it['discountType'] === 'amount' ? 'amount' : 'percent',
      discountValue: Math.max(0, discountVal),
      gstRate: Number.isFinite(Number(it['gstRate'])) ? Number(it['gstRate']) : 18,
      cessRate: Math.max(0, Number(it['cessRate']) || 0),
      taxTreatment:
        it['taxTreatment'] === 'nil_rated' ||
        it['taxTreatment'] === 'exempt' ||
        it['taxTreatment'] === 'non_gst'
          ? it['taxTreatment']
          : 'taxable',
    };
  });

  const sched = (payload['schedule'] || {}) as Record<string, unknown>;
  const frequency = normalizeFrequency(sched['frequency'] ?? rule.frequency);
  const rawIntervalCount =
    sched['intervalCount'] ??
    (frequency === 'custom' && rule.intervalDays ? rule.intervalDays : 1);
  const intervalCount = clampIntervalCount(rawIntervalCount);
  const endDateRaw = typeof sched['endDate'] === 'string' && parseIsoParts(sched['endDate']) ? sched['endDate'] : null;
  const maxRunsNum = Number(sched['maxRuns']);
  const maxRuns = Number.isInteger(maxRunsNum) && maxRunsNum > 0 ? maxRunsNum : null;
  const runCountNum = Number(sched['runCount']);
  const runCount = Number.isInteger(runCountNum) && runCountNum >= 0 ? runCountNum : 0;

  const disp = (payload['dispatch'] || {}) as Record<string, unknown>;
  const mode = normalizeDispatchMode(disp['mode'], rule.autoSend);
  const paymentTermsRaw = Number(disp['paymentTermsDays']);
  const paymentTermsDays =
    Number.isFinite(paymentTermsRaw) && paymentTermsRaw >= 0
      ? Math.min(180, Math.round(paymentTermsRaw))
      : 15;

  const metaObj = (payload['meta'] || {}) as Record<string, unknown>;

  return {
    items,
    schedule: {
      frequency,
      intervalCount,
      endDate: endDateRaw,
      maxRuns,
      runCount,
    },
    dispatch: {
      mode,
      paymentTermsDays,
      autoScheduleReminders: disp['autoScheduleReminders'] !== false,
      ccEmails: cleanEmailList(typeof disp['ccEmails'] === 'string' ? disp['ccEmails'] : ''),
      bccEmails: cleanEmailList(typeof disp['bccEmails'] === 'string' ? disp['bccEmails'] : ''),
      subjectTemplate:
        typeof disp['subjectTemplate'] === 'string' && disp['subjectTemplate'].trim()
          ? disp['subjectTemplate'].trim()
          : DEFAULT_SUBJECT_TEMPLATE,
      seriesPrefix: sanitizeSeriesPrefix(disp['seriesPrefix']),
      notes: typeof disp['notes'] === 'string' ? disp['notes'] : '',
      terms: typeof disp['terms'] === 'string' ? disp['terms'] : '',
      currency: typeof disp['currency'] === 'string' && disp['currency'].trim() ? disp['currency'].trim().toUpperCase() : 'INR',
      pricingMode: disp['pricingMode'] === 'inclusive' ? 'inclusive' : 'exclusive',
    },
    meta: {
      lastRunInvoiceId:
        typeof metaObj['lastRunInvoiceId'] === 'number' ? metaObj['lastRunInvoiceId'] : null,
      lastRunInvoiceNumber:
        typeof metaObj['lastRunInvoiceNumber'] === 'string' ? metaObj['lastRunInvoiceNumber'] : '',
      lastRunStatus:
        metaObj['lastRunStatus'] === 'sent' ||
        metaObj['lastRunStatus'] === 'draft' ||
        metaObj['lastRunStatus'] === 'failed'
          ? metaObj['lastRunStatus']
          : undefined,
      lastRunError: typeof metaObj['lastRunError'] === 'string' ? metaObj['lastRunError'] : '',
      completedReason:
        metaObj['completedReason'] === 'end_date' || metaObj['completedReason'] === 'max_runs'
          ? metaObj['completedReason']
          : '',
    },
  };
}

export function estimateRecurringProfileTotal(
  items: RecurringRuleLineItem[],
  pricingMode: 'exclusive' | 'inclusive' = 'exclusive',
): { taxableSubtotal: number; totalTax: number; grandTotal: number } {
  if (items.length === 0) {
    return { taxableSubtotal: 0, totalTax: 0, grandTotal: 0 };
  }
  const calc = calculateInvoiceTotals({
    supplierStateCode: '29',
    placeOfSupplyCode: '29',
    pricingMode,
    items: items.map((it) => ({
      itemId: it.itemId ?? null,
      name: it.name || 'Item',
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
  return {
    taxableSubtotal: calc.taxableSubtotal,
    totalTax: calc.totalTax,
    grandTotal: calc.grandTotal,
  };
}

export function estimateMonthlyEquivalent(
  grandTotal: number,
  frequency: RecurringFrequency,
  intervalCount = 1,
): number {
  const days = Math.max(1, computeDerivedIntervalDays(frequency, intervalCount));
  return Math.round(((grandTotal * 30) / days) * 100) / 100;
}
