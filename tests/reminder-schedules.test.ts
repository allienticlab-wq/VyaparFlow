import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUpcomingReminderForecast,
  computeIstSendTimeUtc,
  formatOffsetLabel,
  normalizeReminderOffsets,
  REMINDER_SCHEDULE_PRESETS,
} from '../src/shared/scheduler-utils.ts';

test('normalizeReminderOffsets deduplicates, clamps, sorts ascending, and caps at 12 rules', () => {
  const result = normalizeReminderOffsets([15, -45, 0, 7, 7, 250, -3, 1, 2, 3, 4, 5, 6, 8, 9]);
  assert.equal(result.length, 12);
  assert.equal(result[0], -30);
  assert.equal(result[1], -3);
  assert.equal(result[2], 0);
  assert.ok(result.every((v, i, arr) => i === 0 || arr[i - 1]! < v));
});

test('computeIstSendTimeUtc converts IST send hour accurately to UTC', () => {
  // 09:00 IST = 03:30 UTC
  const dt = computeIstSendTimeUtc('2026-12-25', 9);
  assert.equal(dt.toISOString(), '2026-12-25T03:30:00.000Z');
  // 00:00 IST = previous day 18:30 UTC
  const midnight = computeIstSendTimeUtc('2026-12-25', 0);
  assert.equal(midnight.toISOString(), '2026-12-24T18:30:00.000Z');
});

test('formatOffsetLabel produces readable labels for before, on, and after due date', () => {
  assert.equal(formatOffsetLabel(-3), '3d before due');
  assert.equal(formatOffsetLabel(0), 'On due date');
  assert.equal(formatOffsetLabel(7), '7d overdue');
});

test('buildUpcomingReminderForecast skips paid/disabled invoices and orders by trigger date', () => {
  const forecast = buildUpcomingReminderForecast({
    invoices: [
      { id: 1, partyId: 10, invoiceNumber: 'INV-001', dueDate: '2026-12-25', status: 'sent', balanceDue: 5000, currency: 'INR' },
      { id: 2, partyId: 10, invoiceNumber: 'INV-002', dueDate: '2026-12-25', status: 'paid', balanceDue: 0, currency: 'INR' },
      { id: 3, partyId: 20, invoiceNumber: 'INV-003', dueDate: '2026-12-25', status: 'sent', balanceDue: 9000, currency: 'INR' },
    ],
    parties: [
      { id: 10, name: 'Acme', email: 'ap@acme.in', remindersEnabled: true },
      { id: 20, name: 'Opted Out Co', email: 'no@co.in', remindersEnabled: false },
    ],
    config: {
      enabled: true,
      offsets: REMINDER_SCHEDULE_PRESETS[0]!.offsets, // [-3, 0, 7]
      quietHoursStart: 21,
      quietHoursEnd: 8,
      maxPerMinute: 20,
    },
    todayStr: '2026-12-22',
  });
  assert.equal(forecast.length, 3);
  assert.deepEqual(
    forecast.map((f) => f.triggerDate),
    ['2026-12-22', '2026-12-25', '2027-01-01'],
  );
  assert.ok(forecast.every((f) => f.invoiceNumber === 'INV-001'));
});

test('buildUpcomingReminderForecast returns empty list when automation is paused', () => {
  const forecast = buildUpcomingReminderForecast({
    invoices: [
      { id: 1, partyId: 10, invoiceNumber: 'INV-001', dueDate: '2026-12-25', status: 'sent', balanceDue: 5000, currency: 'INR' },
    ],
    parties: [{ id: 10, name: 'Acme', email: 'ap@acme.in', remindersEnabled: true }],
    config: {
      enabled: false,
      offsets: [-3, 0, 7],
      quietHoursStart: 21,
      quietHoursEnd: 8,
      maxPerMinute: 20,
    },
    todayStr: '2026-12-22',
  });
  assert.equal(forecast.length, 0);
});
