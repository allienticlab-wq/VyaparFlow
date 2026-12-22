import { getStateByCode, round2 } from './gst.ts';

export type Gstr1ExportSection = 'b2b' | 'b2c' | 'hsn';
export type Gstr1DateFormat = 'iso' | 'gstn';

export interface Gstr1B2bRow {
  ctin: string;
  receiverName: string;
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  invoiceValue: number;
  placeOfSupplyCode: string;
  placeOfSupply: string;
  reverseCharge: 'Y' | 'N';
  invoiceType: string;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface Gstr1B2cRow {
  supplyType: 'INTRA' | 'INTER';
  placeOfSupplyCode: string;
  placeOfSupply: string;
  type: 'OE';
  gstRate: number;
  invoiceCount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
  totalValue: number;
}

export interface Gstr1HsnRow {
  hsnSac: string;
  description: string;
  uqc: string;
  gstRate: number;
  totalQty: number;
  totalValue: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface Gstr1Totals {
  invoiceValue: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface Gstr1ExportDataset {
  gstin: string;
  legalName: string;
  period: string; // 'all' or 'YYYY-MM'
  fp: string; // MMYYYY or 'ALL'
  b2b: Gstr1B2bRow[];
  b2bTotals: Gstr1Totals;
  b2c: Gstr1B2cRow[];
  b2cTotals: Gstr1Totals & { invoiceCount: number };
  hsn: Gstr1HsnRow[];
  hsnTotals: Gstr1Totals & { totalQty: number };
}

export interface ExportSheetData {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

const UQC_MAP: Record<string, string> = {
  PCS: 'PCS-PIECES',
  PC: 'PCS-PIECES',
  NOS: 'NOS-NUMBERS',
  NO: 'NOS-NUMBERS',
  KG: 'KGS-KILOGRAMS',
  KGS: 'KGS-KILOGRAMS',
  G: 'GMS-GRAMMES',
  GM: 'GMS-GRAMMES',
  LTR: 'LTR-LITRES',
  L: 'LTR-LITRES',
  M: 'MTR-METRES',
  MTR: 'MTR-METRES',
  BOX: 'BOX-BOX',
  SET: 'SET-SETS',
  BAG: 'BAG-BAGS',
  BDL: 'BDL-BUNDLES',
  HRS: 'OTH-OTHERS',
  HR: 'OTH-OTHERS',
  DAY: 'OTH-OTHERS',
  DAYS: 'OTH-OTHERS',
  MON: 'OTH-OTHERS',
  MONTH: 'OTH-OTHERS',
  UNT: 'UNT-UNITS',
  UNIT: 'UNT-UNITS',
  SQF: 'SQF-SQUARE FEET',
  SQM: 'SQM-SQUARE METERS',
};

function normalizeUqc(unit?: string | null): string {
  const clean = (unit || 'PCS').trim().toUpperCase();
  if (!clean) return 'OTH-OTHERS';
  return UQC_MAP[clean] || `${clean.slice(0, 3)}-${clean}`;
}

function formatPosLabel(code?: string | null): { code: string; label: string } {
  const clean = (code || '29').trim().padStart(2, '0');
  const st = getStateByCode(clean);
  return {
    code: clean,
    label: st ? `${clean}-${st.name}` : clean,
  };
}

function formatInvoiceTypeLabel(supplyType?: string | null): string {
  switch (supplyType) {
    case 'sez_without_lut':
      return 'SEZ supplies with payment';
    case 'sez_with_lut':
      return 'SEZ supplies without payment';
    case 'deemed_export':
      return 'Deemed Exp';
    default:
      return 'Regular B2B';
  }
}

export function formatGstr1Date(isoDate: string, fmt: Gstr1DateFormat): string {
  if (fmt === 'iso' || !isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

export interface Gstr1InvoiceLike {
  id: number;
  invoiceNumber: string;
  partyId: number;
  status: string;
  issueDate: string;
  placeOfSupplyCode: string;
  supplyType: string;
  isRcm: boolean;
  taxableSubtotal: number;
  cgstTotal: number;
  sgstTotal: number;
  utgstTotal: number;
  igstTotal: number;
  cessTotal: number;
  totalTax: number;
  grandTotal: number;
  items: Array<{
    name?: string;
    hsnSac?: string;
    unit?: string;
    quantity?: number;
    gstRate?: number;
    taxableValue?: number;
    cgstAmount?: number;
    sgstAmount?: number;
    utgstAmount?: number;
    igstAmount?: number;
    cessAmount?: number;
    totalTax?: number;
    lineTotal?: number;
  }>;
}

export interface Gstr1PartyLike {
  id: number;
  name?: string;
  companyName?: string;
  gstin?: string | null;
}

export function buildGstr1ExportDataset(params: {
  gstin?: string | null;
  legalName?: string | null;
  stateCode?: string | null;
  period: string; // 'all' or 'YYYY-MM'
  fp?: string;
  invoices: Gstr1InvoiceLike[];
  parties: Gstr1PartyLike[];
}): Gstr1ExportDataset {
  const orgState = (params.stateCode || '29').trim().padStart(2, '0');
  const cleanPeriod = /^\d{4}-\d{2}$/.test(params.period) ? params.period : 'all';
  const fp =
    params.fp ||
    (cleanPeriod === 'all' ? 'ALL' : `${cleanPeriod.slice(5, 7)}${cleanPeriod.slice(0, 4)}`);

  const partyMap = new Map(params.parties.map((p) => [p.id, p]));
  const eligibleInvoices = params.invoices.filter((inv) => {
    if (inv.status === 'draft' || inv.status === 'void') return false;
    if (cleanPeriod !== 'all' && (!inv.issueDate || inv.issueDate.slice(0, 7) !== cleanPeriod)) {
      return false;
    }
    return true;
  });

  const b2b: Gstr1B2bRow[] = [];
  const b2cMap = new Map<string, Gstr1B2cRow & { _invIds: Set<number> }>();
  const hsnMap = new Map<string, Gstr1HsnRow>();

  for (const inv of eligibleInvoices) {
    const party = partyMap.get(inv.partyId);
    const ctin = (party?.gstin || '').trim().toUpperCase();
    const pos = formatPosLabel(inv.placeOfSupplyCode || orgState);
    const sgstPlusUt = round2((inv.sgstTotal || 0) + (inv.utgstTotal || 0));
    const cgst = round2(inv.cgstTotal || 0);
    const igst = round2(inv.igstTotal || 0);
    const cess = round2(inv.cessTotal || 0);
    const totalTax = round2(cgst + sgstPlusUt + igst + cess);
    const taxableValue = round2(inv.taxableSubtotal || 0);
    const invoiceValue = round2(inv.grandTotal || 0);

    // Track HSN Table 12 from line items (all outward supplies)
    for (const item of inv.items || []) {
      const hsnSac = (item.hsnSac || '').trim() || '9999';
      const uqc = normalizeUqc(item.unit);
      const gstRate = round2(Number(item.gstRate || 0));
      const key = `${hsnSac}|${uqc}|${gstRate}`;
      const existing = hsnMap.get(key) ?? {
        hsnSac,
        description: (item.name || '').trim() || 'Goods / Services',
        uqc,
        gstRate,
        totalQty: 0,
        totalValue: 0,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        cess: 0,
        totalTax: 0,
      };
      const qty = Number(item.quantity || 0);
      const itemTaxable = Number(item.taxableValue || 0);
      const itemCgst = Number(item.cgstAmount || 0);
      const itemSgst = Number(item.sgstAmount || 0) + Number(item.utgstAmount || 0);
      const itemIgst = Number(item.igstAmount || 0);
      const itemCess = Number(item.cessAmount || 0);
      const itemTax = itemCgst + itemSgst + itemIgst + itemCess;
      const itemTotal =
        item.lineTotal !== undefined && item.lineTotal > 0 ? Number(item.lineTotal) : itemTaxable + itemTax;

      existing.totalQty = round2(existing.totalQty + qty);
      existing.taxableValue = round2(existing.taxableValue + itemTaxable);
      existing.cgst = round2(existing.cgst + itemCgst);
      existing.sgst = round2(existing.sgst + itemSgst);
      existing.igst = round2(existing.igst + itemIgst);
      existing.cess = round2(existing.cess + itemCess);
      existing.totalTax = round2(existing.totalTax + itemTax);
      existing.totalValue = round2(existing.totalValue + itemTotal);
      hsnMap.set(key, existing);
    }

    // Export invoices without GSTIN are reported in EXP table rather than B2CS
    if (inv.supplyType.startsWith('export') && !ctin) {
      continue;
    }

    if (ctin) {
      b2b.push({
        ctin,
        receiverName: (party?.companyName || party?.name || 'Registered Buyer').trim(),
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.issueDate,
        invoiceValue,
        placeOfSupplyCode: pos.code,
        placeOfSupply: pos.label,
        reverseCharge: inv.isRcm ? 'Y' : 'N',
        invoiceType: formatInvoiceTypeLabel(inv.supplyType),
        taxableValue,
        cgst,
        sgst: sgstPlusUt,
        igst,
        cess,
        totalTax,
      });
    } else {
      const supplyType: 'INTRA' | 'INTER' = pos.code === orgState ? 'INTRA' : 'INTER';
      // Determine rate buckets from invoice line items so B2CS matches Table 7 rate-wise grouping
      const itemBuckets = new Map<number, { tx: number; cg: number; sg: number; ig: number; cs: number }>();
      if (inv.items && inv.items.length > 0) {
        for (const item of inv.items) {
          const r = round2(Number(item.gstRate || 0));
          const b = itemBuckets.get(r) ?? { tx: 0, cg: 0, sg: 0, ig: 0, cs: 0 };
          b.tx += Number(item.taxableValue || 0);
          b.cg += Number(item.cgstAmount || 0);
          b.sg += Number(item.sgstAmount || 0) + Number(item.utgstAmount || 0);
          b.ig += Number(item.igstAmount || 0);
          b.cs += Number(item.cessAmount || 0);
          itemBuckets.set(r, b);
        }
      } else {
        const impliedRate = taxableValue > 0 ? round2((totalTax / taxableValue) * 100) : 0;
        itemBuckets.set(impliedRate, { tx: taxableValue, cg: cgst, sg: sgstPlusUt, ig: igst, cs: cess });
      }

      for (const [rate, b] of itemBuckets.entries()) {
        const key = `${supplyType}|${pos.code}|${rate}`;
        const row = b2cMap.get(key) ?? {
          supplyType,
          placeOfSupplyCode: pos.code,
          placeOfSupply: pos.label,
          type: 'OE' as const,
          gstRate: rate,
          invoiceCount: 0,
          taxableValue: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          cess: 0,
          totalTax: 0,
          totalValue: 0,
          _invIds: new Set<number>(),
        };
        const bucketTax = b.cg + b.sg + b.ig + b.cs;
        row._invIds.add(inv.id);
        row.invoiceCount = row._invIds.size;
        row.taxableValue = round2(row.taxableValue + b.tx);
        row.cgst = round2(row.cgst + b.cg);
        row.sgst = round2(row.sgst + b.sg);
        row.igst = round2(row.igst + b.ig);
        row.cess = round2(row.cess + b.cs);
        row.totalTax = round2(row.totalTax + bucketTax);
        row.totalValue = round2(row.totalValue + b.tx + bucketTax);
        b2cMap.set(key, row);
      }
    }
  }

  b2b.sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.invoiceNumber.localeCompare(b.invoiceNumber));
  const b2c: Gstr1B2cRow[] = Array.from(b2cMap.values())
    .map(({ _invIds, ...rest }) => rest)
    .sort((a, b) => a.placeOfSupplyCode.localeCompare(b.placeOfSupplyCode) || a.gstRate - b.gstRate);
  const hsn: Gstr1HsnRow[] = Array.from(hsnMap.values()).sort(
    (a, b) => a.hsnSac.localeCompare(b.hsnSac) || a.gstRate - b.gstRate,
  );

  const b2bTotals: Gstr1Totals = {
    invoiceValue: round2(b2b.reduce((s, r) => s + r.invoiceValue, 0)),
    taxableValue: round2(b2b.reduce((s, r) => s + r.taxableValue, 0)),
    cgst: round2(b2b.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(b2b.reduce((s, r) => s + r.sgst, 0)),
    igst: round2(b2b.reduce((s, r) => s + r.igst, 0)),
    cess: round2(b2b.reduce((s, r) => s + r.cess, 0)),
    totalTax: round2(b2b.reduce((s, r) => s + r.totalTax, 0)),
  };

  const b2cUniqueInvoices = new Set<number>();
  for (const entry of b2cMap.values()) {
    for (const id of entry._invIds) b2cUniqueInvoices.add(id);
  }
  const b2cTotals: Gstr1Totals & { invoiceCount: number } = {
    invoiceCount: b2cUniqueInvoices.size,
    invoiceValue: round2(b2c.reduce((s, r) => s + r.totalValue, 0)),
    taxableValue: round2(b2c.reduce((s, r) => s + r.taxableValue, 0)),
    cgst: round2(b2c.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(b2c.reduce((s, r) => s + r.sgst, 0)),
    igst: round2(b2c.reduce((s, r) => s + r.igst, 0)),
    cess: round2(b2c.reduce((s, r) => s + r.cess, 0)),
    totalTax: round2(b2c.reduce((s, r) => s + r.totalTax, 0)),
  };

  const hsnTotals: Gstr1Totals & { totalQty: number } = {
    totalQty: round2(hsn.reduce((s, r) => s + r.totalQty, 0)),
    invoiceValue: round2(hsn.reduce((s, r) => s + r.totalValue, 0)),
    taxableValue: round2(hsn.reduce((s, r) => s + r.taxableValue, 0)),
    cgst: round2(hsn.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(hsn.reduce((s, r) => s + r.sgst, 0)),
    igst: round2(hsn.reduce((s, r) => s + r.igst, 0)),
    cess: round2(hsn.reduce((s, r) => s + r.cess, 0)),
    totalTax: round2(hsn.reduce((s, r) => s + r.totalTax, 0)),
  };

  return {
    gstin: (params.gstin || 'UNREGISTERED').trim().toUpperCase(),
    legalName: (params.legalName || 'Business').trim(),
    period: cleanPeriod,
    fp,
    b2b,
    b2bTotals,
    b2c,
    b2cTotals,
    hsn,
    hsnTotals,
  };
}

export function buildGstr1Sheet(
  dataset: Gstr1ExportDataset,
  section: Gstr1ExportSection,
  options?: { dateFormat?: Gstr1DateFormat; includeTotals?: boolean },
): ExportSheetData {
  const dateFormat = options?.dateFormat ?? 'gstn';
  const includeTotals = options?.includeTotals ?? true;

  if (section === 'b2b') {
    return {
      name: 'B2B (Table 4)',
      headers: [
        'GSTIN/UIN of Recipient',
        'Receiver Name',
        'Invoice Number',
        'Invoice Date',
        'Invoice Value',
        'Place Of Supply',
        'Reverse Charge',
        'Invoice Type',
        'Taxable Value',
        'CGST',
        'SGST/UTGST',
        'IGST',
        'Cess',
        'Total Tax',
      ],
      rows: dataset.b2b.map((r) => [
        r.ctin,
        r.receiverName,
        r.invoiceNumber,
        formatGstr1Date(r.invoiceDate, dateFormat),
        r.invoiceValue,
        r.placeOfSupply,
        r.reverseCharge,
        r.invoiceType,
        r.taxableValue,
        r.cgst,
        r.sgst,
        r.igst,
        r.cess,
        r.totalTax,
      ]),
      totalsRow: includeTotals
        ? [
            'TOTAL',
            `${dataset.b2b.length} invoice(s)`,
            '',
            '',
            dataset.b2bTotals.invoiceValue,
            '',
            '',
            '',
            dataset.b2bTotals.taxableValue,
            dataset.b2bTotals.cgst,
            dataset.b2bTotals.sgst,
            dataset.b2bTotals.igst,
            dataset.b2bTotals.cess,
            dataset.b2bTotals.totalTax,
          ]
        : undefined,
    };
  }

  if (section === 'b2c') {
    return {
      name: 'B2C (Table 7)',
      headers: [
        'Type',
        'Supply Type',
        'Place Of Supply',
        'Rate (%)',
        'Invoices',
        'Taxable Value',
        'CGST',
        'SGST/UTGST',
        'IGST',
        'Cess',
        'Total Tax',
        'Total Value',
      ],
      rows: dataset.b2c.map((r) => [
        r.type,
        r.supplyType,
        r.placeOfSupply,
        r.gstRate,
        r.invoiceCount,
        r.taxableValue,
        r.cgst,
        r.sgst,
        r.igst,
        r.cess,
        r.totalTax,
        r.totalValue,
      ]),
      totalsRow: includeTotals
        ? [
            'TOTAL',
            '',
            `${dataset.b2c.length} group(s)`,
            '',
            dataset.b2cTotals.invoiceCount,
            dataset.b2cTotals.taxableValue,
            dataset.b2cTotals.cgst,
            dataset.b2cTotals.sgst,
            dataset.b2cTotals.igst,
            dataset.b2cTotals.cess,
            dataset.b2cTotals.totalTax,
            dataset.b2cTotals.invoiceValue,
          ]
        : undefined,
    };
  }

  return {
    name: 'HSN Summary (Table 12)',
    headers: [
      'HSN/SAC',
      'Description',
      'UQC',
      'Rate (%)',
      'Total Quantity',
      'Total Value',
      'Taxable Value',
      'CGST',
      'SGST/UTGST',
      'IGST',
      'Cess',
      'Total Tax',
    ],
    rows: dataset.hsn.map((r) => [
      r.hsnSac,
      r.description,
      r.uqc,
      r.gstRate,
      r.totalQty,
      r.totalValue,
      r.taxableValue,
      r.cgst,
      r.sgst,
      r.igst,
      r.cess,
      r.totalTax,
    ]),
    totalsRow: includeTotals
      ? [
          'TOTAL',
          `${dataset.hsn.length} group(s)`,
          '',
          '',
          dataset.hsnTotals.totalQty,
          dataset.hsnTotals.invoiceValue,
          dataset.hsnTotals.taxableValue,
          dataset.hsnTotals.cgst,
          dataset.hsnTotals.sgst,
          dataset.hsnTotals.igst,
          dataset.hsnTotals.cess,
          dataset.hsnTotals.totalTax,
        ]
      : undefined,
  };
}

export function buildGstr1SummarySheet(dataset: Gstr1ExportDataset): ExportSheetData {
  return {
    name: 'GSTR-1 Summary',
    headers: [
      'Section',
      'Records / Groups',
      'Taxable Value',
      'CGST',
      'SGST/UTGST',
      'IGST',
      'Cess',
      'Total Tax',
      'Total Value',
    ],
    rows: [
      [
        'Table 4 — B2B Invoices',
        dataset.b2b.length,
        dataset.b2bTotals.taxableValue,
        dataset.b2bTotals.cgst,
        dataset.b2bTotals.sgst,
        dataset.b2bTotals.igst,
        dataset.b2bTotals.cess,
        dataset.b2bTotals.totalTax,
        dataset.b2bTotals.invoiceValue,
      ],
      [
        'Table 7 — B2C (Small) Summary',
        dataset.b2c.length,
        dataset.b2cTotals.taxableValue,
        dataset.b2cTotals.cgst,
        dataset.b2cTotals.sgst,
        dataset.b2cTotals.igst,
        dataset.b2cTotals.cess,
        dataset.b2cTotals.totalTax,
        dataset.b2cTotals.invoiceValue,
      ],
      [
        'Table 12 — HSN-wise Summary',
        dataset.hsn.length,
        dataset.hsnTotals.taxableValue,
        dataset.hsnTotals.cgst,
        dataset.hsnTotals.sgst,
        dataset.hsnTotals.igst,
        dataset.hsnTotals.cess,
        dataset.hsnTotals.totalTax,
        dataset.hsnTotals.invoiceValue,
      ],
      ['', '', '', '', '', '', '', '', ''],
      ['Supplier GSTIN', dataset.gstin, 'Legal Name', dataset.legalName, 'Return Period', dataset.fp, '', '', ''],
    ],
  };
}

export function buildGstr1ExportFilename(params: {
  gstin?: string | null;
  fp: string;
  scope: 'all' | Gstr1ExportSection;
  ext: 'xls' | 'csv' | 'json';
}): string {
  const safeGstin = (params.gstin || 'UNREGISTERED').replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'UNREGISTERED';
  const safeFp = (params.fp || 'ALL').replace(/[^A-Z0-9]/gi, '').toUpperCase() || 'ALL';
  const label =
    params.scope === 'all'
      ? 'B2B_B2C_HSN'
      : params.scope === 'b2b'
        ? 'B2B'
        : params.scope === 'b2c'
          ? 'B2C'
          : 'HSN';
  return `GSTR1_${label}_${safeGstin}_${safeFp}.${params.ext}`;
}
