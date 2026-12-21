import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGstr3b, formatReturnPeriod } from '../src/shared/gstr3b.ts';

test('formatReturnPeriod generates MMYYYY fp and next-month 20th due date including Dec->Jan rollover', () => {
  const dec = formatReturnPeriod('2026-12');
  assert.equal(dec.fp, '122026');
  assert.equal(dec.label, 'December 2026');
  assert.equal(dec.dueDate, '2027-01-20');

  const mar = formatReturnPeriod('2026-03');
  assert.equal(mar.fp, '032026');
  assert.equal(mar.dueDate, '2026-04-20');

  const all = formatReturnPeriod('all');
  assert.equal(all.dueDate, null);
});

test('computeGstr3b computes Tables 3.1, 3.2, 4, 5, RCM cash, and Rule 88A ITC set-off accurately', () => {
  const report = computeGstr3b({
    org: {
      name: 'Kaveri Precision Tools',
      legalName: 'Kaveri Precision Tools Pvt Ltd',
      gstin: '29AABCK1234F1Z2', // valid state code 29
      stateCode: '29',
    },
    parties: [
      { id: 1, gstin: '29AABCA1111A1Z5', stateCode: '29' }, // Registered intra-state customer
      { id: 2, gstin: '', stateCode: '27' }, // Unregistered inter-state customer (MH)
      { id: 3, gstin: '27AABCV2222B1Z1', stateCode: '27' }, // Registered inter-state vendor (MH)
      { id: 4, gstin: '', stateCode: '29' }, // Unregistered vendor (ineligible ITC)
    ],
    invoices: [
      // Intra-state regular B2B: 100000 + 9000 CGST + 9000 SGST
      {
        id: 101,
        invoiceNumber: 'INV/2627/0001',
        partyId: 1,
        issueDate: '2026-12-05',
        status: 'paid',
        placeOfSupplyCode: '29',
        supplyType: 'regular',
        isRcm: false,
        isComposition: false,
        taxableSubtotal: 100000,
        cgstTotal: 9000,
        sgstTotal: 9000,
        utgstTotal: 0,
        igstTotal: 0,
        cessTotal: 0,
        totalTax: 18000,
        grandTotal: 118000,
      },
      // Inter-state B2C (Table 3.2): 50000 + 9000 IGST
      {
        id: 102,
        invoiceNumber: 'INV/2627/0002',
        partyId: 2,
        issueDate: '2026-12-10',
        status: 'sent',
        placeOfSupplyCode: '27',
        supplyType: 'regular',
        isRcm: false,
        isComposition: false,
        taxableSubtotal: 50000,
        cgstTotal: 0,
        sgstTotal: 0,
        utgstTotal: 0,
        igstTotal: 9000,
        cessTotal: 0,
        totalTax: 9000,
        grandTotal: 59000,
      },
      // Export zero-rated with LUT (3.1b)
      {
        id: 103,
        invoiceNumber: 'EXP/2627/0001',
        partyId: 2,
        issueDate: '2026-12-12',
        status: 'sent',
        placeOfSupplyCode: '96',
        supplyType: 'export_with_lut',
        isRcm: false,
        isComposition: false,
        taxableSubtotal: 25000,
        cgstTotal: 0,
        sgstTotal: 0,
        utgstTotal: 0,
        igstTotal: 0,
        cessTotal: 0,
        totalTax: 0,
        grandTotal: 25000,
      },
      // RCM invoice (3.1d): 10000 + 1800 IGST (cash only)
      {
        id: 104,
        invoiceNumber: 'RCM/2627/0001',
        partyId: 3,
        issueDate: '2026-12-14',
        status: 'sent',
        placeOfSupplyCode: '27',
        supplyType: 'regular',
        isRcm: true,
        isComposition: false,
        taxableSubtotal: 10000,
        cgstTotal: 0,
        sgstTotal: 0,
        utgstTotal: 0,
        igstTotal: 1800,
        cessTotal: 0,
        totalTax: 1800,
        grandTotal: 10000,
      },
      // Draft invoice — MUST be excluded
      {
        id: 105,
        invoiceNumber: 'DRAFT/0001',
        partyId: 1,
        issueDate: '2026-12-15',
        status: 'draft',
        placeOfSupplyCode: '29',
        supplyType: 'regular',
        isRcm: false,
        isComposition: false,
        taxableSubtotal: 99999,
        cgstTotal: 9000,
        sgstTotal: 9000,
        utgstTotal: 0,
        igstTotal: 0,
        cessTotal: 0,
        totalTax: 18000,
        grandTotal: 117999,
      },
      // Different month — MUST be excluded when filtering period=2026-12
      {
        id: 106,
        invoiceNumber: 'INV/2627/0000',
        partyId: 1,
        issueDate: '2026-11-20',
        status: 'paid',
        placeOfSupplyCode: '29',
        supplyType: 'regular',
        isRcm: false,
        isComposition: false,
        taxableSubtotal: 40000,
        cgstTotal: 3600,
        sgstTotal: 3600,
        utgstTotal: 0,
        igstTotal: 0,
        cessTotal: 0,
        totalTax: 7200,
        grandTotal: 47200,
      },
    ],
    notes: [
      // Intra-state credit note reduces 3.1(a) by 10000 taxable, 900 CGST, 900 SGST
      {
        id: 1,
        noteNumber: 'CN/001',
        partyId: 1,
        kind: 'credit_note',
        issueDate: '2026-12-18',
        placeOfSupplyCode: '29',
        subtotal: 10000,
        totalTax: 1800,
        grandTotal: 11800,
      },
    ],
    purchases: [
      // Eligible inter-state IGST purchase bill: 12000 IGST ITC
      {
        id: 1,
        docNumber: 'PB/001',
        vendorId: 3,
        kind: 'purchase_bill',
        status: 'received',
        issueDate: '2026-12-08',
        placeOfSupplyCode: '29',
        itcEligible: true,
        subtotal: 66666.67,
        totalTax: 12000,
        grandTotal: 78666.67,
      },
      // Unregistered vendor purchase bill: MUST go to 4(D)(2) Ineligible
      {
        id: 2,
        docNumber: 'PB/002',
        vendorId: 4,
        kind: 'purchase_bill',
        status: 'received',
        issueDate: '2026-12-09',
        placeOfSupplyCode: '29',
        itcEligible: true,
        subtotal: 10000,
        totalTax: 1800,
        grandTotal: 11800,
      },
      // Exempt inward supply: MUST go to Table 5
      {
        id: 3,
        docNumber: 'PB/003',
        vendorId: 4,
        kind: 'purchase_bill',
        status: 'received',
        issueDate: '2026-12-11',
        placeOfSupplyCode: '29',
        itcEligible: false,
        subtotal: 5000,
        totalTax: 0,
        grandTotal: 5000,
      },
    ],
    expenses: [
      // Intra-state GST expense: 1000 CGST + 1000 SGST
      {
        id: 1,
        category: 'Software',
        expenseDate: '2026-12-12',
        amount: 11111,
        gstAmount: 2000,
      },
    ],
    period: '2026-12',
  });

  assert.equal(report.fp, '122026');
  assert.deepEqual(report.availablePeriods, ['2026-12', '2026-11']);

  // Table 3.1(a) = 100k + 50k - 10k CN = 140k taxable; IGST=9000, CGST=8100, SGST=8100
  assert.equal(report.table31.osup_det.txval, 140000);
  assert.equal(report.table31.osup_det.iamt, 9000);
  assert.equal(report.table31.osup_det.camt, 8100);
  assert.equal(report.table31.osup_det.samt, 8100);

  // Table 3.1(b) exports = 25k
  assert.equal(report.table31.osup_zero.txval, 25000);

  // Table 3.1(d) RCM = 10k taxable, 1800 IGST
  assert.equal(report.table31.isup_rev.iamt, 1800);

  // Table 3.2 unregistered inter-state B2C = MH (27), 50k, 9000 IGST
  assert.equal(report.table32.unreg_details.length, 1);
  assert.equal(report.table32.unreg_details[0].pos, '27');
  assert.equal(report.table32.unreg_details[0].iamt, 9000);

  // Table 4: Eligible ITC = 12000 IGST + 1800 RCM IGST + 1000 CGST + 1000 SGST = 15800
  assert.equal(report.table4.allOtherItc.iamt, 12000);
  assert.equal(report.table4.allOtherItc.camt, 1000);
  assert.equal(report.table4.allOtherItc.samt, 1000);
  assert.equal(report.table4.inwardRcm.iamt, 1800);
  assert.equal(report.table4.netItc.iamt, 13800);
  assert.equal(report.table4.ineligibleOthers.camt, 900);
  assert.equal(report.table4.ineligibleOthers.samt, 900);

  // Table 5: Exempt intra-state inward = 5000
  assert.equal(report.table5.intraStateExempt, 5000);

  // Table 6.1 Rule 88A set-off:
  // Forward liability: IGST 9000, CGST 8100, SGST 8100
  // IGST ITC 13800 -> pays 9000 IGST (rem 4800), then 4800 CGST (CGST liab rem 3300)
  // CGST ITC 1000 -> pays 1000 CGST (CGST forward cash = 2300)
  // SGST ITC 1000 -> pays 1000 SGST (SGST forward cash = 7100)
  // RCM IGST 1800 -> paid strictly in cash!
  const igstRow = report.table61.rows[0];
  const cgstRow = report.table61.rows[1];
  const sgstRow = report.table61.rows[2];

  assert.equal(igstRow.paidUsingIgst, 9000);
  assert.equal(igstRow.rcmPayableCash, 1800);
  assert.equal(igstRow.totalCashPayable, 1800);

  assert.equal(cgstRow.paidUsingIgst, 4800);
  assert.equal(cgstRow.paidUsingCgst, 1000);
  assert.equal(cgstRow.cashPayableForward, 2300);

  assert.equal(sgstRow.paidUsingSgst, 1000);
  assert.equal(sgstRow.cashPayableForward, 7100);

  // Verify draft invoice count & checklist warning
  assert.equal(report.summary.draftInvoiceCount, 1);
  assert.equal(report.summary.ineligiblePurchaseCount, 1);
  assert.equal((report.filingJson as { ret_period: string }).ret_period, '122026');
});
