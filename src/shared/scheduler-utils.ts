export const DEFAULT_REMINDER_OFFSETS = [-3, 0, 1, 7, 15] as const;

export interface ReminderRuleConfig {
  enabled: boolean;
  offsets: number[];
  quietHoursStart: number; // 0-23 IST hour, e.g. 21
  quietHoursEnd: number;   // 0-23 IST hour, e.g. 8
  maxPerMinute: number;
  sendHourIst?: number;    // 0-23 IST preferred send hour, default 9
  stopOnPayment?: boolean; // default true
}

export const DEFAULT_REMINDER_CONFIG: ReminderRuleConfig = {
  enabled: true,
  offsets: [-3, 0, 1, 7, 15],
  quietHoursStart: 21,
  quietHoursEnd: 8,
  maxPerMinute: 20,
  sendHourIst: 9,
  stopOnPayment: true,
};

export const REMINDER_SCHEDULE_PRESETS: Array<{
  id: 'gentle' | 'standard' | 'firm';
  name: string;
  description: string;
  offsets: number[];
}> = [
  {
    id: 'gentle',
    name: 'Gentle',
    description: 'Light touch for long-term B2B clients',
    offsets: [-3, 0, 7],
  },
  {
    id: 'standard',
    name: 'Standard',
    description: 'Balanced before-due, due date & overdue cadence',
    offsets: [-3, 0, 1, 7, 15],
  },
  {
    id: 'firm',
    name: 'Proactive',
    description: 'Faster collections with earlier follow-ups',
    offsets: [-7, -3, -1, 0, 1, 3, 7, 14],
  },
];

export function normalizeReminderOffsets(offsets: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const raw of offsets) {
    const num = Math.round(Number(raw));
    if (!Number.isFinite(num)) continue;
    const clamped = Math.max(-30, Math.min(180, num));
    unique.add(clamped);
  }
  return Array.from(unique)
    .sort((a, b) => a - b)
    .slice(0, 12);
}

export function formatOffsetLabel(offset: number): string {
  if (offset < 0) return `${Math.abs(offset)}d before due`;
  if (offset === 0) return 'On due date';
  return `${offset}d overdue`;
}

export function computeIstSendTimeUtc(dateStr: string, sendHourIst = 9): Date {
  const safeHour = Math.max(0, Math.min(23, Math.round(sendHourIst)));
  const parts = dateStr.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return new Date(`${dateStr}T03:30:00Z`);
  }
  const [y, m, d] = parts as [number, number, number];
  // Subtract IST offset (+5:30 = 330 min) from requested IST hour
  return new Date(Date.UTC(y, m - 1, d, safeHour, 0, 0) - 330 * 60_000);
}

export interface ScheduledReminderTarget {
  offsetDays: number;
  triggerDate: string; // YYYY-MM-DD
  label: string;
}

export function computeReminderSchedule(
  dueDateStr: string,
  offsets: readonly number[] = DEFAULT_REMINDER_OFFSETS,
): ScheduledReminderTarget[] {
  const due = new Date(`${dueDateStr}T09:00:00Z`);
  if (Number.isNaN(due.getTime())) return [];
  return normalizeReminderOffsets(offsets).map((offset) => {
    const d = new Date(due);
    d.setUTCDate(d.getUTCDate() + offset);
    const triggerDate = d.toISOString().slice(0, 10);
    const label =
      offset < 0
        ? `${Math.abs(offset)} days before due`
        : offset === 0
          ? 'On due date'
          : `${offset} days overdue`;
    return { offsetDays: offset, triggerDate, label };
  });
}

export interface UpcomingReminderForecastItem {
  key: string;
  invoiceId: number;
  invoiceNumber: string;
  partyId: number;
  customerName: string;
  customerEmail: string;
  dueDate: string;
  balanceDue: number;
  currency: string;
  offsetDays: number;
  triggerDate: string;
  label: string;
}

export function buildUpcomingReminderForecast(params: {
  invoices: Array<{
    id: number;
    partyId: number;
    invoiceNumber: string;
    dueDate: string;
    status: string;
    balanceDue: number;
    currency: string;
  }>;
  parties: Array<{
    id: number;
    name: string;
    companyName?: string;
    email?: string;
    remindersEnabled: boolean;
  }>;
  config: ReminderRuleConfig;
  todayStr?: string;
  limit?: number;
}): UpcomingReminderForecastItem[] {
  if (!params.config.enabled) return [];
  const todayStr = params.todayStr || new Date().toISOString().slice(0, 10);
  const partyMap = new Map(params.parties.map((p) => [p.id, p]));
  const items: UpcomingReminderForecastItem[] = [];

  for (const inv of params.invoices) {
    const party = partyMap.get(inv.partyId);
    if (!party) continue;
    if (
      !shouldSendReminderForInvoice({
        status: inv.status,
        balanceDue: inv.balanceDue,
        customerRemindersEnabled: party.remindersEnabled,
      })
    ) {
      continue;
    }
    const targets = computeReminderSchedule(inv.dueDate, params.config.offsets);
    for (const t of targets) {
      if (t.triggerDate < todayStr) continue;
      items.push({
        key: `${inv.id}:${t.offsetDays}`,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyId: party.id,
        customerName: party.companyName || party.name,
        customerEmail: party.email || '',
        dueDate: inv.dueDate,
        balanceDue: inv.balanceDue,
        currency: inv.currency || 'INR',
        offsetDays: t.offsetDays,
        triggerDate: t.triggerDate,
        label: formatOffsetLabel(t.offsetDays),
      });
    }
  }

  items.sort((a, b) => a.triggerDate.localeCompare(b.triggerDate) || a.offsetDays - b.offsetDays);
  return items.slice(0, params.limit ?? 25);
}

export function isWithinQuietHours(
  date: Date,
  quietStartHour: number,
  quietEndHour: number,
): boolean {
  // Convert to IST (UTC+5:30)
  const istMinutes = (date.getUTCHours() * 60 + date.getUTCMinutes() + 330) % (24 * 60);
  const istHour = Math.floor(istMinutes / 60);
  if (quietStartHour === quietEndHour) return false;
  if (quietStartHour > quietEndHour) {
    // Overnight window e.g. 21:00 -> 08:00
    return istHour >= quietStartHour || istHour < quietEndHour;
  }
  return istHour >= quietStartHour && istHour < quietEndHour;
}

export function nextAllowedSendTime(
  now: Date,
  quietStartHour: number,
  quietEndHour: number,
): Date {
  if (!isWithinQuietHours(now, quietStartHour, quietEndHour)) return now;
  const candidate = new Date(now);
  for (let i = 1; i <= 24; i++) {
    candidate.setUTCHours(candidate.getUTCHours() + 1);
    if (!isWithinQuietHours(candidate, quietStartHour, quietEndHour)) {
      return candidate;
    }
  }
  return candidate;
}

export function computeRetryBackoffMs(attempt: number, baseMs = 60_000): number {
  const safeAttempt = Math.max(1, attempt);
  return Math.min(baseMs * Math.pow(2, safeAttempt - 1), 3_600_000);
}

export function shouldSendReminderForInvoice(params: {
  status: string;
  balanceDue: number;
  customerRemindersEnabled: boolean;
}): boolean {
  if (!params.customerRemindersEnabled) return false;
  if (params.balanceDue <= 0.01) return false;
  if (['paid', 'void', 'draft', 'cancelled'].includes(params.status.toLowerCase())) {
    return false;
  }
  return true;
}

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function interpolateEmailTemplate(
  template: string,
  vars: Record<string, string>,
  escapeValues = true,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = vars[key] ?? '';
    return escapeValues ? escapeHtml(val) : val;
  });
}
