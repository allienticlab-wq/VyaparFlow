import { getStateByCode, resolveTaxMode, round2, validateGSTIN, type SupplyType } from './gst.ts';

export interface TaxHeads {
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr3bInvoiceInput {
  id: number;
  invoiceNumber: string;
  partyId: number;
  issueDate: string;
  status: string;
  placeOfSupplyCode: string;
  supplyType: string;
  isRcm: boolean;
  isComposition: boolean;
  taxableSubtotal: number;
  cgstTotal: number;
  sgstTotal: number;
  utgstTotal: number;
  igstTotal: number;
  cessTotal: number;
  totalTax: number;
  grandTotal: number;
}

export interface Gstr3bNoteInput {
  id: number;
  noteNumber: string;
  partyId: number;
  kind: string; // credit_note | debit_note
  issueDate: string;
  placeOfSupplyCode: string;
  subtotal: number;
  totalTax: number;
  grandTotal: number;
}

export interface Gstr3bPurchaseInput {
  id: number;
  docNumber: string;
  vendorId: number;
  kind: string;
  status: string;
  issueDate: string;
  placeOfSupplyCode: string;
  itcEligible: boolean;
  subtotal: number;
  totalTax: number;
  grandTotal: number;
}

export interface Gstr3bExpenseInput {
  id: number;
  category: string;
  expenseDate: string;
  amount: number;
  gstAmount: number;
}

export interface Gstr3bPartyInput {
  id: number;
  gstin?: string | null;
  stateCode?: string | null;
}

export interface Gstr3bOrgInput {
  gstin?: string | null;
  legalName?: string | null;
  name: string;
  stateCode?: string | null;
}

export interface Gstr3bTable31 {
  osup_det: TaxHeads; // 3.1(a) Outward taxable (net of CN/DN)
  osup_zero: TaxHeads; // 3.1(b) Outward zero-rated (Exports & SEZ)
  osup_nil_exmp: TaxHeads; // 3.1(c) Nil-rated, exempt & composition
  isup_rev: TaxHeads; // 3.1(d) Inward supplies liable to RCM
  osup_nongst: TaxHeads; // 3.1(e) Non-GST outward supplies
  total: TaxHeads;
}

export interface Gstr3bInterStateRow {
  pos: string;
  stateName: string;
  txval: number;
  iamt: number;
}

export interface ItcHeads {
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface Gstr3bTable4 {
  importGoods: ItcHeads; // 4(A)(1)
  importServices: ItcHeads; // 4(A)(2)
  inwardRcm: ItcHeads; // 4(A)(3)
  inwardIsd: ItcHeads; // 4(A)(4)
  allOtherItc: ItcHeads; // 4(A)(5)
  reversedRule42_43: ItcHeads; // 4(B)(1)
  reversedOthers: ItcHeads; // 4(B)(2)
  netItc: ItcHeads; // 4(C) = A - B
  ineligibleSec17_5: ItcHeads; // 4(D)(1)
  ineligibleOthers: ItcHeads; // 4(D)(2)
}

export interface Gstr3bTable5 {
  interStateExempt: number;
  intraStateExempt: number;
  interStateNonGst: number;
  intraStateNonGst: number;
}

export interface Gstr3bTable61Row {
  head: 'IGST' | 'CGST' | 'SGST/UTGST' | 'Cess';
  code: 'igst' | 'cgst' | 'sgst' | 'cess';
  taxPayable: number;
  rcmPayableCash: number;
  paidUsingIgst: number;
  paidUsingCgst: number;
  paidUsingSgst: number;
  paidUsingCess: number;
  totalItcUtilized: number;
  cashPayableForward: number;
  totalCashPayable: number;
  closingItcBalance: number;
}

export interface Gstr3bComplianceCheck {
  id: string;
  label: string;
  status: 'pass' | 'warning';
  detail: string;
}

export interface Gstr3bResult {
  gstin: string;
  legalName: string;
  selectedPeriod: string; // 'all' | 'YYYY-MM'
  fp: string; // 'MMYYYY' or 'ALL'
  periodLabel: string;
  dueDate: string | null;
  availablePeriods: string[];
  summary: {
    // Legacy top-level keys kept for backwards compatibility
    outwardTaxableSupplies: number;
    outwardCgst: number;
    outwardSgst: number;
    outwardIgst: number;
    outwardCess: number;
    creditNoteTaxAdjustment: number;
    debitNoteTaxAdjustment: number;
    eligibleItc: number;
    ineligibleItc: number;
    rcmTaxPayable: number;
    totalOutputTax: number;
    totalItcUtilized: number;
    netGstPayable: number;
    carryForwardItc: number;
    invoiceCount: number;
    creditNoteCount: number;
    debitNoteCount: number;
    eligiblePurchaseCount: number;
    ineligiblePurchaseCount: number;
    expenseItcCount: number;
    draftInvoiceCount: number;
  };
  table31: Gstr3bTable31;
  table32: {
    unreg_details: Gstr3bInterStateRow[];
    totalTxval: number;
    totalIamt: number;
  };
  table4: Gstr3bTable4;
  table5: Gstr3bTable5;
  table61: {
    rows: Gstr3bTable61Row[];
    totalTaxPayable: number;
    totalRcmCash: number;
    totalItcUtilized: number;
    totalCashPayable: number;
    totalClosingItc: number;
  };
  checklist: Gstr3bComplianceCheck[];
  filingJson: Record<string, unknown>;
}

const emptyTaxHeads = (): TaxHeads => ({ txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });
const emptyItcHeads = (): ItcHeads => ({ iamt: 0, camt: 0, samt: 0, csamt: 0 });

const sumItc = (h: ItcHeads): number => round2(h.iamt + h.camt + h.samt + h.csamt);

const addTax = (target: TaxHeads, delta: Partial<TaxHeads>) => {
  target.txval = round2(target.txval + (delta.txval || 0));
  target.iamt = round2(target.iamt + (delta.iamt || 0));
  target.camt = round2(target.camt + (delta.camt || 0));
  target.samt = round2(target.samt + (delta.samt || 0));
  target.csamt = round2(target.csamt + (delta.csamt || 0));
};

const addItc = (target: ItcHeads, delta: Partial<ItcHeads>) => {
  target.iamt = round2(target.iamt + (delta.iamt || 0));
  target.camt = round2(target.camt + (delta.camt || 0));
  target.samt = round2(target.samt + (delta.samt || 0));
  target.csamt = round2(target.csamt + (delta.csamt || 0));
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function formatReturnPeriod(period: string): { fp: string; label: string; dueDate: string | null } {
  if (!period || period === 'all' || !/^\d{4}-\d{2}$/.test(period)) {
    const now = new Date();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = String(now.getUTCFullYear());
    return {
      fp: `${mm}${yyyy}`,
      label: 'All Return Periods (Cumulative)',
      dueDate: null,
    };
  }
  const [yStr, mStr] = period.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const monthName = MONTH_NAMES[Math.max(0, Math.min(11, month - 1))] || mStr;
  const dueYear = month === 12 ? year + 1 : year;
  const dueMonth = month === 12 ? 1 : month + 1;
  const dueDate = `${dueYear}-${String(dueMonth).padStart(2, '0')}-20`;
  return {
    fp: `${mStr}${yStr}`,
    label: `${monthName} ${yStr}`,
    dueDate,
  };
}

function splitTaxBySupply(
  totalTax: number,
  supplierStateCode: string,
  posCode: string,
): { iamt: number; camt: number; samt: number } {
  const safeTax = round2(Math.max(0, totalTax));
  if (safeTax === 0) return { iamt: 0, camt: 0, samt: 0 };
  const mode = resolveTaxMode({ supplierStateCode, placeOfSupplyCode: posCode });
  if (mode.isInterState) {
    return { iamt: safeTax, camt: 0, samt: 0 };
  }
  const camt = round2(safeTax / 2);
  const samt = round2(safeTax - camt);
  return { iamt: 0, camt, samt };
}

function matchesPeriod(dateStr: string | undefined | null, period: string): boolean {
  if (period === 'all') return true;
  if (!dateStr) return false;
  return dateStr.slice(0, 7) === period;
}

export function computeGstr3b(params: {
  org: Gstr3bOrgInput;
  invoices: Gstr3bInvoiceInput[];
  notes: Gstr3bNoteInput[];
  purchases: Gstr3bPurchaseInput[];
  expenses: Gstr3bExpenseInput[];
  parties: Gstr3bPartyInput[];
  period?: string;
}): Gstr3bResult {
  const selectedPeriod =
    params.period && /^\d{4}-\d{2}$/.test(params.period) ? params.period : 'all';

  const periodSet = new Set<string>();
  for (const inv of params.invoices) {
    if (inv.issueDate && inv.issueDate.length >= 7) periodSet.add(inv.issueDate.slice(0, 7));
  }
  for (const n of params.notes) {
    if (n.issueDate && n.issueDate.length >= 7) periodSet.add(n.issueDate.slice(0, 7));
  }
  for (const p of params.purchases) {
    if (p.issueDate && p.issueDate.length >= 7) periodSet.add(p.issueDate.slice(0, 7));
  }
  for (const e of params.expenses) {
    if (e.expenseDate && e.expenseDate.length >= 7) periodSet.add(e.expenseDate.slice(0, 7));
  }
  const availablePeriods = Array.from(periodSet).sort((a, b) => b.localeCompare(a));

  const orgStateCode = (params.org.stateCode || '29').trim().padStart(2, '0');
  const orgGstin = (params.org.gstin || '').trim().toUpperCase();
  const orgLegalName = params.org.legalName || params.org.name;
  const partyMap = new Map(params.parties.map((p) => [p.id, p]));

  const draftInvoiceCount = params.invoices.filter(
    (i) => i.status === 'draft' && matchesPeriod(i.issueDate, selectedPeriod),
  ).length;

  const activeInvoices = params.invoices.filter(
    (i) => i.status !== 'draft' && i.status !== 'void' && matchesPeriod(i.issueDate, selectedPeriod),
  );
  const periodNotes = params.notes.filter((n) => matchesPeriod(n.issueDate, selectedPeriod));
  const periodPurchaseBills = params.purchases.filter(
    (p) => p.kind === 'purchase_bill' && p.status !== 'cancelled' && matchesPeriod(p.issueDate, selectedPeriod),
  );
  const periodExpenses = params.expenses.filter((e) => matchesPeriod(e.expenseDate, selectedPeriod));

  // ---------- TABLE 3.1 ----------
  const table31: Gstr3bTable31 = {
    osup_det: emptyTaxHeads(),
    osup_zero: emptyTaxHeads(),
    osup_nil_exmp: emptyTaxHeads(),
    isup_rev: emptyTaxHeads(),
    osup_nongst: emptyTaxHeads(),
    total: emptyTaxHeads(),
  };

  const interStateMap = new Map<string, { pos: string; stateName: string; txval: number; iamt: number }>();

  for (const inv of activeInvoices) {
    const supply = (inv.supplyType || 'regular') as SupplyType;
    const pos = (inv.placeOfSupplyCode || orgStateCode).trim().padStart(2, '0');
    const sgstPlusUtgst = round2((inv.sgstTotal || 0) + (inv.utgstTotal || 0));
    const heads: TaxHeads = {
      txval: round2(inv.taxableSubtotal || 0),
      iamt: round2(inv.igstTotal || 0),
      camt: round2(inv.cgstTotal || 0),
      samt: sgstPlusUtgst,
      csamt: round2(inv.cessTotal || 0),
    };

    if (inv.isRcm) {
      addTax(table31.isup_rev, heads);
    } else if (
      supply === 'export_with_lut' ||
      supply === 'export_without_lut' ||
      supply === 'sez_with_lut' ||
      supply === 'sez_without_lut'
    ) {
      addTax(table31.osup_zero, heads);
    } else if (inv.isComposition || supply === 'composition' || supply === 'nil_rated' || supply === 'exempt') {
      addTax(table31.osup_nil_exmp, { txval: heads.txval });
    } else if (supply === 'non_gst') {
      addTax(table31.osup_nongst, { txval: heads.txval });
    } else {
      addTax(table31.osup_det, heads);
      // Table 3.2: Inter-state outward taxable supplies to unregistered persons
      const party = partyMap.get(inv.partyId);
      const isUnregistered = !party?.gstin || !party.gstin.trim();
      if (isUnregistered && pos !== orgStateCode && heads.txval > 0) {
        const stateInfo = getStateByCode(pos);
        const existing = interStateMap.get(pos) ?? {
          pos,
          stateName: stateInfo?.name || `State ${pos}`,
          txval: 0,
          iamt: 0,
        };
        existing.txval = round2(existing.txval + heads.txval);
        existing.iamt = round2(existing.iamt + heads.iamt);
        interStateMap.set(pos, existing);
      }
    }
  }

  // Credit Notes reduce 3.1(a) liability; Debit Notes increase 3.1(a) liability
  let creditNoteTaxAdjustment = 0;
  let debitNoteTaxAdjustment = 0;
  let creditNoteCount = 0;
  let debitNoteCount = 0;

  for (const note of periodNotes) {
    const pos = (note.placeOfSupplyCode || orgStateCode).trim().padStart(2, '0');
    const split = splitTaxBySupply(note.totalTax, orgStateCode, pos);
    const sign = note.kind === 'credit_note' ? -1 : 1;
    if (note.kind === 'credit_note') {
      creditNoteCount++;
      creditNoteTaxAdjustment = round2(creditNoteTaxAdjustment + (note.totalTax || 0));
    } else {
      debitNoteCount++;
      debitNoteTaxAdjustment = round2(debitNoteTaxAdjustment + (note.totalTax || 0));
    }
    addTax(table31.osup_det, {
      txval: round2(sign * (note.subtotal || 0)),
      iamt: round2(sign * split.iamt),
      camt: round2(sign * split.camt),
      samt: round2(sign * split.samt),
    });
  }

  // Clamp negative net liability to 0 for statutory table totals only if credit notes exceed sales
  table31.osup_det.txval = Math.max(0, table31.osup_det.txval);
  table31.osup_det.iamt = Math.max(0, table31.osup_det.iamt);
  table31.osup_det.camt = Math.max(0, table31.osup_det.camt);
  table31.osup_det.samt = Math.max(0, table31.osup_det.samt);
  table31.osup_det.csamt = Math.max(0, table31.osup_det.csamt);

  for (const bucket of [table31.osup_det, table31.osup_zero, table31.osup_nil_exmp, table31.isup_rev, table31.osup_nongst]) {
    addTax(table31.total, bucket);
  }

  const interStateRows = Array.from(interStateMap.values()).sort((a, b) => a.pos.localeCompare(b.pos));
  const table32 = {
    unreg_details: interStateRows,
    totalTxval: round2(interStateRows.reduce((s, r) => s + r.txval, 0)),
    totalIamt: round2(interStateRows.reduce((s, r) => s + r.iamt, 0)),
  };

  // ---------- TABLE 4 (ITC) & TABLE 5 (Exempt Inward) ----------
  const table4: Gstr3bTable4 = {
    importGoods: emptyItcHeads(),
    importServices: emptyItcHeads(),
    inwardRcm: emptyItcHeads(),
    inwardIsd: emptyItcHeads(),
    allOtherItc: emptyItcHeads(),
    reversedRule42_43: emptyItcHeads(),
    reversedOthers: emptyItcHeads(),
    netItc: emptyItcHeads(),
    ineligibleSec17_5: emptyItcHeads(),
    ineligibleOthers: emptyItcHeads(),
  };

  const table5: Gstr3bTable5 = {
    interStateExempt: 0,
    intraStateExempt: 0,
    interStateNonGst: 0,
    intraStateNonGst: 0,
  };

  let eligiblePurchaseCount = 0;
  let ineligiblePurchaseCount = 0;
  let expenseItcCount = 0;

  for (const bill of periodPurchaseBills) {
    const vendor = partyMap.get(bill.vendorId);
    const vendorState = (vendor?.stateCode || bill.placeOfSupplyCode || orgStateCode).trim().padStart(2, '0');
    const isInterState = vendorState !== orgStateCode;

    if ((bill.totalTax || 0) <= 0) {
      if (isInterState) {
        table5.interStateExempt = round2(table5.interStateExempt + (bill.subtotal || 0));
      } else {
        table5.intraStateExempt = round2(table5.intraStateExempt + (bill.subtotal || 0));
      }
      continue;
    }

    const split = splitTaxBySupply(bill.totalTax, vendorState, orgStateCode);
    const hasValidVendorGstin = Boolean(vendor?.gstin && vendor.gstin.trim().length === 15);
    if (bill.itcEligible && hasValidVendorGstin) {
      eligiblePurchaseCount++;
      addItc(table4.allOtherItc, split);
    } else {
      ineligiblePurchaseCount++;
      addItc(table4.ineligibleOthers, split);
    }
  }

  for (const exp of periodExpenses) {
    if ((exp.gstAmount || 0) > 0) {
      expenseItcCount++;
      // Operating expenses default to intra-state GST split (50% CGST / 50% SGST)
      const camt = round2(exp.gstAmount / 2);
      const samt = round2(exp.gstAmount - camt);
      addItc(table4.allOtherItc, { camt, samt });
    }
  }

  // Mirror RCM liability into 4(A)(3) ITC disclosure if business is eligible to claim RCM credit
  addItc(table4.inwardRcm, {
    iamt: table31.isup_rev.iamt,
    camt: table31.isup_rev.camt,
    samt: table31.isup_rev.samt,
    csamt: table31.isup_rev.csamt,
  });

  // Table 4(C) = (4A) - (4B)
  const totalAvail = emptyItcHeads();
  for (const b of [table4.importGoods, table4.importServices, table4.inwardRcm, table4.inwardIsd, table4.allOtherItc]) {
    addItc(totalAvail, b);
  }
  const totalRev = emptyItcHeads();
  addItc(totalRev, table4.reversedRule42_43);
  addItc(totalRev, table4.reversedOthers);
  table4.netItc = {
    iamt: Math.max(0, round2(totalAvail.iamt - totalRev.iamt)),
    camt: Math.max(0, round2(totalAvail.camt - totalRev.camt)),
    samt: Math.max(0, round2(totalAvail.samt - totalRev.samt)),
    csamt: Math.max(0, round2(totalAvail.csamt - totalRev.csamt)),
  };

  // ---------- TABLE 6.1 (STATUTORY ITC SET-OFF — RULE 88A / SEC 49A & 49B) ----------
  // Forward charge liability excludes RCM (RCM must always be paid in cash)
  let liabIgst = round2(table31.osup_det.iamt + table31.osup_zero.iamt);
  let liabCgst = round2(table31.osup_det.camt + table31.osup_zero.camt);
  let liabSgst = round2(table31.osup_det.samt + table31.osup_zero.samt);
  let liabCess = round2(table31.osup_det.csamt + table31.osup_zero.csamt);

  const origLiab = { igst: liabIgst, cgst: liabCgst, sgst: liabSgst, cess: liabCess };

  let remIgstItc = table4.netItc.iamt;
  let remCgstItc = table4.netItc.camt;
  let remSgstItc = table4.netItc.samt;
  let remCessItc = table4.netItc.csamt;

  // Step 1: Exhaust IGST credit first (IGST -> CGST -> SGST)
  const igstFromIgst = round2(Math.min(liabIgst, remIgstItc));
  liabIgst = round2(liabIgst - igstFromIgst);
  remIgstItc = round2(remIgstItc - igstFromIgst);

  const cgstFromIgst = round2(Math.min(liabCgst, remIgstItc));
  liabCgst = round2(liabCgst - cgstFromIgst);
  remIgstItc = round2(remIgstItc - cgstFromIgst);

  const sgstFromIgst = round2(Math.min(liabSgst, remIgstItc));
  liabSgst = round2(liabSgst - sgstFromIgst);
  remIgstItc = round2(remIgstItc - sgstFromIgst);

  // Step 2: CGST credit (CGST -> IGST; never SGST)
  const cgstFromCgst = round2(Math.min(liabCgst, remCgstItc));
  liabCgst = round2(liabCgst - cgstFromCgst);
  remCgstItc = round2(remCgstItc - cgstFromCgst);

  const igstFromCgst = round2(Math.min(liabIgst, remCgstItc));
  liabIgst = round2(liabIgst - igstFromCgst);
  remCgstItc = round2(remCgstItc - igstFromCgst);

  // Step 3: SGST/UTGST credit (SGST -> IGST; never CGST)
  const sgstFromSgst = round2(Math.min(liabSgst, remSgstItc));
  liabSgst = round2(liabSgst - sgstFromSgst);
  remSgstItc = round2(remSgstItc - sgstFromSgst);

  const igstFromSgst = round2(Math.min(liabIgst, remSgstItc));
  liabIgst = round2(liabIgst - igstFromSgst);
  remSgstItc = round2(remSgstItc - igstFromSgst);

  // Step 4: Cess credit (Cess -> Cess only)
  const cessFromCess = round2(Math.min(liabCess, remCessItc));
  liabCess = round2(liabCess - cessFromCess);
  remCessItc = round2(remCessItc - cessFromCess);

  const rows: Gstr3bTable61Row[] = [
    {
      head: 'IGST',
      code: 'igst',
      taxPayable: origLiab.igst,
      rcmPayableCash: table31.isup_rev.iamt,
      paidUsingIgst: igstFromIgst,
      paidUsingCgst: igstFromCgst,
      paidUsingSgst: igstFromSgst,
      paidUsingCess: 0,
      totalItcUtilized: round2(igstFromIgst + igstFromCgst + igstFromSgst),
      cashPayableForward: liabIgst,
      totalCashPayable: round2(liabIgst + table31.isup_rev.iamt),
      closingItcBalance: remIgstItc,
    },
    {
      head: 'CGST',
      code: 'cgst',
      taxPayable: origLiab.cgst,
      rcmPayableCash: table31.isup_rev.camt,
      paidUsingIgst: cgstFromIgst,
      paidUsingCgst: cgstFromCgst,
      paidUsingSgst: 0,
      paidUsingCess: 0,
      totalItcUtilized: round2(cgstFromIgst + cgstFromCgst),
      cashPayableForward: liabCgst,
      totalCashPayable: round2(liabCgst + table31.isup_rev.camt),
      closingItcBalance: remCgstItc,
    },
    {
      head: 'SGST/UTGST',
      code: 'sgst',
      taxPayable: origLiab.sgst,
      rcmPayableCash: table31.isup_rev.samt,
      paidUsingIgst: sgstFromIgst,
      paidUsingCgst: 0,
      paidUsingSgst: sgstFromSgst,
      paidUsingCess: 0,
      totalItcUtilized: round2(sgstFromIgst + sgstFromSgst),
      cashPayableForward: liabSgst,
      totalCashPayable: round2(liabSgst + table31.isup_rev.samt),
      closingItcBalance: remSgstItc,
    },
    {
      head: 'Cess',
      code: 'cess',
      taxPayable: origLiab.cess,
      rcmPayableCash: table31.isup_rev.csamt,
      paidUsingIgst: 0,
      paidUsingCgst: 0,
      paidUsingSgst: 0,
      paidUsingCess: cessFromCess,
      totalItcUtilized: cessFromCess,
      cashPayableForward: liabCess,
      totalCashPayable: round2(liabCess + table31.isup_rev.csamt),
      closingItcBalance: remCessItc,
    },
  ];

  const totalTaxPayable = round2(rows.reduce((s, r) => s + r.taxPayable, 0));
  const totalRcmCash = round2(rows.reduce((s, r) => s + r.rcmPayableCash, 0));
  const totalItcUtilized = round2(rows.reduce((s, r) => s + r.totalItcUtilized, 0));
  const totalCashPayable = round2(rows.reduce((s, r) => s + r.totalCashPayable, 0));
  const totalClosingItc = round2(rows.reduce((s, r) => s + r.closingItcBalance, 0));

  const periodMeta = formatReturnPeriod(selectedPeriod);
  const gstinCheck = validateGSTIN(orgGstin);

  // ---------- COMPLIANCE READINESS CHECKLIST ----------
  const checklist: Gstr3bComplianceCheck[] = [
    {
      id: 'gstin',
      label: 'Business GSTIN Checksum',
      status: gstinCheck.valid ? 'pass' : 'warning',
      detail: gstinCheck.valid
        ? `Valid GSTIN (${orgGstin}) — ${gstinCheck.stateName}`
        : gstinCheck.error || 'Add a valid 15-digit GSTIN in Settings before filing.',
    },
    {
      id: 'drafts',
      label: 'Draft Invoices Excluded',
      status: draftInvoiceCount === 0 ? 'pass' : 'warning',
      detail:
        draftInvoiceCount === 0
          ? 'All invoices in this period are finalised or voided.'
          : `${draftInvoiceCount} draft invoice(s) are excluded from Table 3.1 until finalised.`,
    },
    {
      id: 'ineligible_itc',
      label: 'GSTR-2B / Vendor GSTIN Filter',
      status: ineligiblePurchaseCount === 0 ? 'pass' : 'warning',
      detail:
        ineligiblePurchaseCount === 0
          ? `All ${eligiblePurchaseCount} taxable purchase bill(s) have valid 15-digit vendor GSTINs.`
          : `${ineligiblePurchaseCount} purchase bill(s) excluded from claimable ITC (unregistered or ineligible) and reported in 4(D).`,
    },
    {
      id: 'rcm',
      label: 'Reverse Charge (RCM) Cash Liability',
      status: totalRcmCash === 0 ? 'pass' : 'warning',
      detail:
        totalRcmCash === 0
          ? 'No RCM cash-only tax obligations in this period.'
          : `RCM tax of ₹${totalRcmCash.toFixed(2)} is separated for mandatory cash ledger payment.`,
    },
    {
      id: 'rule88a',
      label: 'Rule 88A ITC Set-Off Order',
      status: 'pass',
      detail: 'IGST credit exhausted before CGST/SGST; cross-utilization between CGST and SGST blocked.',
    },
  ];

  // ---------- OFFICIAL GSTN GSTR-3B JSON SCHEMA ----------
  const filingJson = {
    gstin: orgGstin,
    ret_period: periodMeta.fp,
    sup_details: {
      osup_det: table31.osup_det,
      osup_zero: table31.osup_zero,
      osup_nil_exmp: { txval: table31.osup_nil_exmp.txval },
      isup_rev: table31.isup_rev,
      osup_nongst: { txval: table31.osup_nongst.txval },
    },
    inter_sup: {
      unreg_details: interStateRows.map((r) => ({
        pos: r.pos,
        txval: r.txval,
        iamt: r.iamt,
      })),
    },
    itc_elg: {
      itc_avl: [
        { ty: 'IMPG', ...table4.importGoods },
        { ty: 'IMPS', ...table4.importServices },
        { ty: 'ISRC', ...table4.inwardRcm },
        { ty: 'ISD', ...table4.inwardIsd },
        { ty: 'OTH', ...table4.allOtherItc },
      ],
      itc_rev: [
        { ty: 'RUL', ...table4.reversedRule42_43 },
        { ty: 'OTH', ...table4.reversedOthers },
      ],
      itc_net: table4.netItc,
      itc_inelg: [
        { ty: 'RUL', ...table4.ineligibleSec17_5 },
        { ty: 'OTH', ...table4.ineligibleOthers },
      ],
    },
    inward_sup: {
      isup_details: [
        { ty: 'GST', inter: table5.interStateExempt, intra: table5.intraStateExempt },
        { ty: 'NONGST', inter: table5.interStateNonGst, intra: table5.intraStateNonGst },
      ],
    },
    tax_pmt: {
      tx_py: rows.map((r) => ({
        trans_typ: 30002,
        tran_desc: r.head,
        liab_id: r.code,
        igst: r.code === 'igst' ? { tx: r.taxPayable + r.rcmPayableCash } : undefined,
        cgst: r.code === 'cgst' ? { tx: r.taxPayable + r.rcmPayableCash } : undefined,
        sgst: r.code === 'sgst' ? { tx: r.taxPayable + r.rcmPayableCash } : undefined,
        cess: r.code === 'cess' ? { tx: r.taxPayable + r.rcmPayableCash } : undefined,
      })),
      tx_pdcash: rows.map((r) => ({
        head: r.head,
        forward_cash: r.cashPayableForward,
        rcm_cash: r.rcmPayableCash,
        total_cash: r.totalCashPayable,
      })),
      tx_pditc: {
        i_pdi: rows[0].paidUsingIgst,
        i_pdc: rows[0].paidUsingCgst,
        i_pds: rows[0].paidUsingSgst,
        c_pdi: rows[1].paidUsingIgst,
        c_pdc: rows[1].paidUsingCgst,
        s_pdi: rows[2].paidUsingIgst,
        s_pds: rows[2].paidUsingSgst,
        cs_pdcs: rows[3].paidUsingCess,
      },
    },
  };

  return {
    gstin: orgGstin,
    legalName: orgLegalName,
    selectedPeriod,
    fp: periodMeta.fp,
    periodLabel: periodMeta.label,
    dueDate: periodMeta.dueDate,
    availablePeriods,
    summary: {
      outwardTaxableSupplies: table31.osup_det.txval,
      outwardCgst: round2(table31.osup_det.camt + table31.osup_zero.camt),
      outwardSgst: round2(table31.osup_det.samt + table31.osup_zero.samt),
      outwardIgst: round2(table31.osup_det.iamt + table31.osup_zero.iamt),
      outwardCess: round2(table31.osup_det.csamt + table31.osup_zero.csamt),
      creditNoteTaxAdjustment,
      debitNoteTaxAdjustment,
      eligibleItc: sumItc(table4.netItc),
      ineligibleItc: sumItc(table4.ineligibleOthers) + sumItc(table4.ineligibleSec17_5),
      rcmTaxPayable: totalRcmCash,
      totalOutputTax: round2(totalTaxPayable + totalRcmCash),
      totalItcUtilized,
      netGstPayable: totalCashPayable,
      carryForwardItc: totalClosingItc,
      invoiceCount: activeInvoices.length,
      creditNoteCount,
      debitNoteCount,
      eligiblePurchaseCount,
      ineligiblePurchaseCount,
      expenseItcCount,
      draftInvoiceCount,
    },
    table31,
    table32,
    table4,
    table5,
    table61: {
      rows,
      totalTaxPayable,
      totalRcmCash,
      totalItcUtilized,
      totalCashPayable,
      totalClosingItc,
    },
    checklist,
    filingJson,
  };
}
