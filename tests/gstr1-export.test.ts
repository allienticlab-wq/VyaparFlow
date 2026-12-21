import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCsvString,
  buildMultiSheetExcelXmlString,
  sanitizeExcelSheetName,
  sanitizeSpreadsheetText,
} from '../src/lib/export-utils.ts';
import {
  buildGstr1ExportDataset,
  buildGstr1ExportFilename,
  buildGstr1Sheet,
  buildGstr1SummarySheet,
} from '../src/shared/gstr1-export.ts';

const SAMPLE_PARTIES = [
  { id: 1, companyName: 'Acme Corp Pvt Ltd', gstin: '29AABCA1234F1Z5' },
  { id: 2, name: 'Walk-in Buyer', gstin: '' },
  { id: 3, companyName: 'Global Imports Inc', gstin: '' },
];

const SAMPLE_INVOICES = [
  {
    id: 10,
    invoiceNumber: 'INV/26-27/001',
    partyId: 1,
    status: 'paid',
    issueDate: '2026-12-05',
    placeOfSupplyCode: '29',
    supplyType: 'regular',
    isRcm: false,
    taxableSubtotal: 10000,
    cgstTotal: 900,
    sgstTotal: 900,
    utgstTotal: 0,
    igstTotal: 0,
    cessTotal: 100,
    totalTax: 1900,
    grandTotal: 11900,
    items: [
      {
        name: 'Servo Drive',
        hsnSac: '8504',
        unit: 'PCS',
        quantity: 2,
        gstRate: 18,
        taxableValue: 10000,
        cgstAmount: 900,
        sgstAmount: 900,
        utgstAmount: 0,
        igstAmount: 0,
        cessAmount: 100,
        totalTax: 1900,
        lineTotal: 11900,
      },
    ],
  },
  {
    id: 11,
    invoiceNumber: 'INV/26-27/002',
    partyId: 2,
    status: 'sent',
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
    totalTax: 900,
    grandTotal: 5900,
    items: [
      {
        name: 'Servo Drive',
        hsnSac: '8504',
        unit: 'PCS',
        quantity: 1,
        gstRate: 18,
        taxableValue: 5000,
        cgstAmount: 0,
        sgstAmount: 0,
        utgstAmount: 0,
        igstAmount: 900,
        cessAmount: 0,
        totalTax: 900,
        lineTotal: 5900,
      },
    ],
  },
  {
    id: 12,
    invoiceNumber: 'INV/26-27/003',
    partyId: 2,
    status: 'paid',
    issueDate: '2026-12-10',
    placeOfSupplyCode: '27',
    supplyType: 'regular',
    isRcm: false,
    taxableSubtotal: 2000,
    cgstTotal: 0,
    sgstTotal: 0,
    utgstTotal: 0,
    igstTotal: 360,
    cessTotal: 0,
    totalTax: 360,
    grandTotal: 2360,
    items: [
      {
        name: 'Control Cable',
        hsnSac: '8544',
        unit: 'MTR',
        quantity: 10,
        gstRate: 18,
        taxableValue: 2000,
        cgstAmount: 0,
        sgstAmount: 0,
        utgstAmount: 0,
        igstAmount: 360,
        cessAmount: 0,
        totalTax: 360,
        lineTotal: 2360,
      },
    ],
  },
  // Draft invoice must be excluded
  {
    id: 13,
    invoiceNumber: 'DRF-001',
    partyId: 1,
    status: 'draft',
    issueDate: '2026-12-11',
    placeOfSupplyCode: '29',
    supplyType: 'regular',
    isRcm: false,
    taxableSubtotal: 99999,
    cgstTotal: 0,
    sgstTotal: 0,
    utgstTotal: 0,
    igstTotal: 0,
    cessTotal: 0,
    totalTax: 0,
    grandTotal: 99999,
    items: [],
  },
  // Prior month invoice must be excluded when filtering 2026-12
  {
    id: 14,
    invoiceNumber: 'INV/26-27/000',
    partyId: 1,
    status: 'paid',
    issueDate: '2026-11-20',
    placeOfSupplyCode: '29',
    supplyType: 'regular',
    isRcm: false,
    taxableSubtotal: 1000,
    cgstTotal: 90,
    sgstTotal: 90,
    utgstTotal: 0,
    igstTotal: 0,
    cessTotal: 0,
    totalTax: 180,
    grandTotal: 1180,
    items: [
      {
        name: 'Servo Drive',
        hsnSac: '8504',
        unit: 'PCS',
        quantity: 1,
        gstRate: 18,
        taxableValue: 1000,
        cgstAmount: 90,
        sgstAmount: 90,
        utgstAmount: 0,
        igstAmount: 0,
        cessAmount: 0,
        totalTax: 180,
        lineTotal: 1180,
      },
    ],
  },
  // Export invoice without GSTIN should appear in HSN but not B2C
  {
    id: 15,
    invoiceNumber: 'EXP-001',
    partyId: 3,
    status: 'paid',
    issueDate: '2026-12-15',
    placeOfSupplyCode: '96',
    supplyType: 'export_with_lut',
    isRcm: false,
    taxableSubtotal: 3000,
    cgstTotal: 0,
    sgstTotal: 0,
    utgstTotal: 0,
    igstTotal: 0,
    cessTotal: 0,
    totalTax: 0,
    grandTotal: 3000,
    items: [
      {
        name: 'Consulting',
        hsnSac: '9983',
        unit: 'HRS',
        quantity: 3,
        gstRate: 0,
        taxableValue: 3000,
        cgstAmount: 0,
        sgstAmount: 0,
        utgstAmount: 0,
        igstAmount: 0,
        cessAmount: 0,
        totalTax: 0,
        lineTotal: 3000,
      },
    ],
  },
];

test('buildGstr1ExportDataset accurately separates B2B, aggregates B2C Table 7, and aggregates HSN Table 12 for period', () => {
  const ds = buildGstr1ExportDataset({
    gstin: '29abcde1234f1z5',
    legalName: 'Test Biz LLP',
    stateCode: '29',
    period: '2026-12',
    invoices: SAMPLE_INVOICES,
    parties: SAMPLE_PARTIES,
  });

  assert.equal(ds.fp, '122026');
  assert.equal(ds.b2b.length, 1);
  assert.equal(ds.b2b[0]!.invoiceNumber, 'INV/26-27/001');
  assert.equal(ds.b2b[0]!.cess, 100);
  assert.equal(ds.b2bTotals.invoiceValue, 11900);

  // Two inter-state B2C invoices at 18% to state 27 merge into 1 B2CS group
  assert.equal(ds.b2c.length, 1);
  assert.equal(ds.b2c[0]!.supplyType, 'INTER');
  assert.equal(ds.b2c[0]!.placeOfSupplyCode, '27');
  assert.equal(ds.b2c[0]!.invoiceCount, 2);
  assert.equal(ds.b2c[0]!.taxableValue, 7000);
  assert.equal(ds.b2c[0]!.igst, 1260);
  assert.equal(ds.b2cTotals.invoiceCount, 2);
  assert.equal(ds.b2cTotals.invoiceValue, 8260);

  // HSN aggregates 8504 (2 + 1 = 3 qty, 15000 taxable), 8544 (10 qty), and 9983 (3 qty export)
  assert.equal(ds.hsn.length, 3);
  const hsn8504 = ds.hsn.find((r) => r.hsnSac === '8504')!;
  assert.equal(hsn8504.totalQty, 3);
  assert.equal(hsn8504.taxableValue, 15000);
  assert.equal(hsn8504.uqc, 'PCS-PIECES');
  assert.equal(ds.hsnTotals.taxableValue, 20000);
  assert.equal(ds.hsnTotals.cess, 100);
});

test('GSTR-1 sheet builders format dates, include totals row, and sanitize filenames', () => {
  const ds = buildGstr1ExportDataset({
    gstin: '29AABCA1234F1Z5',
    legalName: 'Test Biz LLP',
    stateCode: '29',
    period: '2026-12',
    invoices: SAMPLE_INVOICES,
    parties: SAMPLE_PARTIES,
  });

  const b2bSheet = buildGstr1Sheet(ds, 'b2b', { dateFormat: 'gstn', includeTotals: true });
  assert.equal(b2bSheet.rows[0]![3], '05-12-2026');
  assert.equal(b2bSheet.totalsRow?.[0], 'TOTAL');
  assert.equal(b2bSheet.totalsRow?.[4], 11900);

  const b2cNoTotals = buildGstr1Sheet(ds, 'b2c', { includeTotals: false });
  assert.equal(b2cNoTotals.totalsRow, undefined);

  const summary = buildGstr1SummarySheet(ds);
  assert.equal(summary.name, 'GSTR-1 Summary');
  assert.equal(summary.rows.length, 5);

  const fname = buildGstr1ExportFilename({
    gstin: '29AABCA1234F1Z5',
    fp: '122026',
    scope: 'all',
    ext: 'xls',
  });
  assert.equal(fname, 'GSTR1_B2B_B2C_HSN_29AABCA1234F1Z5_122026.xls');
});

test('CSV and multi-sheet Excel exports neutralize formula injection and escape XML', () => {
  assert.equal(sanitizeSpreadsheetText('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetText('+cmd|calc'), "'+cmd|calc");
  assert.equal(sanitizeSpreadsheetText('-1+2'), "'-1+2");
  assert.equal(sanitizeSpreadsheetText('@IMPORT'), "'@IMPORT");
  assert.equal(sanitizeSpreadsheetText('Acme Corp'), 'Acme Corp');

  const csv = buildCsvString(
    ['Buyer', 'Amount', 'Formula'],
    [['Acme, "Pvt" Ltd', 1500.5, '=1+1']],
    ['TOTAL', 1500.5, ''],
  );
  assert.match(csv, /"Acme, ""Pvt"" Ltd",1500\.5,'=1\+1/);
  assert.match(csv, /TOTAL,1500\.5,/);

  assert.equal(sanitizeExcelSheetName('B2B/B2C: [Table 4]? Very Long Sheet Name Over 31 Chars'), 'B2B B2C Table 4 Very Long Sheet');

  const xml = buildMultiSheetExcelXmlString([
    { name: 'B2B (Table 4)', headers: ['Name', 'Val'], rows: [['R&D <Corp>', 420.5]], totalsRow: ['TOTAL', 420.5] },
    { name: 'HSN/Summary*', headers: ['HSN', 'Note'], rows: [['8504', '=CMD()']] },
  ]);
  assert.match(xml, /ss:Name="B2B \(Table 4\)"/);
  assert.match(xml, /ss:Name="HSN Summary"/);
  assert.match(xml, /R&amp;D &lt;Corp&gt;/);
  assert.match(xml, /<Data ss:Type="Number">420\.5<\/Data>/);
  assert.match(xml, /<Data ss:Type="String">&apos;=CMD\(\)<\/Data>/);
});
