import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanEmailList,
  computeNextRunDate,
  estimateMonthlyEquivalent,
  estimateRecurringProfileTotal,
  evaluatePostRunLifecycle,
  formatDispatchModeLabel,
  formatFrequencyLabel,
  isValidEmailList,
  parseRecurringTemplatePayload,
  previewUpcomingRunDates,
  renderRecurringSubject,
} from '../src/shared/recurring.ts';

test('computeNextRunDate handles calendar month-end clamping and leap years', () => {
  assert.equal(computeNextRunDate('2026-01-31', 'monthly', 1), '2026-02-28');
  assert.equal(computeNextRunDate('2024-01-31', 'monthly', 1), '2024-02-29');
  assert.equal(computeNextRunDate('2026-11-30', 'quarterly', 1), '2027-02-28');
  assert.equal(computeNextRunDate('2026-08-31', 'half_yearly', 1), '2027-02-28');
  assert.equal(computeNextRunDate('2024-02-29', 'yearly', 1), '2025-02-28');
  assert.equal(computeNextRunDate('2026-12-01', 'biweekly', 1), '2026-12-15');
  assert.equal(computeNextRunDate('2026-12-01', 'custom', 10), '2026-12-11');
  assert.equal(computeNextRunDate('2026-12-01', 'weekly', 2), '2026-12-15');
});

test('previewUpcomingRunDates respects endDate and maxRuns caps', () => {
  const byEnd = previewUpcomingRunDates('2026-01-15', 'monthly', 1, '2026-03-01', null, 0, 5);
  assert.deepEqual(byEnd, ['2026-01-15', '2026-02-15']);

  const byMax = previewUpcomingRunDates('2026-01-15', 'monthly', 1, null, 4, 2, 5);
  assert.deepEqual(byMax, ['2026-01-15', '2026-02-15']);
});

test('evaluatePostRunLifecycle pauses profiles on maxRuns or past endDate', () => {
  assert.deepEqual(
    evaluatePostRunLifecycle({ nextRunDate: '2026-04-01', endDate: null, runCount: 5, maxRuns: 5 }),
    { nextStatus: 'paused', completedReason: 'max_runs' },
  );
  assert.deepEqual(
    evaluatePostRunLifecycle({ nextRunDate: '2026-05-01', endDate: '2026-04-30', runCount: 2, maxRuns: null }),
    { nextStatus: 'paused', completedReason: 'end_date' },
  );
  assert.deepEqual(
    evaluatePostRunLifecycle({ nextRunDate: '2026-04-30', endDate: '2026-04-30', runCount: 2, maxRuns: 5 }),
    { nextStatus: 'active', completedReason: '' },
  );
});

test('parseRecurringTemplatePayload preserves compatibility with legacy profiles', () => {
  const parsed = parseRecurringTemplatePayload({
    frequency: 'monthly',
    intervalDays: 30,
    autoSend: false,
    templatePayload: {
      items: [{ name: 'AMC Support', quantity: 2, unitPrice: 1000, gstRate: 18, discountPct: 10 }],
    },
  });
  assert.equal(parsed.schedule.frequency, 'monthly');
  assert.equal(parsed.schedule.intervalCount, 1);
  assert.equal(parsed.dispatch.mode, 'draft_only');
  assert.equal(parsed.dispatch.paymentTermsDays, 15);
  assert.equal(parsed.dispatch.seriesPrefix, 'VF');
  assert.equal(parsed.items[0]?.discountValue, 10);
});

test('format labels, email list validation, subject rendering, and totals calculation', () => {
  assert.equal(formatFrequencyLabel('custom', 10), 'Every 10 days');
  assert.equal(formatFrequencyLabel('biweekly', 1), 'Bi-weekly');
  assert.equal(formatFrequencyLabel('monthly', 2), 'Every 2 months');
  assert.equal(formatDispatchModeLabel('finalize_and_email'), 'Issue & Email');
  assert.equal(formatDispatchModeLabel('draft_only'), 'Save Draft');

  assert.equal(isValidEmailList('a@b.com, ops@company.in'), true);
  assert.equal(isValidEmailList('not-an-email'), false);
  assert.equal(cleanEmailList('a@b.com ;  c@d.in'), 'a@b.com, c@d.in');

  assert.equal(
    renderRecurringSubject('Bill {{invoiceNumber}} — {{amount}} (Due {{dueDate}})\nExtra', {
      invoiceNumber: 'VF-2026-001',
      businessName: 'Vyapar',
      customerName: 'Acme',
      profileName: 'Retainer',
      dueDate: '2026-12-31',
      amount: '₹1,180.00',
    }),
    'Bill VF-2026-001 — ₹1,180.00 (Due 2026-12-31) Extra',
  );

  const excl = estimateRecurringProfileTotal(
    [{ name: 'Retainer', hsnSac: '9983', quantity: 1, unit: 'NOS', unitPrice: 1000, gstRate: 18 }],
    'exclusive',
  );
  assert.equal(excl.grandTotal, 1180);

  const incl = estimateRecurringProfileTotal(
    [{ name: 'Retainer', hsnSac: '9983', quantity: 1, unit: 'NOS', unitPrice: 1180, gstRate: 18 }],
    'inclusive',
  );
  assert.equal(incl.grandTotal, 1180);
  assert.equal(incl.taxableSubtotal, 1000);

  assert.equal(estimateMonthlyEquivalent(3000, 'quarterly', 1), 1000);
});
