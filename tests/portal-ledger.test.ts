import assert from 'node:assert/strict';
import test from 'node:test';
import { formatLedgerTimestamp, getLedgerPresetRange } from '../src/lib/portal-ledger.ts';

test('getLedgerPresetRange returns empty bounds for all-time ledger', () => {
  assert.deepEqual(getLedgerPresetRange('all', new Date('2026-12-22')), {
    from: '',
    to: '',
  });
});

test('getLedgerPresetRange computes current Indian FY accurately', () => {
  assert.deepEqual(getLedgerPresetRange('fy', new Date('2026-12-22')), {
    from: '2026-04-01',
    to: '2027-03-31',
  });
  assert.deepEqual(getLedgerPresetRange('fy', new Date('2026-02-10')), {
    from: '2025-04-01',
    to: '2026-03-31',
  });
});

test('getLedgerPresetRange computes month, 30d, and 90d rolling ranges accurately', () => {
  const ref = new Date(2026, 11, 22); // Dec 22, 2026 local
  assert.deepEqual(getLedgerPresetRange('month', ref), {
    from: '2026-12-01',
    to: '2026-12-22',
  });
  assert.deepEqual(getLedgerPresetRange('30d', ref), {
    from: '2026-11-23',
    to: '2026-12-22',
  });
  assert.deepEqual(getLedgerPresetRange('90d', ref), {
    from: '2026-09-24',
    to: '2026-12-22',
  });
});

test('formatLedgerTimestamp returns fallback when unsynced and formatted time when synced', () => {
  assert.equal(formatLedgerTimestamp(null), 'Syncing...');
  const formatted = formatLedgerTimestamp(new Date(2026, 11, 22, 14, 5, 9));
  assert.match(formatted, /02:05:09/i);
});
