import {
  buildLedgerFilename,
  buildPartyLedgerCsv,
  getCurrentIndianFYRange,
  type PartyLedgerStatement,
} from '../shared/party-ledger.ts';

export type LedgerPeriodPreset = 'all' | 'fy' | 'month' | '30d' | '90d' | 'custom';

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLedgerPresetRange(
  preset: Exclude<LedgerPeriodPreset, 'custom'>,
  today = new Date(),
): { from: string; to: string } {
  if (preset === 'all') {
    return { from: '', to: '' };
  }
  if (preset === 'fy') {
    return getCurrentIndianFYRange(today);
  }
  if (preset === 'month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: toIsoDate(start), to: toIsoDate(today) };
  }
  const daysBack = preset === '30d' ? 29 : 89;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysBack);
  return { from: toIsoDate(start), to: toIsoDate(today) };
}

export function formatLedgerTimestamp(date: Date | null): string {
  if (!date) return 'Syncing...';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function triggerPartyLedgerCsvDownload(statement: PartyLedgerStatement): string {
  const csv = buildPartyLedgerCsv(statement);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const filename = buildLedgerFilename(
    statement.party,
    statement.dateFrom,
    statement.dateTo,
    'csv',
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return filename;
}
