import assert from 'node:assert/strict';
import test from 'node:test';
import { computeGSTINChecksum } from '../src/shared/gst.ts';
import { buildGstnGstr1Payload, validateGstr1ForGstn } from '../src/shared/gstn-gstr1.ts';

const validGstin = (first14: string) => `${first14}${computeGSTINChecksum(first14)}`;

test('buildGstnGstr1Payload groups B2B by CTIN, aggregates B2CS, splits exports, and formats DD-MM-YYYY dates', () => {
  const supGstin = validGstin('29AABCK1234F1Z');
  const buyerGstin = validGstin('27AABCB5678G1Z');

  const payload = buildGstnGstr1Payload({
    gstin: supGstin,
    stateCode: '29',
    fp: '122026',
    parties: [
      { id: 1, gstin: buyerGstin },
      { id: 2, gstin: '' },
    ],
    invoices: [
      {
        id: 1,
        invoiceNumber: 'INV/2627/0001',
        partyId: 1,
        issueDate: '2026-12-05',
        placeOfSupplyCode: '27',
        supplyType: 'regular',
        isRcm: false,
        taxableSubtotal: 10000,
        cgstTotal: 0,
        sgstTotal: 0,
        utgstTotal: 0,
        igstTotal: 1800,
        cessTotal: 0,
        grandTotal: 11800,
      },
      {
        id: 2,
        invoiceNumber: 'INV/2627/0002',
        partyId: 1,
        issueDate: '2026-12-08',
        placeOfSupplyCode: '27',
        supplyType: 'regular',
        isRcm: false,
        taxableSubtotal: 5000,
        cgstTotal: 0,
        sgstTotal: 0,
        utgstTotal: 0,
        igstTotal: 900,
        cessTotal: 0,
        grandTotal: 5900,
      },
      {
        id: 3,
        invoiceNumber: 'POS/2627/0001',
        partyId: 2,
        issueDate: '2026-12-09',
        placeOfSupplyCode: '29',
        supplyType: 'regular',
        isRcm: false,
        taxableSubtotal: 2000,
        cgstTotal: 180,
        sgstTotal: 180,
        utgstTotal: 0,
        igstTotal: 0,
        cessTotal: 0,
        grandTotal: 2360,
      },
      {
        id: 4,
        invoiceNumber: 'EXP/2627/0001',
        partyId: 2,
        issueDate: '2026-12-10',
        placeOfSupplyCode: '96',
        supplyType: 'export_with_lut',
        isRcm: false,
        taxableSubtotal: 8000,
        cgstTotal: 0,
        sgstTotal: 0,
        utgstTotal: 0,
        igstTotal: 0,
        cessTotal: 0,
        grandTotal: 8000,
      },
    ],
    notes: [
      {
        noteNumber: 'CN/2627/0001',
        partyId: 1,
        kind: 'credit_note',
        issueDate: '2026-12-12',
        placeOfSupplyCode: '27',
        subtotal: 1000,
        totalTax: 180,
        grandTotal: 1180,
      },
    ],
    hsnRows: [
      { hsnSac: '8483', qty: 5, taxable: 17000, cgst: 180, sgst: 180, igst: 2700, cess: 0 },
    ],
  });

  assert.equal(payload.b2b.length, 1);
  assert.equal(payload.b2b[0].inv.length, 2);
  assert.equal(payload.b2b[0].inv[0].idt, '05-12-2026');
  assert.equal(payload.b2cs.length, 1);
  assert.equal(payload.b2cs[0].sply_ty, 'INTRA');
  assert.equal(payload.exp.length, 1);
  assert.equal(payload.exp[0].exp_typ, 'WOPAY');
  assert.equal(payload.cdnr.length, 1);
  assert.equal(payload.hsn.data[0].hsn_sc, '8483');

  const check = validateGstr1ForGstn(payload);
  assert.equal(check.valid, true);
  assert.equal(check.errors.length, 0);
  assert.equal(check.stats.b2bCount, 2);
  assert.equal(check.stats.expCount, 1);
  assert.equal(check.stats.cdnrCount, 1);
});

test('validateGstr1ForGstn catches invalid GSTIN, long invoice numbers, and malformed fp', () => {
  const result = validateGstr1ForGstn({
    gstin: 'BADGSTIN',
    fp: '202612',
    gt: 1000,
    cur_gt: 1000,
    b2b: [
      {
        ctin: '27BADCTIN123456',
        inv: [
          {
            inum: 'VERY-LONG-INVOICE-NUMBER-OVER-16',
            idt: '05-12-2026',
            val: 1000,
            pos: '99',
            rchrg: 'N',
            inv_typ: 'R',
            txval: 1000,
            iamt: 0,
            camt: 0,
            samt: 0,
            csamt: 0,
          },
        ],
      },
    ],
    b2cs: [],
    cdnr: [],
    exp: [],
    hsn: { data: [] },
  });

  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.section === 'profile' && e.reference === 'BADGSTIN'));
  assert.ok(result.errors.some((e) => e.reference === '202612'));
  assert.ok(result.errors.some((e) => e.reference === 'VERY-LONG-INVOICE-NUMBER-OVER-16'));
  assert.ok(result.errors.some((e) => e.message.includes('Place of Supply')));
  assert.ok(result.warnings.length >= 1);
});
