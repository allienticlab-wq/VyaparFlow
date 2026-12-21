export const DEFAULT_REMINDER_OFFSETS = [-3, 0, 1, 7, 15] as const;

export interface ReminderRuleConfig {
  enabled: boolean;
  offsets: number[];
  quietHoursStart: number; // 0-23 IST hour, e.g. 21
  quietHoursEnd: number;   // 0-23 IST hour, e.g. 8
  maxPerMinute: number;
}

export const DEFAULT_REMINDER_CONFIG: ReminderRuleConfig = {
  enabled: true,
  offsets: [-3, 0, 1, 7, 15],
  quietHoursStart: 21,
  quietHoursEnd: 8,
  maxPerMinute: 20,
};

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
  return offsets.map((offset) => {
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
