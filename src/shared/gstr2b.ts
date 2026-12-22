import type { Organization, Party, WorkspaceData } from '../types/app.ts';

export type Gstr2bDocType = 'invoice' | 'credit_note' | 'debit_note';

export interface Gstr2bPortalDoc {
  id: string;
  supplierGstin: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  placeOfSupplyCode: string;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  invoiceValue: number;
  itcAvailable: boolean;
  reverseCharge: boolean;
  docType: Gstr2bDocType;
  reason?: string;
}

export interface CreditLedgerHeads {
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface Gstr2bBookBillView {
  id: number;
  vendorId: number;
  docNumber: string;
  vendorName: string;
  vendorGstin: string;
  issueDate: string;
  placeOfSupplyCode: string;
  itcEligible: boolean;
  status: string;
  subtotal: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalTax: number;
  grandTotal: number;
  notes: string;
}

export type Gstr2bMatchStatus =
  | 'matched'
  | 'tax_mismatch'
  | 'date_mismatch'
  | 'fuzzy_match'
  | 'missing_in_2b'
  | 'missing_in_books'
  | 'ineligible';

export type Gstr2bResolutionAction =
  | 'pending'
  | 'accept_2b'
  | 'keep_books'
  | 'request_vendor'
  | 'hold_itc';

export interface Gstr2bResolutionRecord {
  action: Gstr2bResolutionAction;
  note?: string;
  updatedAt?: string;
}

export interface Gstr2bRowDiffs {
  taxableDiff: number;
  igstDiff: number;
  cgstDiff: number;
  sgstDiff: number;
  cessDiff: number;
  totalTaxDiff: number;
  valueDiff: number;
  dateDiffDays: number | null;
}

export interface Gstr2bReconciledRow {
  key: string;
  status: Gstr2bMatchStatus;
  matchScore: number;
  matchNotes: string[];
  vendorName: string;
  vendorGstin: string;
  bookBill: Gstr2bBookBillView | null;
  portalDoc: Gstr2bPortalDoc | null;
  diffs: Gstr2bRowDiffs;
  itcAtRisk: number;
  unclaimedItc: number;
}

export interface Gstr2bReconciliationResult {
  rows: Gstr2bReconciledRow[];
  counts: {
    total: number;
    matched: number;
    taxMismatch: number;
    dateMismatch: number;
    fuzzyMatch: number;
    missingIn2b: number;
    missingInBooks: number;
    ineligible: number;
    actionRequired: number;
  };
  summary: {
    booksTaxable: number;
    booksTotalTax: number;
    booksEligibleItc: number;
    portalTaxable: number;
    portalTotalTax: number;
    portalAvailableItc: number;
    matchedItc: number;
    mismatchTaxDelta: number;
    itcAtRisk: number;
    unclaimedItc: number;
    booksHeads: CreditLedgerHeads;
    portalHeads: CreditLedgerHeads;
    matchedHeads: CreditLedgerHeads;
    ledgerHeads: CreditLedgerHeads;
    ledgerVariance: CreditLedgerHeads;
    portalMinusBooks: CreditLedgerHeads;
  };
}

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export const zeroHeads = (): CreditLedgerHeads => ({ igst: 0, cgst: 0, sgst: 0, cess: 0 });

export const sumHeads = (h: CreditLedgerHeads): number => r2(h.igst + h.cgst + h.sgst + h.cess);

function addHeads(target: CreditLedgerHeads, add: CreditLedgerHeads): void {
  target.igst = r2(target.igst + add.igst);
  target.cgst = r2(target.cgst + add.cgst);
  target.sgst = r2(target.sgst + add.sgst);
  target.cess = r2(target.cess + add.cess);
}

function subHeads(a: CreditLedgerHeads, b: CreditLedgerHeads): CreditLedgerHeads {
  return {
    igst: r2(a.igst - b.igst),
    cgst: r2(a.cgst - b.cgst),
    sgst: r2(a.sgst - b.sgst),
    cess: r2(a.cess - b.cess),
  };
}

export function normalizeGstin(raw: string | undefined | null): string {
  return String(raw || '').trim().toUpperCase();
}

export function normalizeInvoiceNo(raw: string | undefined | null): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  // Strip leading zeros before trailing digits while keeping alpha prefix
  return cleaned.replace(/([A-Z])0+(\d)/g, '$1$2').replace(/^0+(\d)/, '$1');
}

export function parseGstnDate(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  }
  const ymdSlash = s.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2]}-${ymdSlash[3]}`;
  }
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return '';
}

function daysBetween(isoA: string, isoB: string): number | null {
  if (!isoA || !isoB) return null;
  const a = Date.parse(`${isoA.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${isoB.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

function splitPurchaseTaxHeads(
  totalTax: number,
  orgStateCode: string,
  vendorStateCode: string,
  posCode: string,
): CreditLedgerHeads {
  const tax = r2(totalTax);
  const buyerState = (orgStateCode || posCode || '29').slice(0, 2);
  const supplierState = (vendorStateCode || buyerState).slice(0, 2);
  const isInterState = Boolean(supplierState && buyerState && supplierState !== buyerState);
  if (isInterState) {
    return { igst: tax, cgst: 0, sgst: 0, cess: 0 };
  }
  const half = r2(tax / 2);
  return { igst: 0, cgst: half, sgst: r2(tax - half), cess: 0 };
}

export function extractBillRefFromNotes(notes: string | undefined): string {
  if (!notes) return '';
  const match = notes.match(/GSTR-2B\s*(?:Bill\s*Ref|Ref|Inv)[:\s#]*([A-Za-z0-9/\-_]+)/i);
  return match?.[1] || '';
}

export function reconcileGstr2b(params: {
  org: Pick<Organization, 'stateCode'>;
  purchases: WorkspaceData['purchases'];
  parties: Party[];
  portalDocs: Gstr2bPortalDoc[];
  period?: string; // 'all' or 'YYYY-MM'
  amountTolerance?: number;
  dateToleranceDays?: number;
  electronicCreditLedger?: CreditLedgerHeads;
}): Gstr2bReconciliationResult {
  const {
    org,
    purchases,
    parties,
    portalDocs,
    period = 'all',
    amountTolerance = 2,
    dateToleranceDays = 3,
    electronicCreditLedger = zeroHeads(),
  } = params;

  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const inPeriod = (dateStr?: string | null) =>
    period === 'all' || !dateStr || dateStr.slice(0, 7) === period;

  const bookBills: Gstr2bBookBillView[] = purchases
    .filter((p) => p.kind === 'purchase_bill' && p.status !== 'cancelled' && p.status !== 'void' && inPeriod(p.issueDate))
    .map((p) => {
      const vendor = partyMap.get(p.vendorId);
      const vendorGstin = normalizeGstin(vendor?.gstin);
      const vendorState = vendorGstin.slice(0, 2) || vendor?.stateCode || p.placeOfSupplyCode || org.stateCode || '29';
      const heads = splitPurchaseTaxHeads(p.totalTax, org.stateCode || '29', vendorState, p.placeOfSupplyCode || org.stateCode || '29');
      return {
        id: p.id,
        vendorId: p.vendorId,
        docNumber: p.docNumber,
        vendorName: vendor?.companyName || vendor?.name || 'Unknown Vendor',
        vendorGstin,
        issueDate: (p.issueDate || '').slice(0, 10),
        placeOfSupplyCode: p.placeOfSupplyCode || org.stateCode || '29',
        itcEligible: Boolean(p.itcEligible),
        status: p.status,
        subtotal: r2(p.subtotal),
        igst: heads.igst,
        cgst: heads.cgst,
        sgst: heads.sgst,
        cess: heads.cess,
        totalTax: r2(p.totalTax),
        grandTotal: r2(p.grandTotal),
        notes: p.notes || '',
      };
    });

  const periodPortalDocs = portalDocs.filter((d) => inPeriod(d.invoiceDate));

  const matchedBookIds = new Set<number>();
  const matchedPortalIds = new Set<string>();
  const rows: Gstr2bReconciledRow[] = [];

  const buildDiffs = (book: Gstr2bBookBillView, portal: Gstr2bPortalDoc): Gstr2bRowDiffs => ({
    taxableDiff: r2(portal.taxableValue - book.subtotal),
    igstDiff: r2(portal.igst - book.igst),
    cgstDiff: r2(portal.cgst - book.cgst),
    sgstDiff: r2(portal.sgst - book.sgst),
    cessDiff: r2(portal.cess - book.cess),
    totalTaxDiff: r2(portal.totalTax - book.totalTax),
    valueDiff: r2(portal.invoiceValue - book.grandTotal),
    dateDiffDays: daysBetween(book.issueDate, portal.invoiceDate),
  });

  const classifyPaired = (
    book: Gstr2bBookBillView,
    portal: Gstr2bPortalDoc,
    isFuzzyNo: boolean,
  ): { status: Gstr2bMatchStatus; score: number; notes: string[]; diffs: Gstr2bRowDiffs } => {
    const diffs = buildDiffs(book, portal);
    const notes: string[] = [];

    if (!book.itcEligible || !portal.itcAvailable) {
      if (!book.itcEligible) notes.push('Marked ineligible in Books');
      if (!portal.itcAvailable) notes.push(portal.reason || 'Portal marks ITC as unavailable (Sec 17(5) / POS)');
      return { status: 'ineligible', score: 90, notes, diffs };
    }

    const taxMismatch = Math.abs(diffs.totalTaxDiff) > amountTolerance;
    const taxableMismatch = Math.abs(diffs.taxableDiff) > amountTolerance;
    const valueMismatch = Math.abs(diffs.valueDiff) > amountTolerance;
    const dateMismatch = diffs.dateDiffDays !== null && Math.abs(diffs.dateDiffDays) > dateToleranceDays;

    if (taxMismatch || taxableMismatch || valueMismatch) {
      if (taxableMismatch) notes.push(`Taxable value differs by Rs. ${Math.abs(diffs.taxableDiff).toFixed(2)}`);
      if (taxMismatch) notes.push(`Tax / ITC differs by Rs. ${Math.abs(diffs.totalTaxDiff).toFixed(2)}`);
      if (valueMismatch && !taxableMismatch && !taxMismatch) {
        notes.push(`Invoice total differs by Rs. ${Math.abs(diffs.valueDiff).toFixed(2)}`);
      }
      if (isFuzzyNo) notes.push(`Bill # format differs (${book.docNumber} vs ${portal.invoiceNumber})`);
      if (dateMismatch && diffs.dateDiffDays !== null) {
        notes.push(`Date off by ${Math.abs(diffs.dateDiffDays)} day(s)`);
      }
      return { status: 'tax_mismatch', score: isFuzzyNo ? 68 : 80, notes, diffs };
    }

    if (isFuzzyNo) {
      notes.push(`Matched by GSTIN & amount; invoice # differs (${book.docNumber} vs ${portal.invoiceNumber})`);
      if (dateMismatch && diffs.dateDiffDays !== null) {
        notes.push(`Date off by ${Math.abs(diffs.dateDiffDays)} day(s)`);
      }
      return { status: 'fuzzy_match', score: 86, notes, diffs };
    }

    if (dateMismatch && diffs.dateDiffDays !== null) {
      notes.push(`Exact GSTIN, Bill # & tax; date differs by ${Math.abs(diffs.dateDiffDays)} day(s)`);
      return { status: 'date_mismatch', score: 92, notes, diffs };
    }

    notes.push('Exact match on GSTIN, invoice #, taxable value & tax');
    return { status: 'matched', score: 100, notes, diffs };
  };

  // Pass 1: Exact GSTIN + Normalized Invoice # (also checks GSTR-2B ref in notes)
  for (const book of bookBills) {
    if (!book.vendorGstin) continue;
    const bookNorm = normalizeInvoiceNo(book.docNumber);
    const refNorm = normalizeInvoiceNo(extractBillRefFromNotes(book.notes));

    const match = periodPortalDocs.find((p) => {
      if (matchedPortalIds.has(p.id)) return false;
      if (normalizeGstin(p.supplierGstin) !== book.vendorGstin) return false;
      const pNorm = normalizeInvoiceNo(p.invoiceNumber);
      return pNorm === bookNorm || (Boolean(refNorm) && pNorm === refNorm);
    });

    if (match) {
      matchedBookIds.add(book.id);
      matchedPortalIds.add(match.id);
      const result = classifyPaired(book, match, false);
      rows.push({
        key: `pair-${book.id}-${match.id}`,
        status: result.status,
        matchScore: result.score,
        matchNotes: result.notes,
        vendorName: book.vendorName || match.supplierName,
        vendorGstin: book.vendorGstin,
        bookBill: book,
        portalDoc: match,
        diffs: result.diffs,
        itcAtRisk:
          result.status === 'tax_mismatch' && result.diffs.totalTaxDiff < 0
            ? r2(Math.abs(result.diffs.totalTaxDiff))
            : 0,
        unclaimedItc:
          result.status === 'tax_mismatch' && result.diffs.totalTaxDiff > 0
            ? r2(result.diffs.totalTaxDiff)
            : 0,
      });
    }
  }

  // Pass 2: Fuzzy match (Same GSTIN + amount within tolerance or same vendor + close date)
  for (const book of bookBills) {
    if (matchedBookIds.has(book.id) || !book.vendorGstin) continue;

    const candidates = periodPortalDocs
      .filter((p) => {
        if (matchedPortalIds.has(p.id)) return false;
        if (normalizeGstin(p.supplierGstin) !== book.vendorGstin) return false;
        const dd = daysBetween(book.issueDate, p.invoiceDate);
        return dd === null || Math.abs(dd) <= 60;
      })
      .map((p) => {
        const taxDiff = Math.abs(p.totalTax - book.totalTax);
        const valDiff = Math.abs(p.taxableValue - book.subtotal);
        return { p, taxDiff, valDiff, combined: taxDiff + valDiff };
      })
      .sort((a, b) => a.combined - b.combined);

    const best = candidates[0];
    if (best && (best.taxDiff <= amountTolerance || (book.totalTax > 0 && best.valDiff <= Math.max(amountTolerance, book.subtotal * 0.05)))) {
      matchedBookIds.add(book.id);
      matchedPortalIds.add(best.p.id);
      const result = classifyPaired(book, best.p, true);
      rows.push({
        key: `fuzzy-${book.id}-${best.p.id}`,
        status: result.status,
        matchScore: result.score,
        matchNotes: result.notes,
        vendorName: book.vendorName || best.p.supplierName,
        vendorGstin: book.vendorGstin,
        bookBill: book,
        portalDoc: best.p,
        diffs: result.diffs,
        itcAtRisk:
          result.status === 'tax_mismatch' && result.diffs.totalTaxDiff < 0
            ? r2(Math.abs(result.diffs.totalTaxDiff))
            : 0,
        unclaimedItc:
          result.status === 'tax_mismatch' && result.diffs.totalTaxDiff > 0
            ? r2(result.diffs.totalTaxDiff)
            : 0,
      });
    }
  }

  // Pass 3: Unmatched Books bills
  for (const book of bookBills) {
    if (matchedBookIds.has(book.id)) continue;
    const isIneligible = !book.itcEligible || !book.vendorGstin;
    rows.push({
      key: `book-${book.id}`,
      status: isIneligible ? 'ineligible' : 'missing_in_2b',
      matchScore: 0,
      matchNotes: isIneligible
        ? [
            !book.vendorGstin
              ? 'Unregistered vendor (no GSTIN) — ineligible for ITC'
              : 'Marked ITC ineligible in Books',
          ]
        : ['Recorded in Books but not yet reflected in GSTR-2B (follow up with vendor to file GSTR-1)'],
      vendorName: book.vendorName,
      vendorGstin: book.vendorGstin || 'Unregistered',
      bookBill: book,
      portalDoc: null,
      diffs: {
        taxableDiff: r2(-book.subtotal),
        igstDiff: r2(-book.igst),
        cgstDiff: r2(-book.cgst),
        sgstDiff: r2(-book.sgst),
        cessDiff: r2(-book.cess),
        totalTaxDiff: r2(-book.totalTax),
        valueDiff: r2(-book.grandTotal),
        dateDiffDays: null,
      },
      itcAtRisk: isIneligible ? 0 : book.totalTax,
      unclaimedItc: 0,
    });
  }

  // Pass 4: Unmatched GSTR-2B Portal documents
  for (const portal of periodPortalDocs) {
    if (matchedPortalIds.has(portal.id)) continue;
    const isIneligible = !portal.itcAvailable;
    rows.push({
      key: `portal-${portal.id}`,
      status: isIneligible ? 'ineligible' : 'missing_in_books',
      matchScore: 0,
      matchNotes: isIneligible
        ? [portal.reason || 'ITC marked unavailable in GSTR-2B portal statement']
        : ['Auto-drafted in GSTR-2B but missing from Purchase Register — record bill to claim ITC'],
      vendorName: portal.supplierName || 'Unknown Supplier',
      vendorGstin: normalizeGstin(portal.supplierGstin) || 'Unknown GSTIN',
      bookBill: null,
      portalDoc: portal,
      diffs: {
        taxableDiff: portal.taxableValue,
        igstDiff: portal.igst,
        cgstDiff: portal.cgst,
        sgstDiff: portal.sgst,
        cessDiff: portal.cess,
        totalTaxDiff: portal.totalTax,
        valueDiff: portal.invoiceValue,
        dateDiffDays: null,
      },
      itcAtRisk: 0,
      unclaimedItc: isIneligible ? 0 : portal.totalTax,
    });
  }

  const orderWeight: Record<Gstr2bMatchStatus, number> = {
    tax_mismatch: 1,
    missing_in_2b: 2,
    missing_in_books: 3,
    fuzzy_match: 4,
    date_mismatch: 5,
    ineligible: 6,
    matched: 7,
  };
  rows.sort((a, b) => orderWeight[a.status] - orderWeight[b.status]);

  // Aggregate summary & head-by-head credit ledger comparison
  const booksHeads = zeroHeads();
  const portalHeads = zeroHeads();
  const matchedHeads = zeroHeads();

  let booksTaxable = 0;
  let booksTotalTax = 0;
  let booksEligibleItc = 0;
  for (const b of bookBills) {
    booksTaxable = r2(booksTaxable + b.subtotal);
    booksTotalTax = r2(booksTotalTax + b.totalTax);
    if (b.itcEligible && b.vendorGstin) {
      booksEligibleItc = r2(booksEligibleItc + b.totalTax);
      addHeads(booksHeads, { igst: b.igst, cgst: b.cgst, sgst: b.sgst, cess: b.cess });
    }
  }

  let portalTaxable = 0;
  let portalTotalTax = 0;
  let portalAvailableItc = 0;
  for (const p of periodPortalDocs) {
    const sign = p.docType === 'credit_note' ? -1 : 1;
    portalTaxable = r2(portalTaxable + sign * p.taxableValue);
    portalTotalTax = r2(portalTotalTax + sign * p.totalTax);
    if (p.itcAvailable) {
      portalAvailableItc = r2(portalAvailableItc + sign * p.totalTax);
      addHeads(portalHeads, {
        igst: sign * p.igst,
        cgst: sign * p.cgst,
        sgst: sign * p.sgst,
        cess: sign * p.cess,
      });
    }
  }

  let matchedItc = 0;
  let mismatchTaxDelta = 0;
  let itcAtRisk = 0;
  let unclaimedItc = 0;

  let matched = 0;
  let taxMismatch = 0;
  let dateMismatch = 0;
  let fuzzyMatch = 0;
  let missingIn2b = 0;
  let missingInBooks = 0;
  let ineligible = 0;

  for (const row of rows) {
    if (row.status === 'matched') {
      matched++;
      if (row.portalDoc) {
        matchedItc = r2(matchedItc + row.portalDoc.totalTax);
        addHeads(matchedHeads, {
          igst: row.portalDoc.igst,
          cgst: row.portalDoc.cgst,
          sgst: row.portalDoc.sgst,
          cess: row.portalDoc.cess,
        });
      }
    } else if (row.status === 'tax_mismatch') {
      taxMismatch++;
      mismatchTaxDelta = r2(mismatchTaxDelta + Math.abs(row.diffs.totalTaxDiff));
    } else if (row.status === 'date_mismatch') {
      dateMismatch++;
      if (row.portalDoc) {
        matchedItc = r2(matchedItc + row.portalDoc.totalTax);
        addHeads(matchedHeads, {
          igst: row.portalDoc.igst,
          cgst: row.portalDoc.cgst,
          sgst: row.portalDoc.sgst,
          cess: row.portalDoc.cess,
        });
      }
    } else if (row.status === 'fuzzy_match') {
      fuzzyMatch++;
      if (row.portalDoc) {
        matchedItc = r2(matchedItc + row.portalDoc.totalTax);
        addHeads(matchedHeads, {
          igst: row.portalDoc.igst,
          cgst: row.portalDoc.cgst,
          sgst: row.portalDoc.sgst,
          cess: row.portalDoc.cess,
        });
      }
    } else if (row.status === 'missing_in_2b') {
      missingIn2b++;
    } else if (row.status === 'missing_in_books') {
      missingInBooks++;
    } else if (row.status === 'ineligible') {
      ineligible++;
    }
    itcAtRisk = r2(itcAtRisk + row.itcAtRisk);
    unclaimedItc = r2(unclaimedItc + row.unclaimedItc);
  }

  return {
    rows,
    counts: {
      total: rows.length,
      matched,
      taxMismatch,
      dateMismatch,
      fuzzyMatch,
      missingIn2b,
      missingInBooks,
      ineligible,
      actionRequired: taxMismatch + missingIn2b + missingInBooks + fuzzyMatch + dateMismatch,
    },
    summary: {
      booksTaxable,
      booksTotalTax,
      booksEligibleItc,
      portalTaxable,
      portalTotalTax,
      portalAvailableItc,
      matchedItc,
      mismatchTaxDelta,
      itcAtRisk,
      unclaimedItc,
      booksHeads,
      portalHeads,
      matchedHeads,
      ledgerHeads: electronicCreditLedger,
      ledgerVariance: subHeads(electronicCreditLedger, booksHeads),
      portalMinusBooks: subHeads(portalHeads, booksHeads),
    },
  };
}

// ---------------- PARSERS FOR OFFICIAL GSTN GSTR-2B JSON & CSV ----------------

export function parseGstr2bJson(rawText: string): Gstr2bPortalDoc[] {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  const docs: Gstr2bPortalDoc[] = [];
  let seq = 1;

  const nextId = (prefix: string) => `${prefix}-${seq++}-${Math.random().toString(36).slice(2, 6)}`;

  // Format 1: Official GSTN GSTR-2B JSON -> data.docdata.b2b / cdnr (or docdata directly)
  const dataObj = (parsed['data'] as Record<string, unknown>) || parsed;
  const docdata = (dataObj['docdata'] as Record<string, unknown>) || dataObj;
  const b2bList = Array.isArray(docdata['b2b']) ? docdata['b2b'] : [];

  for (const supplier of b2bList as Array<Record<string, unknown>>) {
    const ctin = normalizeGstin(String(supplier['ctin'] || ''));
    const trdnm = String(supplier['trdnm'] || supplier['tradeName'] || 'Registered Supplier').trim();
    const invList = Array.isArray(supplier['inv']) ? supplier['inv'] : [];

    for (const inv of invList as Array<Record<string, unknown>>) {
      const items = Array.isArray(inv['items']) ? (inv['items'] as Array<Record<string, unknown>>) : [];
      let txval = Number(inv['txval'] ?? 0);
      let igst = Number(inv['igst'] ?? inv['iamt'] ?? 0);
      let cgst = Number(inv['cgst'] ?? inv['camt'] ?? 0);
      let sgst = Number(inv['sgst'] ?? inv['samt'] ?? 0);
      let cess = Number(inv['cess'] ?? inv['csamt'] ?? 0);

      if (items.length > 0 && txval === 0 && igst === 0 && cgst === 0 && sgst === 0) {
        for (const it of items) {
          txval += Number(it['txval'] ?? 0);
          igst += Number(it['igst'] ?? it['iamt'] ?? 0);
          cgst += Number(it['cgst'] ?? it['camt'] ?? 0);
          sgst += Number(it['sgst'] ?? it['samt'] ?? 0);
          cess += Number(it['cess'] ?? it['csamt'] ?? 0);
        }
      }

      const totalTax = r2(igst + cgst + sgst + cess);
      const val = r2(Number(inv['val'] ?? txval + totalTax));
      const itcavl = String(inv['itcavl'] ?? 'Y').trim().toUpperCase();
      docs.push({
        id: nextId('2b'),
        supplierGstin: ctin,
        supplierName: trdnm,
        invoiceNumber: String(inv['inum'] || inv['invoiceNumber'] || '').trim(),
        invoiceDate: parseGstnDate(String(inv['dt'] || inv['idt'] || inv['invoiceDate'] || '')),
        placeOfSupplyCode: String(inv['pos'] || ctin.slice(0, 2) || '29').padStart(2, '0'),
        taxableValue: r2(txval),
        igst: r2(igst),
        cgst: r2(cgst),
        sgst: r2(sgst),
        cess: r2(cess),
        totalTax,
        invoiceValue: val,
        itcAvailable: itcavl !== 'N' && itcavl !== 'FALSE' && itcavl !== 'NO',
        reverseCharge: String(inv['rev'] || 'N').trim().toUpperCase() === 'Y',
        docType: 'invoice',
        reason: typeof inv['rsn'] === 'string' ? inv['rsn'] : undefined,
      });
    }
  }

  // Format 1b: CDNR credit/debit notes inside docdata
  const cdnrList = Array.isArray(docdata['cdnr']) ? docdata['cdnr'] : [];
  for (const supplier of cdnrList as Array<Record<string, unknown>>) {
    const ctin = normalizeGstin(String(supplier['ctin'] || ''));
    const trdnm = String(supplier['trdnm'] || 'Registered Supplier').trim();
    const ntList = Array.isArray(supplier['nt']) ? supplier['nt'] : [];
    for (const nt of ntList as Array<Record<string, unknown>>) {
      const txval = r2(Number(nt['txval'] ?? 0));
      const igst = r2(Number(nt['igst'] ?? nt['iamt'] ?? 0));
      const cgst = r2(Number(nt['cgst'] ?? nt['camt'] ?? 0));
      const sgst = r2(Number(nt['sgst'] ?? nt['samt'] ?? 0));
      const cess = r2(Number(nt['cess'] ?? nt['csamt'] ?? 0));
      const totalTax = r2(igst + cgst + sgst + cess);
      const typ = String(nt['typ'] || 'C').toUpperCase();
      docs.push({
        id: nextId('2bnt'),
        supplierGstin: ctin,
        supplierName: trdnm,
        invoiceNumber: String(nt['ntnum'] || '').trim(),
        invoiceDate: parseGstnDate(String(nt['dt'] || '')),
        placeOfSupplyCode: String(nt['pos'] || ctin.slice(0, 2) || '29').padStart(2, '0'),
        taxableValue: txval,
        igst,
        cgst,
        sgst,
        cess,
        totalTax,
        invoiceValue: r2(Number(nt['val'] ?? txval + totalTax)),
        itcAvailable: String(nt['itcavl'] ?? 'Y').toUpperCase() !== 'N',
        reverseCharge: String(nt['rev'] || 'N').toUpperCase() === 'Y',
        docType: typ === 'D' ? 'debit_note' : 'credit_note',
      });
    }
  }

  // Format 2: Flat array of GSTR-2B rows
  if (docs.length === 0 && Array.isArray(parsed)) {
    for (const row of parsed as Array<Record<string, unknown>>) {
      const txval = r2(Number(row['taxableValue'] ?? row['txval'] ?? row['taxable'] ?? 0));
      const igst = r2(Number(row['igst'] ?? row['iamt'] ?? 0));
      const cgst = r2(Number(row['cgst'] ?? row['camt'] ?? 0));
      const sgst = r2(Number(row['sgst'] ?? row['samt'] ?? 0));
      const cess = r2(Number(row['cess'] ?? row['csamt'] ?? 0));
      const totalTax = r2(igst + cgst + sgst + cess);
      const gstin = normalizeGstin(String(row['supplierGstin'] ?? row['ctin'] ?? row['gstin'] ?? ''));
      docs.push({
        id: nextId('2bf'),
        supplierGstin: gstin,
        supplierName: String(row['supplierName'] ?? row['trdnm'] ?? row['vendor'] ?? 'Supplier').trim(),
        invoiceNumber: String(row['invoiceNumber'] ?? row['inum'] ?? row['billNo'] ?? '').trim(),
        invoiceDate: parseGstnDate(String(row['invoiceDate'] ?? row['dt'] ?? row['date'] ?? '')),
        placeOfSupplyCode: String(row['placeOfSupplyCode'] ?? row['pos'] ?? gstin.slice(0, 2) ?? '29').padStart(2, '0'),
        taxableValue: txval,
        igst,
        cgst,
        sgst,
        cess,
        totalTax,
        invoiceValue: r2(Number(row['invoiceValue'] ?? row['val'] ?? txval + totalTax)),
        itcAvailable: row['itcAvailable'] !== false && String(row['itcavl'] ?? 'Y').toUpperCase() !== 'N',
        reverseCharge: Boolean(row['reverseCharge']) || String(row['rev'] ?? 'N').toUpperCase() === 'Y',
        docType: 'invoice',
      });
    }
  }

  return docs.filter((d) => d.supplierGstin || d.invoiceNumber);
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseGstr2bCsv(rawText: string): Gstr2bPortalDoc[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const idxOf = (...keys: string[]) => {
    const exact = headers.findIndex((h) => keys.includes(h));
    if (exact >= 0) return exact;
    return headers.findIndex((h) => keys.some((k) => h.includes(k)));
  };

  const iGstin = idxOf('gstin', 'ctin', 'suppliergstin');
  const iName = (() => {
    const exact = headers.findIndex((h) =>
      ['suppliername', 'vendorname', 'tradename', 'trdnm', 'supplier', 'vendor', 'name'].includes(h),
    );
    if (exact >= 0) return exact;
    return headers.findIndex(
      (h) => !h.includes('gstin') && !h.includes('ctin') && (h.includes('supplier') || h.includes('vendor') || h.includes('name')),
    );
  })();
  const iNum = idxOf('invoiceno', 'invoicenumber', 'inum', 'billno', 'docno');
  const iDate = idxOf('invoicedate', 'date', 'dt', 'idt');
  const iPos = idxOf('pos', 'placeofsupply');
  const iTaxable = idxOf('taxable', 'txval');
  const iIgst = idxOf('igst', 'iamt');
  const iCgst = idxOf('cgst', 'camt');
  const iSgst = idxOf('sgst', 'samt', 'utgst');
  const iCess = idxOf('cess', 'csamt');
  const iTotal = idxOf('invoicevalue', 'totalvalue', 'grandtotal', 'val', 'total');
  const iItc = idxOf('itcavailable', 'itcavl', 'eligible');

  const toNum = (s: string | undefined) => {
    const n = Number(String(s || '').replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) ? r2(n) : 0;
  };

  const docs: Gstr2bPortalDoc[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]!);
    const gstin = normalizeGstin(iGstin >= 0 ? cols[iGstin] : '');
    const inum = (iNum >= 0 ? cols[iNum] : '')?.trim() || '';
    if (!gstin && !inum) continue;

    const txval = toNum(iTaxable >= 0 ? cols[iTaxable] : '0');
    const igst = toNum(iIgst >= 0 ? cols[iIgst] : '0');
    const cgst = toNum(iCgst >= 0 ? cols[iCgst] : '0');
    const sgst = toNum(iSgst >= 0 ? cols[iSgst] : '0');
    const cess = toNum(iCess >= 0 ? cols[iCess] : '0');
    const totalTax = r2(igst + cgst + sgst + cess);
    const val = iTotal >= 0 && toNum(cols[iTotal]) > 0 ? toNum(cols[iTotal]) : r2(txval + totalTax);
    const itcRaw = (iItc >= 0 ? cols[iItc] : 'Y')?.trim().toUpperCase() || 'Y';

    docs.push({
      id: `2bcsv-${r}-${Math.random().toString(36).slice(2, 6)}`,
      supplierGstin: gstin,
      supplierName: (iName >= 0 ? cols[iName] : '')?.trim() || 'Supplier',
      invoiceNumber: inum,
      invoiceDate: parseGstnDate(iDate >= 0 ? cols[iDate] : ''),
      placeOfSupplyCode: ((iPos >= 0 ? cols[iPos] : '') || gstin.slice(0, 2) || '29').slice(0, 2).padStart(2, '0'),
      taxableValue: txval,
      igst,
      cgst,
      sgst,
      cess,
      totalTax,
      invoiceValue: val,
      itcAvailable: !['N', 'NO', 'FALSE', 'INELIGIBLE', '0'].includes(itcRaw),
      reverseCharge: false,
      docType: 'invoice',
    });
  }

  return docs;
}

/**
 * Generates an interactive preview GSTR-2B statement from the org's existing
 * purchase bills (with one simulated tax variance and one portal-only bill)
 * so users can test auto-matching and mismatch review without uploading a file.
 */
export function buildSampleGstr2bFromBooks(
  org: Organization,
  purchases: WorkspaceData['purchases'],
  parties: Party[],
): Gstr2bPortalDoc[] {
  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const bills = purchases.filter((p) => p.kind === 'purchase_bill' && p.status !== 'cancelled' && p.status !== 'void');
  const today = new Date().toISOString().slice(0, 10);
  const docs: Gstr2bPortalDoc[] = [];

  bills.forEach((b, idx) => {
    const v = partyMap.get(b.vendorId);
    const gstin = normalizeGstin(v?.gstin) || `${org.stateCode || '29'}AABCV1234F1Z5`;
    const heads = splitPurchaseTaxHeads(
      b.totalTax,
      org.stateCode || '29',
      gstin.slice(0, 2),
      b.placeOfSupplyCode || org.stateCode || '29',
    );
    // Simulate a subtle ₹180 IGST/CGST discrepancy on every 3rd bill so mismatches are visible
    const isVarianceDemo = idx > 0 && idx % 2 === 1;
    const adjustedIgst = isVarianceDemo && heads.igst > 0 ? r2(heads.igst + 180) : heads.igst;
    const adjustedCgst = isVarianceDemo && heads.igst === 0 ? r2(heads.cgst + 90) : heads.cgst;
    const adjustedSgst = isVarianceDemo && heads.igst === 0 ? r2(heads.sgst + 90) : heads.sgst;
    const totalTax = r2(adjustedIgst + adjustedCgst + adjustedSgst + heads.cess);

    docs.push({
      id: `sample-b-${b.id}`,
      supplierGstin: gstin,
      supplierName: v?.companyName || v?.name || 'Registered Vendor',
      invoiceNumber: b.docNumber,
      invoiceDate: b.issueDate || today,
      placeOfSupplyCode: b.placeOfSupplyCode || org.stateCode || '29',
      taxableValue: r2(b.subtotal),
      igst: adjustedIgst,
      cgst: adjustedCgst,
      sgst: adjustedSgst,
      cess: heads.cess,
      totalTax,
      invoiceValue: r2(b.subtotal + totalTax),
      itcAvailable: true,
      reverseCharge: false,
      docType: 'invoice',
    });
  });

  // Add one realistic portal-only unclaimed invoice from the first registered vendor (or placeholder GSTIN)
  const firstVendor = parties.find((p) => (p.kind === 'vendor' || p.kind === 'both') && p.gstin) || parties.find((p) => p.gstin);
  const demoGstin = normalizeGstin(firstVendor?.gstin) || '27AADCM4410K1Z8';
  const demoDate = bills[0]?.issueDate || today;
  const demoHeads = splitPurchaseTaxHeads(3600, org.stateCode || '29', demoGstin.slice(0, 2), org.stateCode || '29');

  docs.push({
    id: `sample-portal-only-1`,
    supplierGstin: demoGstin,
    supplierName: firstVendor?.companyName || firstVendor?.name || 'Mehta Cloud Infrastructure Pvt Ltd',
    invoiceNumber: 'INV-2B-9042',
    invoiceDate: demoDate,
    placeOfSupplyCode: org.stateCode || '29',
    taxableValue: 20000,
    igst: demoHeads.igst,
    cgst: demoHeads.cgst,
    sgst: demoHeads.sgst,
    cess: 0,
    totalTax: 3600,
    invoiceValue: 23600,
    itcAvailable: true,
    reverseCharge: false,
    docType: 'invoice',
  });

  return docs;
}
