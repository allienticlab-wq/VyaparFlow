import type { InvoiceRecord, Party, WorkspaceData } from '../types/app.ts';

export type LedgerEntryType =
  | 'opening'
  | 'invoice'
  | 'payment'
  | 'credit_note'
  | 'debit_note'
  | 'purchase_bill';

export interface PartyLedgerRow {
  id: string;
  date: string;
  type: LedgerEntryType;
  typeLabel: string;
  particulars: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface PartyAgingBuckets {
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  days90Plus: number;
  totalOverdue: number;
}

export interface PartyLedgerStatement {
  party: Party;
  dateFrom: string;
  dateTo: string;
  periodLabel: string;
  openingBalance: number;
  totalDebits: number;
  totalCredits: number;
  closingBalance: number;
  entryCount: number;
  rows: PartyLedgerRow[];
  aging: PartyAgingBuckets;
  hasVendorBills: boolean;
}

export interface BuildPartyLedgerInput {
  party: Party;
  invoices: InvoiceRecord[];
  payments: WorkspaceData['payments'];
  creditDebitNotes?: WorkspaceData['creditDebitNotes'];
  purchases?: WorkspaceData['purchases'];
  dateFrom?: string;
  dateTo?: string;
  asOfDate?: string;
}

const round2 = (n: number): number => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export function formatIndianAmount(value: number, decimals = 2): string {
  const abs = Math.abs(round2(value));
  return abs.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatLedgerDate(isoDate: string): string {
  if (!isoDate || isoDate === '—') return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(m) - 1;
  if (monthIdx < 0 || monthIdx > 11) return isoDate;
  return `${d} ${months[monthIdx]} ${y}`;
}

export function getCurrentIndianFYRange(today = new Date()): { from: string; to: string } {
  const year = today.getFullYear();
  const month = today.getMonth(); // 0-indexed, April = 3
  const fyStartYear = month >= 3 ? year : year - 1;
  return {
    from: `${fyStartYear}-04-01`,
    to: `${fyStartYear + 1}-03-31`,
  };
}

export function buildPartyLedgerStatement(input: BuildPartyLedgerInput): PartyLedgerStatement {
  const {
    party,
    invoices,
    payments,
    creditDebitNotes = [],
    purchases = [],
    dateFrom = '',
    dateTo = '',
  } = input;

  const invoiceMap = new Map<number, InvoiceRecord>();
  for (const inv of invoices) invoiceMap.set(inv.id, inv);

  interface RawEntry {
    id: string;
    date: string;
    sortOrder: number;
    type: Exclude<LedgerEntryType, 'opening'>;
    typeLabel: string;
    particulars: string;
    reference: string;
    debit: number;
    credit: number;
  }

  const allEntries: RawEntry[] = [];
  let hasVendorBills = false;

  // Tax invoices (Debit — increases customer receivable)
  for (const inv of invoices) {
    if (inv.partyId !== party.id) continue;
    if (inv.status === 'void' || inv.status === 'draft') continue;
    allEntries.push({
      id: `inv-${inv.id}`,
      date: (inv.issueDate || '').slice(0, 10),
      sortOrder: 1,
      type: 'invoice',
      typeLabel: inv.docKind === 'pos' ? 'POS Bill' : 'Invoice',
      particulars: `${inv.docKind === 'pos' ? 'POS Receipt' : 'Tax Invoice'} ${inv.invoiceNumber}`,
      reference: inv.status.toUpperCase(),
      debit: round2(inv.grandTotal),
      credit: 0,
    });
  }

  // Credit & Debit notes
  for (const note of creditDebitNotes) {
    if (note.partyId !== party.id) continue;
    if (note.status === 'void' || note.status === 'draft') continue;
    if (note.kind === 'credit_note') {
      allEntries.push({
        id: `cn-${note.id}`,
        date: (note.issueDate || '').slice(0, 10),
        sortOrder: 2,
        type: 'credit_note',
        typeLabel: 'Credit Note',
        particulars: `Credit Note ${note.noteNumber}`,
        reference: note.reason || note.settlementType || 'Adjustment',
        debit: 0,
        credit: round2(note.grandTotal),
      });
    } else {
      allEntries.push({
        id: `dn-${note.id}`,
        date: (note.issueDate || '').slice(0, 10),
        sortOrder: 1,
        type: 'debit_note',
        typeLabel: 'Debit Note',
        particulars: `Debit Note ${note.noteNumber}`,
        reference: note.reason || note.settlementType || 'Adjustment',
        debit: round2(note.grandTotal),
        credit: 0,
      });
    }
  }

  // Vendor Purchase Bills (Credit — reduces receivable / records amount billed by vendor)
  if (party.kind === 'vendor' || party.kind === 'both') {
    for (const bill of purchases) {
      if (bill.vendorId !== party.id) continue;
      if (bill.kind !== 'purchase_bill') continue;
      if (bill.status === 'void' || bill.status === 'draft') continue;
      hasVendorBills = true;
      allEntries.push({
        id: `pb-${bill.id}`,
        date: (bill.issueDate || '').slice(0, 10),
        sortOrder: 2,
        type: 'purchase_bill',
        typeLabel: 'Purchase Bill',
        particulars: `Vendor Bill ${bill.docNumber}`,
        reference: bill.status.toUpperCase(),
        debit: 0,
        credit: round2(bill.grandTotal),
      });
    }
  }

  // Settled payments (Credit — includes TDS deducted)
  for (const pay of payments) {
    if (pay.partyId !== party.id) continue;
    if (pay.status !== 'completed') continue;
    const linked = pay.invoiceId ? invoiceMap.get(pay.invoiceId)?.invoiceNumber : null;
    const tds = round2(pay.tdsDeducted || 0);
    const totalSettled = round2(pay.amount + tds);
    const refParts = [pay.mode.toUpperCase()];
    if (pay.reference) refParts.push(pay.reference);
    if (tds > 0) refParts.push(`TDS Rs.${formatIndianAmount(tds, 0)}`);
    allEntries.push({
      id: `pay-${pay.id}`,
      date: (pay.paymentDate || '').slice(0, 10),
      sortOrder: 3,
      type: 'payment',
      typeLabel: 'Payment',
      particulars: `Payment ${pay.paymentNumber}${linked ? ` (ag. ${linked})` : ''}`,
      reference: refParts.join(' · '),
      debit: 0,
      credit: totalSettled,
    });
  }

  allEntries.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id.localeCompare(b.id);
  });

  // Compute brought-forward opening balance for any entries strictly before dateFrom
  let openingBalance = round2(party.openingBalance || 0);
  const periodEntries: RawEntry[] = [];

  for (const entry of allEntries) {
    if (dateFrom && entry.date && entry.date < dateFrom) {
      openingBalance = round2(openingBalance + entry.debit - entry.credit);
      continue;
    }
    if (dateTo && entry.date && entry.date > dateTo) {
      continue;
    }
    periodEntries.push(entry);
  }

  let running = openingBalance;
  const rows: PartyLedgerRow[] = [
    {
      id: 'opening-balance',
      date: dateFrom || '—',
      type: 'opening',
      typeLabel: 'Opening',
      particulars: dateFrom ? 'Opening Balance (Brought Forward)' : 'Opening Balance',
      reference: dateFrom ? `Prior to ${formatLedgerDate(dateFrom)}` : 'Initial Balance',
      debit: openingBalance > 0 ? openingBalance : 0,
      credit: openingBalance < 0 ? Math.abs(openingBalance) : 0,
      balance: openingBalance,
    },
  ];

  let totalDebits = 0;
  let totalCredits = 0;

  for (const e of periodEntries) {
    totalDebits = round2(totalDebits + e.debit);
    totalCredits = round2(totalCredits + e.credit);
    running = round2(running + e.debit - e.credit);
    rows.push({
      id: e.id,
      date: e.date,
      type: e.type,
      typeLabel: e.typeLabel,
      particulars: e.particulars,
      reference: e.reference,
      debit: e.debit,
      credit: e.credit,
      balance: running,
    });
  }

  // Receivables aging based on unpaid open invoices
  const asOfMs = input.asOfDate ? Date.parse(`${input.asOfDate}T00:00:00`) : Date.now();
  const aging: PartyAgingBuckets = {
    current: 0,
    days1to30: 0,
    days31to60: 0,
    days61to90: 0,
    days90Plus: 0,
    totalOverdue: 0,
  };

  for (const inv of invoices) {
    if (inv.partyId !== party.id) continue;
    if (inv.status === 'void' || inv.status === 'draft' || inv.status === 'paid') continue;
    const due = round2(inv.balanceDue || 0);
    if (due <= 0) continue;
    const dueMs = Date.parse(`${(inv.dueDate || inv.issueDate || '').slice(0, 10)}T00:00:00`);
    const daysPastDue = Number.isFinite(dueMs) ? Math.floor((asOfMs - dueMs) / 86_400_000) : 0;
    if (daysPastDue <= 0) {
      aging.current = round2(aging.current + due);
    } else if (daysPastDue <= 30) {
      aging.days1to30 = round2(aging.days1to30 + due);
      aging.totalOverdue = round2(aging.totalOverdue + due);
    } else if (daysPastDue <= 60) {
      aging.days31to60 = round2(aging.days31to60 + due);
      aging.totalOverdue = round2(aging.totalOverdue + due);
    } else if (daysPastDue <= 90) {
      aging.days61to90 = round2(aging.days61to90 + due);
      aging.totalOverdue = round2(aging.totalOverdue + due);
    } else {
      aging.days90Plus = round2(aging.days90Plus + due);
      aging.totalOverdue = round2(aging.totalOverdue + due);
    }
  }

  let periodLabel = 'All Transactions';
  if (dateFrom && dateTo) {
    periodLabel = `${formatLedgerDate(dateFrom)} – ${formatLedgerDate(dateTo)}`;
  } else if (dateFrom) {
    periodLabel = `From ${formatLedgerDate(dateFrom)}`;
  } else if (dateTo) {
    periodLabel = `Up to ${formatLedgerDate(dateTo)}`;
  }

  return {
    party,
    dateFrom,
    dateTo,
    periodLabel,
    openingBalance,
    totalDebits,
    totalCredits,
    closingBalance: running,
    entryCount: periodEntries.length,
    rows,
    aging,
    hasVendorBills,
  };
}

export function buildLedgerFilename(party: Party, dateFrom: string, dateTo: string, ext: 'pdf' | 'csv'): string {
  const slug = (party.companyName || party.name || 'party')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'party';
  const suffix =
    dateFrom && dateTo
      ? `${dateFrom}_to_${dateTo}`
      : dateFrom
        ? `from_${dateFrom}`
        : dateTo
          ? `upto_${dateTo}`
          : new Date().toISOString().slice(0, 10);
  return `ledger-${slug}-${suffix}.${ext}`;
}

export function buildPartyLedgerCsv(statement: PartyLedgerStatement): string {
  const escape = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines: string[] = [
    ['Date', 'Type', 'Particulars', 'Reference', 'Debit (INR)', 'Credit (INR)', 'Running Balance (INR)'].join(','),
    ...statement.rows.map((r) =>
      [
        escape(r.date),
        escape(r.typeLabel),
        escape(r.particulars),
        escape(r.reference),
        r.debit.toFixed(2),
        r.credit.toFixed(2),
        r.balance.toFixed(2),
      ].join(','),
    ),
    [
      escape(''),
      escape('Totals'),
      escape(`Closing Balance (${statement.closingBalance >= 0 ? 'Dr' : 'Cr'})`),
      escape(statement.periodLabel),
      statement.totalDebits.toFixed(2),
      statement.totalCredits.toFixed(2),
      statement.closingBalance.toFixed(2),
    ].join(','),
  ];
  return lines.join('\n');
}
