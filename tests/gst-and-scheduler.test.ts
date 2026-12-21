import assert from 'node:assert/strict';
import test from 'node:test';
import {
  amountInWordsINR,
  calculateInvoiceTotals,
  computeGSTINChecksum,
  formatInvoiceSeriesNumber,
  getIndianFinancialYear,
  resolveTaxMode,
  validateGSTIN,
} from '../src/shared/gst.ts';
import {
  computeReminderSchedule,
  computeRetryBackoffMs,
  interpolateEmailTemplate,
  isWithinQuietHours,
  shouldSendReminderForInvoice,
} from '../src/shared/scheduler-utils.ts';

test('GSTIN validation verifies 15-character format, state auto-detect, and Mod-36 checksum', () => {
  const validGstin = '29AABCS1429B1Z' + computeGSTINChecksum('29AABCS1429B1Z');
  const res = validateGSTIN(validGstin);
  assert.equal(res.valid, true);
  assert.equal(res.stateCode, '29');
  assert.equal(res.stateName, 'Karnataka');
  assert.equal(res.pan, 'AABCS1429B');

  const tampered = validGstin.slice(0, 14) + (validGstin[14] === 'A' ? 'B' : 'A');
  const bad = validateGSTIN(tampered);
  assert.equal(bad.valid, false);
  assert.match(bad.error ?? '', /Checksum mismatch/);
});

test('Place of Supply resolves intra-state CGST+SGST, UT CGST+UTGST, inter-state IGST, and SEZ/LUT', () => {
  assert.equal(
    resolveTaxMode({ supplierStateCode: '29', placeOfSupplyCode: '29' }).taxMode,
    'cgst_sgst',
  );
  assert.equal(
    resolveTaxMode({ supplierStateCode: '04', placeOfSupplyCode: '04' }).taxMode,
    'cgst_utgst',
  );
  assert.equal(
    resolveTaxMode({ supplierStateCode: '29', placeOfSupplyCode: '27' }).taxMode,
    'igst',
  );
  assert.equal(
    resolveTaxMode({ supplierStateCode: '29', placeOfSupplyCode: '33', supplyType: 'sez_with_lut' }).isZeroTaxSupply,
    true,
  );
  assert.equal(
    resolveTaxMode({ supplierStateCode: '29', placeOfSupplyCode: '29', isComposition: true }).documentTitle,
    'Bill of Supply',
  );
});

test('GST calculation handles tax-exclusive, tax-inclusive, bill discount, Cess, RCM, and TDS/TCS accurately', () => {
  const exclusive = calculateInvoiceTotals({
    supplierStateCode: '29',
    placeOfSupplyCode: '29',
    pricingMode: 'exclusive',
    billDiscountType: 'percent',
    billDiscountValue: 10,
    tdsRate: 2,
    items: [
      { name: 'CNC Controller', hsnSac: '8537', quantity: 2, unitPrice: 10000, gstRate: 18, cessRate: 1 },
    ],
  });
  assert.equal(exclusive.taxableSubtotal, 18000);
  assert.equal(exclusive.cgstTotal, 1620);
  assert.equal(exclusive.sgstTotal, 1620);
  assert.equal(exclusive.cessTotal, 180);
  assert.equal(exclusive.tdsAmount, 360);
  assert.equal(exclusive.grandTotal, 21060);

  const inclusive = calculateInvoiceTotals({
    supplierStateCode: '29',
    placeOfSupplyCode: '27',
    pricingMode: 'inclusive',
    items: [
      { name: 'Scanner', hsnSac: '8471', quantity: 1, unitPrice: 1180, gstRate: 18 },
    ],
  });
  assert.equal(inclusive.taxableSubtotal, 1000);
  assert.equal(inclusive.igstTotal, 180);
  assert.equal(inclusive.grandTotal, 1180);

  const rcm = calculateInvoiceTotals({
    supplierStateCode: '29',
    placeOfSupplyCode: '27',
    isRcm: true,
    items: [{ name: 'GTA Freight', hsnSac: '9965', quantity: 1, unitPrice: 10000, gstRate: 5 }],
  });
  assert.equal(rcm.taxPayableUnderRcm, 500);
  assert.equal(rcm.grandTotal, 10000);
});

test('INR Amount in Words and Financial Year Series Formatting', () => {
  assert.equal(amountInWordsINR(125430.5), 'Rupees One Lakh Twenty Five Thousand Four Hundred and Thirty and Fifty Paise Only');
  assert.equal(getIndianFinancialYear('2026-04-15'), '2026-27');
  assert.equal(getIndianFinancialYear('2026-02-15'), '2025-26');
  const num = formatInvoiceSeriesNumber('SP', '2026-27', 42);
  assert.equal(num, 'SP/2627/0042');
  assert.ok(num.length <= 16);
});

test('Email reminder scheduler offsets, stop-on-payment, quiet hours, retry backoff, and XSS escaping', () => {
  const schedule = computeReminderSchedule('2026-12-20');
  assert.deepEqual(
    schedule.map((s) => s.offsetDays),
    [-3, 0, 1, 7, 15],
  );
  assert.equal(schedule[0].triggerDate, '2026-12-17');
  assert.equal(schedule[4].triggerDate, '2027-01-04');

  assert.equal(shouldSendReminderForInvoice({ status: 'paid', balanceDue: 0, customerRemindersEnabled: true }), false);
  assert.equal(shouldSendReminderForInvoice({ status: 'sent', balanceDue: 5000, customerRemindersEnabled: false }), false);
  assert.equal(shouldSendReminderForInvoice({ status: 'overdue', balanceDue: 5000, customerRemindersEnabled: true }), true);

  // 17:00 UTC = 22:30 IST (within 21:00-08:00 quiet hours)
  assert.equal(isWithinQuietHours(new Date('2026-12-17T17:00:00Z'), 21, 8), true);
  // 05:00 UTC = 10:30 IST (outside quiet hours)
  assert.equal(isWithinQuietHours(new Date('2026-12-17T05:00:00Z'), 21, 8), false);

  assert.equal(computeRetryBackoffMs(1, 1000), 1000);
  assert.equal(computeRetryBackoffMs(3, 1000), 4000);

  const rendered = interpolateEmailTemplate(
    '<p>Hello {{customer}}, pay {{amount}}</p>',
    { customer: '<script>alert(1)</script>', amount: '₹5,000.00' },
    true,
  );
  assert.ok(!rendered.includes('<script>'));
  assert.ok(rendered.includes('&lt;script&gt;'));
});
