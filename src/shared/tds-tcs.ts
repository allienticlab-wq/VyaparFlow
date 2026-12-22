import type { InvoiceRecord, Organization, Party, WorkspaceData } from '../types/app.ts';

export type TdsFormType = '26Q' | '27Q' | '27EQ';
export type IndianQuarter = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export type TdsMatchStatus =
  | 'matched'
  | 'partial_deduction'
  | 'excess_deduction'
  | 'unmatched_payment'
  | 'pending_payment'
  | 'tcs_collected';

export interface TdsChallanRecord {
  id: string;
  fy: string;
  quarter: IndianQuarter;
  form: TdsFormType;
  section: string;
  bsrCode: string;
  challanNo: string;
  depositDate: string; // YYYY-MM-DD
  amount: number;
  notes?: string;
}

export interface TdsReconciliationRow {
  key: string;
  kind: 'tds' | 'tcs';
  form: TdsFormType;
  fy: string;
  quarter: IndianQuarter;
  section: string;
  date: string;
  invoiceId: number | null;
  invoiceNumber: string;
  paymentNumbers: string[];
  partyId: number;
  partyName: string;
  partyPan: string;
  panStatus: 'valid' | 'missing' | 'invalid';
  partyGstin: string;
  isNonResident: boolean;
  currency: string;
  taxableValue: number;
  invoiceTotal: number;
  ratePercent: number;
  expectedAmount: number; // Invoice TDS or TCS
  deductedAmount: number; // Settled payment TDS (for TDS rows) or TCS billed
  variance: number; // deductedAmount - expectedAmount
  status: TdsMatchStatus;
  notes: string[];
}

export interface TdsSectionSummaryRow {
  form: TdsFormType;
  section: string;
  count: number;
  grossAmount: number;
  expectedAmount: number;
  deductedAmount: number;
  variance: number;
  depositedAmount: number;
  pendingDeposit: number;
}

export interface TdsPartySummaryRow {
  form: TdsFormType;
  partyId: number;
  partyName: string;
  pan: string;
  panStatus: 'valid' | 'missing' | 'invalid';
  gstin: string;
  section: string;
  docCount: number;
  grossAmount: number;
  expectedAmount: number;
  deductedAmount: number;
  variance: number;
}

export interface TdsTcsReport {
  fy: string;
  quarter: IndianQuarter | 'ALL';
  rows: TdsReconciliationRow[];
  form26QRows: TdsReconciliationRow[];
  form27QRows: TdsReconciliationRow[];
  tcsRows: TdsReconciliationRow[];
  sectionSummary: TdsSectionSummaryRow[];
  partySummary26Q: TdsPartySummaryRow[];
  partySummary27Q: TdsPartySummaryRow[];
  partySummaryTcs: TdsPartySummaryRow[];
  summary: {
    totalTdsExpected: number;
    totalTdsDeducted: number;
    totalTdsVariance: number;
    totalTcsCollected: number;
    form26QTds: number;
    form27QTds: number;
    totalDeposited: number;
    pendingDeposit: number;
    matchedCount: number;
    actionCount: number;
    panIssueCount: number;
  };
  dueDates: {
    form26Q: string;
    form27Q: string;
    form27EQ: string;
  };
}

const r2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export const TDS_SECTION_OPTIONS: Array<{ code: string; label: string; form: TdsFormType }> = [
  { code: '194C', label: '194C · Contractor Payments (1% / 2%)', form: '26Q' },
  { code: '194J', label: '194J · Professional / Technical (10% / 2%)', form: '26Q' },
  { code: '194I', label: '194I · Rent (10% / 2%)', form: '26Q' },
  { code: '194H', label: '194H · Commission / Brokerage (5%)', form: '26Q' },
  { code: '194Q', label: '194Q · Purchase of Goods (0.1%)', form: '26Q' },
  { code: '194A', label: '194A · Interest (10%)', form: '26Q' },
  { code: '194', label: '194 · Other Resident TDS', form: '26Q' },
  { code: '195', label: '195 · Non-Resident / Foreign Payment', form: '27Q' },
  { code: '206C(1H)', label: '206C(1H) · Sale of Goods TCS (0.1%)', form: '27EQ' },
  { code: '206C', label: '206C · Other TCS Collection', form: '27EQ' },
];

export function getIndianFY(isoDate: string): string {
  const clean = (isoDate || '').slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) {
    const now = new Date();
    const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  }
  const year = Number(parts[0]);
  const month = Number(parts[1]); // 1-12
  const fyStart = month >= 4 ? year : year - 1;
  return `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
}

export function getIndianQuarter(isoDate: string): IndianQuarter {
  const clean = (isoDate || '').slice(0, 10);
  const month = Number(clean.split('-')[1] || 0);
  if (month >= 4 && month <= 6) return 'Q1';
  if (month >= 7 && month <= 9) return 'Q2';
  if (month >= 10 && month <= 12) return 'Q3';
  return 'Q4';
}

export function getQuarterDueDates(fy: string, quarter: IndianQuarter | 'ALL'): {
  form26Q: string;
  form27Q: string;
  form27EQ: string;
} {
  const startYear = Number((fy || '2026-27').split('-')[0]) || new Date().getFullYear();
  const nextYear = startYear + 1;
  switch (quarter) {
    case 'Q1':
      return {
        form26Q: `31 Jul ${startYear}`,
        form27Q: `31 Jul ${startYear}`,
        form27EQ: `15 Jul ${startYear}`,
      };
    case 'Q2':
      return {
        form26Q: `31 Oct ${startYear}`,
        form27Q: `31 Oct ${startYear}`,
        form27EQ: `15 Oct ${startYear}`,
      };
    case 'Q3':
      return {
        form26Q: `31 Jan ${nextYear}`,
        form27Q: `31 Jan ${nextYear}`,
        form27EQ: `15 Jan ${nextYear}`,
      };
    case 'Q4':
      return {
        form26Q: `31 May ${nextYear}`,
        form27Q: `31 May ${nextYear}`,
        form27EQ: `15 May ${nextYear}`,
      };
    default:
      return {
        form26Q: '31 Jul / 31 Oct / 31 Jan / 31 May',
        form27Q: '31 Jul / 31 Oct / 31 Jan / 31 May',
        form27EQ: '15 Jul / 15 Oct / 15 Jan / 15 May',
      };
  }
}

export function resolvePartyPan(party: Party | undefined): {
  pan: string;
  status: 'valid' | 'missing' | 'invalid';
} {
  const direct = (party?.pan || '').trim().toUpperCase();
  if (direct) {
    return { pan: direct, status: PAN_REGEX.test(direct) ? 'valid' : 'invalid' };
  }
  const gstin = (party?.gstin || '').trim().toUpperCase();
  if (gstin.length === 15) {
    const derived = gstin.slice(2, 12);
    if (PAN_REGEX.test(derived)) {
      return { pan: derived, status: 'valid' };
    }
  }
  return { pan: '', status: 'missing' };
}

export function isNonResidentSupply(party: Party | undefined, invoice?: InvoiceRecord | null): boolean {
  if (party?.gstTreatment === 'export') return true;
  if (invoice?.supplyType?.toLowerCase().startsWith('export')) return true;
  if (invoice?.currency && invoice.currency.toUpperCase() !== 'INR') return true;
  return false;
}

export function inferTdsSection(rate: number, isNonResident: boolean): string {
  if (isNonResident) return '195';
  const rounded = Math.round(rate * 10) / 10;
  if (rounded === 0.1) return '194Q';
  if (rounded === 1 || rounded === 2) return '194C';
  if (rounded === 5) return '194H';
  if (rounded === 10) return '194J';
  return '194';
}

export function inferTcsSection(rate: number): string {
  const rounded = Math.round(rate * 10) / 10;
  if (rounded === 0.1) return '206C(1H)';
  return '206C';
}

export function listAvailableFYs(
  invoices: InvoiceRecord[],
  payments: WorkspaceData['payments'],
  challans: TdsChallanRecord[] = [],
): string[] {
  const set = new Set<string>();
  set.add(getIndianFY(new Date().toISOString().slice(0, 10)));
  for (const inv of invoices) {
    if (inv.status !== 'draft' && inv.status !== 'void' && inv.issueDate) {
      set.add(getIndianFY(inv.issueDate));
    }
  }
  for (const pay of payments) {
    if (pay.status === 'completed' && pay.paymentDate) {
      set.add(getIndianFY(pay.paymentDate));
    }
  }
  for (const ch of challans) {
    if (ch.fy) set.add(ch.fy);
  }
  return Array.from(set).sort().reverse();
}

export function computeTdsTcsReport(params: {
  invoices: InvoiceRecord[];
  payments: WorkspaceData['payments'];
  parties: Party[];
  fy: string;
  quarter: IndianQuarter | 'ALL';
  sectionOverrides?: Record<string, string>;
  challans?: TdsChallanRecord[];
}): TdsTcsReport {
  const {
    invoices,
    payments,
    parties,
    fy,
    quarter,
    sectionOverrides = {},
    challans = [],
  } = params;

  const partyMap = new Map(parties.map((p) => [p.id, p]));
  const invMap = new Map(invoices.map((i) => [i.id, i]));

  const inSelectedPeriod = (dateStr: string) => {
    if (!dateStr) return false;
    if (fy !== 'ALL' && getIndianFY(dateStr) !== fy) return false;
    if (quarter !== 'ALL' && getIndianQuarter(dateStr) !== quarter) return false;
    return true;
  };

  // Group completed payments carrying TDS by invoiceId
  const tdsPaymentsByInv = new Map<number, WorkspaceData['payments']>();
  const standaloneTdsPayments: WorkspaceData['payments'] = [];

  for (const pay of payments) {
    if (pay.status !== 'completed') continue;
    const tds = r2(pay.tdsDeducted || 0);
    if (tds <= 0) continue;
    if (pay.invoiceId && invMap.has(pay.invoiceId)) {
      const list = tdsPaymentsByInv.get(pay.invoiceId) ?? [];
      list.push(pay);
      tdsPaymentsByInv.set(pay.invoiceId, list);
    } else {
      standaloneTdsPayments.push(pay);
    }
  }

  const rows: TdsReconciliationRow[] = [];
  const consumedPaymentIds = new Set<number>();

  // 1. Invoice-driven TDS and TCS rows
  for (const inv of invoices) {
    if (inv.status === 'draft' || inv.status === 'void') continue;
    const party = partyMap.get(inv.partyId);
    const linkedPays = tdsPaymentsByInv.get(inv.id) ?? [];
    const invTds = r2(inv.tdsAmount || 0);
    const invTcs = r2(inv.tcsAmount || 0);
    const paidTds = r2(linkedPays.reduce((s, p) => s + (p.tdsDeducted || 0), 0));

    if (invTds > 0 || paidTds > 0) {
      const refDate = inv.issueDate || linkedPays[0]?.paymentDate || '';
      if (inSelectedPeriod(refDate)) {
        linkedPays.forEach((p) => consumedPaymentIds.add(p.id));
        const nonRes = isNonResidentSupply(party, inv);
        const form: TdsFormType = nonRes ? '27Q' : '26Q';
        const panInfo = resolvePartyPan(party);
        const key = `tds-inv-${inv.id}`;
        const defaultRate =
          inv.tdsRate > 0
            ? inv.tdsRate
            : inv.taxableSubtotal > 0
              ? r2((paidTds / inv.taxableSubtotal) * 100)
              : 0;
        const section = sectionOverrides[key] || inferTdsSection(defaultRate, nonRes);
        const variance = r2(paidTds - invTds);
        const notes: string[] = [];

        let status: TdsMatchStatus;
        if (invTds === 0 && paidTds > 0) {
          status = 'unmatched_payment';
          notes.push(`Payment deducted ${paidTds.toFixed(2)} TDS though invoice shows 0 TDS`);
        } else if (paidTds === 0) {
          status = 'pending_payment';
          notes.push('Awaiting payment settlement / TDS deduction entry');
        } else if (Math.abs(variance) <= 1) {
          status = 'matched';
          notes.push('Invoice TDS reconciled with payment deduction');
        } else if (variance < 0) {
          status = 'partial_deduction';
          notes.push(`Short deduction of Rs. ${Math.abs(variance).toFixed(2)}`);
        } else {
          status = 'excess_deduction';
          notes.push(`Excess deduction of Rs. ${variance.toFixed(2)}`);
        }

        if (panInfo.status !== 'valid') {
          notes.push(
            panInfo.status === 'missing'
              ? 'PAN missing — Sec 206AA higher TDS (20%) risk'
              : 'Invalid PAN format — verify before filing',
          );
        }

        rows.push({
          key,
          kind: 'tds',
          form,
          fy: getIndianFY(refDate),
          quarter: getIndianQuarter(refDate),
          section,
          date: refDate,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          paymentNumbers: linkedPays.map((p) => p.paymentNumber),
          partyId: inv.partyId,
          partyName: party?.companyName || party?.name || 'Customer',
          partyPan: panInfo.pan,
          panStatus: panInfo.status,
          partyGstin: party?.gstin || '',
          isNonResident: nonRes,
          currency: inv.currency || 'INR',
          taxableValue: r2(inv.taxableSubtotal + (inv.shippingCharges || 0)),
          invoiceTotal: r2(inv.grandTotal),
          ratePercent: defaultRate,
          expectedAmount: invTds,
          deductedAmount: paidTds,
          variance,
          status,
          notes,
        });
      }
    }

    if (invTcs > 0 && inSelectedPeriod(inv.issueDate)) {
      const partyPan = resolvePartyPan(party);
      const key = `tcs-inv-${inv.id}`;
      const section = sectionOverrides[key] || inferTcsSection(inv.tcsRate || 0);
      const notes: string[] = ['TCS collected on invoice — deposit under Form 27EQ'];
      if (partyPan.status !== 'valid') {
        notes.push('Buyer PAN missing/invalid — Sec 206CC higher TCS risk');
      }
      rows.push({
        key,
        kind: 'tcs',
        form: '27EQ',
        fy: getIndianFY(inv.issueDate),
        quarter: getIndianQuarter(inv.issueDate),
        section,
        date: inv.issueDate,
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        paymentNumbers: linkedPays.map((p) => p.paymentNumber),
        partyId: inv.partyId,
        partyName: party?.companyName || party?.name || 'Customer',
        partyPan: partyPan.pan,
        panStatus: partyPan.status,
        partyGstin: party?.gstin || '',
        isNonResident: isNonResidentSupply(party, inv),
        currency: inv.currency || 'INR',
        taxableValue: r2(inv.taxableSubtotal),
        invoiceTotal: r2(inv.grandTotal),
        ratePercent: r2(inv.tcsRate || 0),
        expectedAmount: invTcs,
        deductedAmount: invTcs,
        variance: 0,
        status: 'tcs_collected',
        notes,
      });
    }
  }

  // 2. Standalone payment TDS entries (unlinked to an invoice)
  for (const pay of standaloneTdsPayments) {
    if (consumedPaymentIds.has(pay.id)) continue;
    if (!inSelectedPeriod(pay.paymentDate)) continue;
    const party = partyMap.get(pay.partyId);
    const nonRes = isNonResidentSupply(party, null);
    const form: TdsFormType = nonRes ? '27Q' : '26Q';
    const panInfo = resolvePartyPan(party);
    const key = `tds-pay-${pay.id}`;
    const gross = r2(pay.amount + (pay.tdsDeducted || 0));
    const rate = gross > 0 ? r2(((pay.tdsDeducted || 0) / gross) * 100) : 0;
    const section = sectionOverrides[key] || inferTdsSection(rate, nonRes);
    const notes: string[] = ['Unlinked payment TDS deduction — map to invoice for audit trail'];
    if (panInfo.status !== 'valid') {
      notes.push('PAN missing/invalid — verify before quarterly filing');
    }

    rows.push({
      key,
      kind: 'tds',
      form,
      fy: getIndianFY(pay.paymentDate),
      quarter: getIndianQuarter(pay.paymentDate),
      section,
      date: pay.paymentDate,
      invoiceId: null,
      invoiceNumber: '—',
      paymentNumbers: [pay.paymentNumber],
      partyId: pay.partyId,
      partyName: party?.companyName || party?.name || 'Party',
      partyPan: panInfo.pan,
      panStatus: panInfo.status,
      partyGstin: party?.gstin || '',
      isNonResident: nonRes,
      currency: 'INR',
      taxableValue: gross,
      invoiceTotal: gross,
      ratePercent: rate,
      expectedAmount: 0,
      deductedAmount: r2(pay.tdsDeducted || 0),
      variance: r2(pay.tdsDeducted || 0),
      status: 'unmatched_payment',
      notes,
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));

  const form26QRows = rows.filter((r) => r.form === '26Q');
  const form27QRows = rows.filter((r) => r.form === '27Q');
  const tcsRows = rows.filter((r) => r.form === '27EQ');

  // Filter challans for selected period
  const periodChallans = challans.filter((c) => {
    if (fy !== 'ALL' && c.fy !== fy) return false;
    if (quarter !== 'ALL' && c.quarter !== quarter) return false;
    return true;
  });

  // Section-wise summary
  const sectionMap = new Map<string, TdsSectionSummaryRow>();
  for (const r of rows) {
    const sKey = `${r.form}:${r.section}`;
    const existing = sectionMap.get(sKey) ?? {
      form: r.form,
      section: r.section,
      count: 0,
      grossAmount: 0,
      expectedAmount: 0,
      deductedAmount: 0,
      variance: 0,
      depositedAmount: 0,
      pendingDeposit: 0,
    };
    existing.count += 1;
    existing.grossAmount = r2(existing.grossAmount + r.taxableValue);
    existing.expectedAmount = r2(existing.expectedAmount + r.expectedAmount);
    existing.deductedAmount = r2(existing.deductedAmount + r.deductedAmount);
    existing.variance = r2(existing.deductedAmount - existing.expectedAmount);
    sectionMap.set(sKey, existing);
  }
  for (const ch of periodChallans) {
    const sKey = `${ch.form}:${ch.section}`;
    const existing = sectionMap.get(sKey) ?? {
      form: ch.form,
      section: ch.section,
      count: 0,
      grossAmount: 0,
      expectedAmount: 0,
      deductedAmount: 0,
      variance: 0,
      depositedAmount: 0,
      pendingDeposit: 0,
    };
    existing.depositedAmount = r2(existing.depositedAmount + ch.amount);
    sectionMap.set(sKey, existing);
  }
  const sectionSummary = Array.from(sectionMap.values()).map((s) => ({
    ...s,
    pendingDeposit: r2(Math.max(0, s.deductedAmount - s.depositedAmount)),
  }));

  const buildPartySummary = (subset: TdsReconciliationRow[]): TdsPartySummaryRow[] => {
    const map = new Map<string, TdsPartySummaryRow>();
    for (const r of subset) {
      const pKey = `${r.partyId}:${r.section}`;
      const existing = map.get(pKey) ?? {
        form: r.form,
        partyId: r.partyId,
        partyName: r.partyName,
        pan: r.partyPan,
        panStatus: r.panStatus,
        gstin: r.partyGstin,
        section: r.section,
        docCount: 0,
        grossAmount: 0,
        expectedAmount: 0,
        deductedAmount: 0,
        variance: 0,
      };
      existing.docCount += 1;
      existing.grossAmount = r2(existing.grossAmount + r.taxableValue);
      existing.expectedAmount = r2(existing.expectedAmount + r.expectedAmount);
      existing.deductedAmount = r2(existing.deductedAmount + r.deductedAmount);
      existing.variance = r2(existing.deductedAmount - existing.expectedAmount);
      map.set(pKey, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.deductedAmount - a.deductedAmount);
  };

  const totalTdsExpected = r2(
    rows.filter((r) => r.kind === 'tds').reduce((s, r) => s + r.expectedAmount, 0),
  );
  const totalTdsDeducted = r2(
    rows.filter((r) => r.kind === 'tds').reduce((s, r) => s + r.deductedAmount, 0),
  );
  const totalTcsCollected = r2(tcsRows.reduce((s, r) => s + r.deductedAmount, 0));
  const form26QTds = r2(form26QRows.reduce((s, r) => s + r.deductedAmount, 0));
  const form27QTds = r2(form27QRows.reduce((s, r) => s + r.deductedAmount, 0));
  const totalDeposited = r2(periodChallans.reduce((s, c) => s + c.amount, 0));
  const pendingDeposit = r2(Math.max(0, totalTdsDeducted + totalTcsCollected - totalDeposited));

  const matchedCount = rows.filter((r) => r.status === 'matched' || r.status === 'tcs_collected').length;
  const actionCount = rows.filter((r) =>
    ['partial_deduction', 'excess_deduction', 'unmatched_payment', 'pending_payment'].includes(r.status),
  ).length;
  const panIssueCount = rows.filter((r) => r.panStatus !== 'valid').length;

  return {
    fy,
    quarter,
    rows,
    form26QRows,
    form27QRows,
    tcsRows,
    sectionSummary,
    partySummary26Q: buildPartySummary(form26QRows),
    partySummary27Q: buildPartySummary(form27QRows),
    partySummaryTcs: buildPartySummary(tcsRows),
    summary: {
      totalTdsExpected,
      totalTdsDeducted,
      totalTdsVariance: r2(totalTdsDeducted - totalTdsExpected),
      totalTcsCollected,
      form26QTds,
      form27QTds,
      totalDeposited,
      pendingDeposit,
      matchedCount,
      actionCount,
      panIssueCount,
    },
    dueDates: getQuarterDueDates(fy, quarter),
  };
}

export function buildQuarterlyFormExportJson(params: {
  org: Organization;
  tan: string;
  form: TdsFormType;
  report: TdsTcsReport;
  challans: TdsChallanRecord[];
}): Record<string, unknown> {
  const { org, tan, form, report, challans } = params;
  const rows =
    form === '26Q'
      ? report.form26QRows
      : form === '27Q'
        ? report.form27QRows
        : report.tcsRows;
  const partySchedule =
    form === '26Q'
      ? report.partySummary26Q
      : form === '27Q'
        ? report.partySummary27Q
        : report.partySummaryTcs;
  const formChallans = challans.filter(
    (c) =>
      c.form === form &&
      (report.fy === 'ALL' || c.fy === report.fy) &&
      (report.quarter === 'ALL' || c.quarter === report.quarter),
  );

  return {
    formType: `FORM ${form}`,
    description:
      form === '26Q'
        ? 'Quarterly statement of deduction of tax at source (Resident deductees)'
        : form === '27Q'
          ? 'Quarterly statement of deduction of tax at source (Non-resident / Foreign deductees)'
          : 'Quarterly statement of collection of tax at source (TCS)',
    financialYear: report.fy,
    quarter: report.quarter,
    filingDueDate:
      form === '26Q'
        ? report.dueDates.form26Q
        : form === '27Q'
          ? report.dueDates.form27Q
          : report.dueDates.form27EQ,
    generatedAt: new Date().toISOString(),
    deductor: {
      name: org.legalName || org.name,
      tan: tan.trim().toUpperCase(),
      pan: org.pan || (org.gstin ? org.gstin.slice(2, 12) : ''),
      gstin: org.gstin,
      address: [org.address, org.city, org.pincode].filter(Boolean).join(', '),
    },
    totals: {
      recordCount: rows.length,
      deducteeCount: partySchedule.length,
      totalGrossAmount: r2(rows.reduce((s, r) => s + r.taxableValue, 0)),
      totalExpectedTax: r2(rows.reduce((s, r) => s + r.expectedAmount, 0)),
      totalDeductedOrCollected: r2(rows.reduce((s, r) => s + r.deductedAmount, 0)),
      totalDepositedViaChallan: r2(formChallans.reduce((s, c) => s + c.amount, 0)),
    },
    sectionSummary: report.sectionSummary.filter((s) => s.form === form),
    deducteeSchedule: partySchedule,
    transactions: rows,
    challans: formChallans,
  };
}
