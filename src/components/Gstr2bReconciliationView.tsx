import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  FileSpreadsheet,
  GitCompare,
  Landmark,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { downloadBlob, exportToCsv, exportToExcelXml } from '../lib/export-utils.ts';
import { formatINR } from '../shared/gst.ts';
import {
  buildSampleGstr2bFromBooks,
  parseGstr2bCsv,
  parseGstr2bJson,
  reconcileGstr2b,
  sumHeads,
  zeroHeads,
  type CreditLedgerHeads,
  type Gstr2bMatchStatus,
  type Gstr2bPortalDoc,
  type Gstr2bReconciledRow,
  type Gstr2bResolutionAction,
  type Gstr2bResolutionRecord,
} from '../shared/gstr2b.ts';
import type { WorkspaceData } from '../types/app.ts';
import {
  Button,
  Card,
  Input,
  Modal,
  Select,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

type FilterKey =
  | 'all'
  | 'action'
  | 'matched'
  | 'tax_mismatch'
  | 'fuzzy_date'
  | 'missing_in_2b'
  | 'missing_in_books'
  | 'ineligible';

const STATUS_META: Record<
  Gstr2bMatchStatus,
  { label: string; className: string }
> = {
  matched: {
    label: 'Matched',
    className: 'text-emerald-700 dark:text-emerald-400',
  },
  tax_mismatch: {
    label: 'Tax Mismatch',
    className: 'text-rose-700 dark:text-rose-400',
  },
  date_mismatch: {
    label: 'Date Diff',
    className: 'text-amber-700 dark:text-amber-400',
  },
  fuzzy_match: {
    label: 'Bill # Diff',
    className: 'text-amber-700 dark:text-amber-400',
  },
  missing_in_2b: {
    label: 'Missing in 2B',
    className: 'text-rose-700 dark:text-rose-400',
  },
  missing_in_books: {
    label: 'Only in 2B',
    className: 'text-indigo-700 dark:text-indigo-400',
  },
  ineligible: {
    label: 'Ineligible ITC',
    className: 'text-slate-500 dark:text-slate-400',
  },
};

const RESOLUTION_LABELS: Record<Gstr2bResolutionAction, string> = {
  pending: 'Pending Review',
  accept_2b: 'Accept GSTR-2B',
  keep_books: 'Keep Books',
  request_vendor: 'Follow Up Vendor',
  hold_itc: 'Hold / Defer ITC',
};

interface StoredReconState {
  portalDocs: Gstr2bPortalDoc[];
  ledger: CreditLedgerHeads;
  resolutions: Record<string, Gstr2bResolutionRecord>;
  sourceLabel?: string;
}

const formatSignedINR = (amount: number): string => {
  if (Math.abs(amount) < 0.01) return '₹0.00';
  return `${amount > 0 ? '+' : '−'}${formatINR(Math.abs(amount))}`;
};

export const Gstr2bReconciliationView: React.FC<{
  workspace: WorkspaceData;
  onRefresh?: () => void;
}> = ({ workspace, onRefresh }) => {
  const storageKey = `vf_gstr2b_recon_org_${workspace.organization.id}`;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [portalDocs, setPortalDocs] = useState<Gstr2bPortalDoc[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [ledger, setLedger] = useState<CreditLedgerHeads>(zeroHeads);
  const [resolutions, setResolutions] = useState<Record<string, Gstr2bResolutionRecord>>({});

  const [period, setPeriod] = useState<string>('all');
  const [tolerance, setTolerance] = useState<number>(2);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState<string>('');

  const [inspectRow, setInspectRow] = useState<Gstr2bReconciledRow | null>(null);
  const [draftAction, setDraftAction] = useState<Gstr2bResolutionAction>('pending');
  const [draftNote, setDraftNote] = useState<string>('');
  const [bookingKey, setBookingKey] = useState<string | null>(null);

  // Load saved reconciliation state for this org
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredReconState>;
        if (Array.isArray(parsed.portalDocs)) setPortalDocs(parsed.portalDocs);
        if (parsed.ledger) setLedger({ ...zeroHeads(), ...parsed.ledger });
        if (parsed.resolutions && typeof parsed.resolutions === 'object') {
          setResolutions(parsed.resolutions);
        }
        if (typeof parsed.sourceLabel === 'string') setSourceLabel(parsed.sourceLabel);
      }
    } catch {
      // Ignore corrupt cache
    }
  }, [storageKey]);

  // Persist changes locally for seamless continuation
  useEffect(() => {
    try {
      const payload: StoredReconState = { portalDocs, ledger, resolutions, sourceLabel };
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Storage full fallback
    }
  }, [storageKey, portalDocs, ledger, resolutions, sourceLabel]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    for (const p of workspace.purchases) {
      if (p.kind === 'purchase_bill' && p.issueDate) set.add(p.issueDate.slice(0, 7));
    }
    for (const d of portalDocs) {
      if (d.invoiceDate) set.add(d.invoiceDate.slice(0, 7));
    }
    return Array.from(set).sort().reverse();
  }, [workspace.purchases, portalDocs]);

  const recon = useMemo(
    () =>
      reconcileGstr2b({
        org: workspace.organization,
        purchases: workspace.purchases,
        parties: workspace.parties,
        portalDocs,
        period,
        amountTolerance: tolerance,
        electronicCreditLedger: ledger,
      }),
    [workspace.organization, workspace.purchases, workspace.parties, portalDocs, period, tolerance, ledger],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recon.rows.filter((row) => {
      if (filter === 'action') {
        if (!['tax_mismatch', 'missing_in_2b', 'missing_in_books', 'fuzzy_match', 'date_mismatch'].includes(row.status)) {
          return false;
        }
      } else if (filter === 'fuzzy_date') {
        if (row.status !== 'fuzzy_match' && row.status !== 'date_mismatch') return false;
      } else if (filter !== 'all' && row.status !== filter) {
        return false;
      }

      if (!q) return true;
      return (
        row.vendorName.toLowerCase().includes(q) ||
        row.vendorGstin.toLowerCase().includes(q) ||
        (row.bookBill?.docNumber || '').toLowerCase().includes(q) ||
        (row.portalDoc?.invoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [recon.rows, filter, search]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File too large. Upload a GSTR-2B JSON or CSV under 10 MB.');
      return;
    }

    try {
      const text = await file.text();
      let parsed: Gstr2bPortalDoc[] = [];
      if (file.name.toLowerCase().endsWith('.json')) {
        parsed = parseGstr2bJson(text);
      } else {
        parsed = parseGstr2bCsv(text);
      }

      if (parsed.length === 0) {
        toast.error('No GSTR-2B invoices detected. Verify the JSON/CSV format.');
        return;
      }

      setPortalDocs(parsed);
      setSourceLabel(file.name);
      // Pre-fill Electronic Credit Ledger with portal available ITC if currently zero
      if (sumHeads(ledger) === 0) {
        const autoLedger = zeroHeads();
        for (const d of parsed) {
          if (!d.itcAvailable) continue;
          const sign = d.docType === 'credit_note' ? -1 : 1;
          autoLedger.igst += sign * d.igst;
          autoLedger.cgst += sign * d.cgst;
          autoLedger.sgst += sign * d.sgst;
          autoLedger.cess += sign * d.cess;
        }
        setLedger({
          igst: Math.round(autoLedger.igst * 100) / 100,
          cgst: Math.round(autoLedger.cgst * 100) / 100,
          sgst: Math.round(autoLedger.sgst * 100) / 100,
          cess: Math.round(autoLedger.cess * 100) / 100,
        });
      }
      toast.success(`Loaded ${parsed.length} document(s) from ${file.name} and auto-matched with purchase bills`);
    } catch (err) {
      toast.error(err instanceof Error ? `Failed to parse file: ${err.message}` : 'Invalid file format');
    }
  };

  const handleLoadSample = () => {
    const sample = buildSampleGstr2bFromBooks(workspace.organization, workspace.purchases, workspace.parties);
    setPortalDocs(sample);
    setSourceLabel('Preview GSTR-2B Statement (from Books + sample variance)');
    const totals = sample.reduce<CreditLedgerHeads>(
      (acc, d) => ({
        igst: Math.round((acc.igst + d.igst) * 100) / 100,
        cgst: Math.round((acc.cgst + d.cgst) * 100) / 100,
        sgst: Math.round((acc.sgst + d.sgst) * 100) / 100,
        cess: Math.round((acc.cess + d.cess) * 100) / 100,
      }),
      zeroHeads(),
    );
    setLedger(totals);
    toast.success(`Loaded ${sample.length} preview GSTR-2B record(s) for mismatch inspection`);
  };

  const handleClearPortal = () => {
    setPortalDocs([]);
    setSourceLabel('');
    setResolutions({});
    setLedger(zeroHeads());
    toast.success('Cleared imported GSTR-2B data');
  };

  const openInspect = (row: Gstr2bReconciledRow) => {
    setInspectRow(row);
    const existing = resolutions[row.key];
    setDraftAction(existing?.action || 'pending');
    setDraftNote(existing?.note || '');
  };

  const saveResolution = () => {
    if (!inspectRow) return;
    setResolutions((prev) => ({
      ...prev,
      [inspectRow.key]: {
        action: draftAction,
        note: draftNote.trim(),
        updatedAt: new Date().toISOString(),
      },
    }));
    toast.success(`Marked as "${RESOLUTION_LABELS[draftAction]}"`);
    setInspectRow(null);
  };

  const handleRecordMissingBill = async (row: Gstr2bReconciledRow) => {
    const doc = row.portalDoc;
    if (!doc) return;

    const matchingVendor = workspace.parties.find(
      (p) => p.gstin && p.gstin.trim().toUpperCase() === doc.supplierGstin.toUpperCase(),
    );
    if (!matchingVendor) {
      toast.error(
        `Add vendor "${doc.supplierName}" (${doc.supplierGstin}) under Parties first so this bill maps to the right vendor.`,
      );
      return;
    }

    setBookingKey(row.key);
    try {
      const gstRate =
        doc.taxableValue > 0
          ? Math.round((doc.totalTax / doc.taxableValue) * 100 * 100) / 100
          : 0;
      const issueDate = doc.invoiceDate || new Date().toISOString().slice(0, 10);
      const dueDateObj = new Date(`${issueDate}T00:00:00Z`);
      dueDateObj.setUTCDate(dueDateObj.getUTCDate() + (matchingVendor.paymentTermsDays || 15));
      const dueDate = dueDateObj.toISOString().slice(0, 10);

      const resp = await authFetch('/api/purchases', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          vendorId: matchingVendor.id,
          kind: 'purchase_bill',
          issueDate,
          dueDate,
          placeOfSupplyCode: doc.placeOfSupplyCode || workspace.organization.stateCode || '29',
          itcEligible: doc.itcAvailable,
          notes: `GSTR-2B Bill Ref: ${doc.invoiceNumber}`,
          items: [
            {
              name: `Purchase against ${doc.invoiceNumber}`,
              description: `Auto-imported from GSTR-2B reconciliation (${doc.supplierGstin})`,
              hsnSac: '9983',
              quantity: 1,
              unit: 'NOS',
              unitPrice: doc.taxableValue,
              discountType: 'amount',
              discountValue: 0,
              gstRate,
              cessRate: 0,
              taxTreatment: gstRate > 0 ? 'taxable' : 'exempt',
            },
          ],
        }),
      });
      if (!resp.ok) {
        const err = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Could not record purchase bill');
      }
      toast.success(`Recorded purchase bill for ${doc.invoiceNumber} — reconciliation refreshed`);
      onRefresh?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create purchase bill');
    } finally {
      setBookingKey(null);
    }
  };

  const buildExportRows = () =>
    recon.rows.map((r) => [
      STATUS_META[r.status].label,
      r.vendorName,
      r.vendorGstin,
      r.bookBill?.docNumber || '',
      r.bookBill?.issueDate || '',
      r.bookBill?.subtotal ?? 0,
      r.bookBill?.totalTax ?? 0,
      r.portalDoc?.invoiceNumber || '',
      r.portalDoc?.invoiceDate || '',
      r.portalDoc?.taxableValue ?? 0,
      r.portalDoc?.totalTax ?? 0,
      r.diffs.totalTaxDiff,
      r.itcAtRisk,
      r.unclaimedItc,
      RESOLUTION_LABELS[resolutions[r.key]?.action || 'pending'],
      r.matchNotes.join('; '),
    ]);

  const exportHeaders = [
    'Match Status',
    'Vendor',
    'Vendor GSTIN',
    'Books Bill #',
    'Books Date',
    'Books Taxable',
    'Books Tax',
    'GSTR-2B Inv #',
    'GSTR-2B Date',
    '2B Taxable',
    '2B Tax / ITC',
    'Tax Diff (2B - Books)',
    'ITC at Risk',
    'Unclaimed ITC',
    'Resolution',
    'Notes',
  ];

  const handleExportCsv = () => {
    exportToCsv(
      `GSTR2B_Recon_${workspace.organization.gstin || 'ORG'}_${period}.csv`,
      exportHeaders,
      buildExportRows(),
    );
    toast.success('GSTR-2B reconciliation CSV exported');
  };

  const handleExportExcel = () => {
    exportToExcelXml(
      `GSTR2B_Recon_${workspace.organization.gstin || 'ORG'}_${period}.xls`,
      'GSTR-2B Reconciliation',
      exportHeaders,
      buildExportRows(),
    );
    toast.success('GSTR-2B reconciliation Excel exported');
  };

  const handleExportJson = () => {
    downloadBlob(
      `GSTR2B_Recon_${workspace.organization.gstin || 'ORG'}_${period}.json`,
      JSON.stringify(
        {
          gstin: workspace.organization.gstin,
          period,
          source: sourceLabel || 'Books Only',
          generatedAt: new Date().toISOString(),
          summary: recon.summary,
          counts: recon.counts,
          rows: recon.rows,
          resolutions,
        },
        null,
        2,
      ),
      'application/json',
    );
    toast.success('GSTR-2B reconciliation JSON exported');
  };

  const totalBooksHeads = sumHeads(recon.summary.booksHeads);
  const totalPortalHeads = sumHeads(recon.summary.portalHeads);
  const totalMatchedHeads = sumHeads(recon.summary.matchedHeads);
  const totalLedgerHeads = sumHeads(recon.summary.ledgerHeads);
  const totalVarianceHeads = sumHeads(recon.summary.portalMinusBooks);

  const ledgerHeadFields: Array<{ key: keyof CreditLedgerHeads; label: string }> = [
    { key: 'igst', label: 'IGST' },
    { key: 'cgst', label: 'CGST' },
    { key: 'sgst', label: 'SGST / UTGST' },
    { key: 'cess', label: 'Cess' },
  ];

  return (
    <div className="space-y-4">
      {/* Top Action & Import Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
              <GitCompare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>GSTR-2B Purchase &amp; Electronic Credit Ledger Reconciliation</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {sourceLabel
                ? `Active portal statement: ${sourceLabel} (${portalDocs.length} document${portalDocs.length === 1 ? '' : 's'})`
                : 'Upload your GST portal GSTR-2B JSON or CSV statement to auto-match against vendor purchase bills.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              className="hidden"
              onChange={handleFileUpload}
            />
            <Select
              aria-label="Reconciliation period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="h-8 w-36 py-1 text-xs"
            >
              <option value="all">All Periods</option>
              {availablePeriods.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Rounding tolerance"
              value={String(tolerance)}
              onChange={(e) => setTolerance(Number(e.target.value))}
              className="h-8 w-28 py-1 text-xs"
            >
              <option value="1">Tol: ₹1</option>
              <option value="2">Tol: ₹2</option>
              <option value="5">Tol: ₹5</option>
              <option value="10">Tol: ₹10</option>
              <option value="50">Tol: ₹50</option>
            </Select>
            <Button size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              <span>Import GSTR-2B</span>
            </Button>
            {portalDocs.length === 0 ? (
              <Button size="sm" variant="outline" onClick={handleLoadSample}>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Load Preview 2B</span>
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={handleClearPortal} title="Clear imported GSTR-2B data">
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 tabular-nums">
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Matched Bills</div>
          <div className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
            {recon.counts.matched}
          </div>
          <div className="text-[11px] text-slate-500">Safe ITC: {formatINR(recon.summary.matchedItc)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Tax / Value Mismatch</div>
          <div className="mt-1 font-mono text-lg font-bold text-rose-700 dark:text-rose-400">
            {recon.counts.taxMismatch}
          </div>
          <div className="text-[11px] text-slate-500">Delta: {formatINR(recon.summary.mismatchTaxDelta)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Missing in 2B</div>
          <div className="mt-1 font-mono text-lg font-bold text-rose-700 dark:text-rose-400">
            {recon.counts.missingIn2b}
          </div>
          <div className="text-[11px] text-rose-600 dark:text-rose-400">At Risk: {formatINR(recon.summary.itcAtRisk)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Only in GSTR-2B</div>
          <div className="mt-1 font-mono text-lg font-bold text-indigo-700 dark:text-indigo-400">
            {recon.counts.missingInBooks}
          </div>
          <div className="text-[11px] text-indigo-600 dark:text-indigo-400">Unclaimed: {formatINR(recon.summary.unclaimedItc)}</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Bill # / Date Diff</div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-700 dark:text-amber-400">
            {recon.counts.fuzzyMatch + recon.counts.dateMismatch}
          </div>
          <div className="text-[11px] text-slate-500">
            {recon.counts.fuzzyMatch} fuzzy · {recon.counts.dateMismatch} date
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Ineligible / Unreg.</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-700 dark:text-slate-300">
            {recon.counts.ineligible}
          </div>
          <div className="text-[11px] text-slate-500">Blocked / no GSTIN</div>
        </Card>
      </div>

      {/* Electronic Credit Ledger Comparison Matrix */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Electronic Credit Ledger vs GSTR-2B vs Books ITC
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Enter your GST portal Electronic Credit Ledger balance below to compare head-wise ITC availability and variances.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className={Math.abs(totalVarianceHeads) <= tolerance ? 'text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1' : 'text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1'}>
              {Math.abs(totalVarianceHeads) <= tolerance ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>2B matches Books</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>2B − Books Variance: {formatSignedINR(totalVarianceHeads)}</span>
                </>
              )}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-5 py-2.5 font-medium">ITC Source</th>
                <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">IGST</th>
                <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">CGST</th>
                <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">SGST / UTGST</th>
                <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Cess</th>
                <th className="px-5 py-2.5 font-medium text-right whitespace-nowrap">Total ITC</th>
              </tr>
            </thead>
            <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-2.5 font-sans font-medium text-slate-800 dark:text-slate-200">
                  Purchase Register (Books Eligible ITC)
                </td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.booksHeads.igst)}</td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.booksHeads.cgst)}</td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.booksHeads.sgst)}</td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.booksHeads.cess)}</td>
                <td className="px-5 py-2.5 text-right font-semibold">{formatINR(totalBooksHeads)}</td>
              </tr>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-2.5 font-sans font-medium text-slate-800 dark:text-slate-200">
                  GSTR-2B Auto-Drafted Statement
                </td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.portalHeads.igst)}</td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.portalHeads.cgst)}</td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.portalHeads.sgst)}</td>
                <td className="px-4 py-2.5 text-right">{formatINR(recon.summary.portalHeads.cess)}</td>
                <td className="px-5 py-2.5 text-right font-semibold text-indigo-700 dark:text-indigo-400">
                  {formatINR(totalPortalHeads)}
                </td>
              </tr>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-2.5 font-sans font-medium text-emerald-700 dark:text-emerald-400">
                  Matched &amp; Safe to Claim
                </td>
                <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{formatINR(recon.summary.matchedHeads.igst)}</td>
                <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{formatINR(recon.summary.matchedHeads.cgst)}</td>
                <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{formatINR(recon.summary.matchedHeads.sgst)}</td>
                <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">{formatINR(recon.summary.matchedHeads.cess)}</td>
                <td className="px-5 py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatINR(totalMatchedHeads)}
                </td>
              </tr>
              <tr className="bg-slate-50/70 dark:bg-slate-900/60">
                <td className="px-5 py-2 font-sans font-semibold text-slate-900 dark:text-white">
                  Electronic Credit Ledger (Portal Bal.)
                </td>
                {ledgerHeadFields.map((f) => (
                  <td key={f.key} className="px-3 py-1.5 text-right">
                    <Input
                      type="number"
                      step="0.01"
                      aria-label={`Electronic Credit Ledger ${f.label}`}
                      value={ledger[f.key] === 0 ? '' : (ledger[f.key] ?? '')}
                      placeholder="0.00"
                      onChange={(e) =>
                        setLedger((prev) => ({
                          ...prev,
                          [f.key]: Number(e.target.value) || 0,
                        }))
                      }
                      className="ml-auto h-7 w-24 text-right font-mono text-xs"
                    />
                  </td>
                ))}
                <td className="px-5 py-2 text-right font-bold text-slate-900 dark:text-white">
                  {formatINR(totalLedgerHeads)}
                </td>
              </tr>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-2.5 font-sans font-medium text-slate-600 dark:text-slate-300">
                  Variance (GSTR-2B − Books)
                </td>
                {ledgerHeadFields.map((f) => {
                  const diff = recon.summary.portalMinusBooks[f.key];
                  return (
                    <td
                      key={f.key}
                      className={`px-4 py-2.5 text-right font-semibold ${
                        Math.abs(diff) <= tolerance
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : diff < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {formatSignedINR(diff)}
                    </td>
                  );
                })}
                <td
                  className={`px-5 py-2.5 text-right font-bold ${
                    Math.abs(totalVarianceHeads) <= tolerance
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : totalVarianceHeads < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {formatSignedINR(totalVarianceHeads)}
                </td>
              </tr>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-2.5 font-sans font-medium text-slate-600 dark:text-slate-300">
                  Variance (Credit Ledger − Books)
                </td>
                {ledgerHeadFields.map((f) => {
                  const diff = recon.summary.ledgerVariance[f.key];
                  return (
                    <td
                      key={f.key}
                      className={`px-4 py-2.5 text-right ${
                        Math.abs(diff) <= tolerance
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : diff < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-indigo-600 dark:text-indigo-400'
                      }`}
                    >
                      {formatSignedINR(diff)}
                    </td>
                  );
                })}
                <td className="px-5 py-2.5 text-right font-semibold">
                  {formatSignedINR(sumHeads(recon.summary.ledgerVariance))}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Filter Tabs, Search & Export */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {[
              { id: 'all', label: `All (${recon.counts.total})` },
              { id: 'action', label: `Action Required (${recon.counts.actionRequired})` },
              { id: 'matched', label: `Matched (${recon.counts.matched})` },
              { id: 'tax_mismatch', label: `Mismatch (${recon.counts.taxMismatch})` },
              { id: 'fuzzy_date', label: `Fuzzy/Date (${recon.counts.fuzzyMatch + recon.counts.dateMismatch})` },
              { id: 'missing_in_2b', label: `Missing 2B (${recon.counts.missingIn2b})` },
              { id: 'missing_in_books', label: `Only 2B (${recon.counts.missingInBooks})` },
              { id: 'ineligible', label: `Ineligible (${recon.counts.ineligible})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id as FilterKey)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filter === t.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor / GSTIN / bill..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button size="sm" variant="outline" onClick={handleExportCsv}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>CSV</span>
            </Button>
            <Button size="sm" variant="outline" onClick={handleExportExcel}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </Button>
            <Button size="sm" variant="outline" onClick={handleExportJson}>
              <Download className="h-3.5 w-3.5" />
              <span>JSON</span>
            </Button>
          </div>
        </div>

        {/* Reconciliation Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-4 py-3 font-medium">Vendor &amp; GSTIN</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Books Bill</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">GSTR-2B Portal</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Taxable (Books / 2B)</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Tax / ITC (Diff)</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Resolution</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {filteredRows.map((row) => {
                const meta = STATUS_META[row.status];
                const resolution = resolutions[row.key]?.action || 'pending';
                return (
                  <tr key={row.key} className={TABLE_ROW}>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`font-semibold ${meta.className}`}>{meta.label}</span>
                      {row.matchScore > 0 && row.matchScore < 100 && (
                        <div className="text-[10px] text-slate-400">Match {row.matchScore}%</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{row.vendorName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{row.vendorGstin}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {row.bookBill ? (
                        <>
                          <div className="font-mono font-medium text-slate-800 dark:text-slate-200">{row.bookBill.docNumber}</div>
                          <div className="text-[11px] text-slate-500">{row.bookBill.issueDate}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">Not recorded</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {row.portalDoc ? (
                        <>
                          <div className="font-mono font-medium text-indigo-700 dark:text-indigo-400">{row.portalDoc.invoiceNumber}</div>
                          <div className="text-[11px] text-slate-500">{row.portalDoc.invoiceDate}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">Not in 2B</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div>{row.bookBill ? formatINR(row.bookBill.subtotal) : '—'}</div>
                      <div className="text-[11px] text-slate-500">{row.portalDoc ? formatINR(row.portalDoc.taxableValue) : '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div>
                        {row.bookBill ? formatINR(row.bookBill.totalTax) : '—'} /{' '}
                        <span className="text-indigo-700 dark:text-indigo-400">
                          {row.portalDoc ? formatINR(row.portalDoc.totalTax) : '—'}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-semibold ${
                          Math.abs(row.diffs.totalTaxDiff) <= tolerance
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.diffs.totalTaxDiff < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatSignedINR(row.diffs.totalTaxDiff)}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      {RESOLUTION_LABELS[resolution]}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {row.status === 'missing_in_books' && row.portalDoc && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={bookingKey === row.key}
                            onClick={() => handleRecordMissingBill(row)}
                            title="Create purchase bill from GSTR-2B entry"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            <span>{bookingKey === row.key ? 'Saving...' : 'Record Bill'}</span>
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => openInspect(row)}>
                          Inspect
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    {portalDocs.length === 0 && workspace.purchases.filter((p) => p.kind === 'purchase_bill').length === 0
                      ? 'No purchase bills or GSTR-2B statement loaded yet.'
                      : 'No rows match the selected filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Row Comparison & Resolution Modal */}
      <Modal
        open={Boolean(inspectRow)}
        onOpenChange={(o) => !o && setInspectRow(null)}
        title={
          inspectRow
            ? `Reconciliation Detail — ${inspectRow.vendorName}`
            : 'Reconciliation Detail'
        }
        description={inspectRow ? `${STATUS_META[inspectRow.status].label} · GSTIN: ${inspectRow.vendorGstin}` : undefined}
        maxWidth="max-w-2xl"
      >
        {inspectRow && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300 space-y-1">
              {inspectRow.matchNotes.map((n, i) => (
                <div key={i}>• {n}</div>
              ))}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-4 py-2.5 font-medium">Field</th>
                    <th className="px-4 py-2.5 font-medium text-right">Purchase Register (Books)</th>
                    <th className="px-4 py-2.5 font-medium text-right">GSTR-2B Portal</th>
                    <th className="px-4 py-2.5 font-medium text-right">Variance (2B − Books)</th>
                  </tr>
                </thead>
                <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                  <tr className={TABLE_ROW}>
                    <td className="px-4 py-2 font-sans">Invoice #</td>
                    <td className="px-4 py-2 text-right">{inspectRow.bookBill?.docNumber || '—'}</td>
                    <td className="px-4 py-2 text-right">{inspectRow.portalDoc?.invoiceNumber || '—'}</td>
                    <td className="px-4 py-2 text-right font-sans text-slate-500">
                      {inspectRow.bookBill && inspectRow.portalDoc && inspectRow.bookBill.docNumber !== inspectRow.portalDoc.invoiceNumber
                        ? 'Format differs'
                        : '—'}
                    </td>
                  </tr>
                  <tr className={TABLE_ROW}>
                    <td className="px-4 py-2 font-sans">Invoice Date</td>
                    <td className="px-4 py-2 text-right">{inspectRow.bookBill?.issueDate || '—'}</td>
                    <td className="px-4 py-2 text-right">{inspectRow.portalDoc?.invoiceDate || '—'}</td>
                    <td className="px-4 py-2 text-right font-sans">
                      {inspectRow.diffs.dateDiffDays !== null ? `${inspectRow.diffs.dateDiffDays} day(s)` : '—'}
                    </td>
                  </tr>
                  {[
                    { label: 'Taxable Value', b: inspectRow.bookBill?.subtotal ?? 0, p: inspectRow.portalDoc?.taxableValue ?? 0, d: inspectRow.diffs.taxableDiff },
                    { label: 'IGST', b: inspectRow.bookBill?.igst ?? 0, p: inspectRow.portalDoc?.igst ?? 0, d: inspectRow.diffs.igstDiff },
                    { label: 'CGST', b: inspectRow.bookBill?.cgst ?? 0, p: inspectRow.portalDoc?.cgst ?? 0, d: inspectRow.diffs.cgstDiff },
                    { label: 'SGST / UTGST', b: inspectRow.bookBill?.sgst ?? 0, p: inspectRow.portalDoc?.sgst ?? 0, d: inspectRow.diffs.sgstDiff },
                    { label: 'Total Tax / ITC', b: inspectRow.bookBill?.totalTax ?? 0, p: inspectRow.portalDoc?.totalTax ?? 0, d: inspectRow.diffs.totalTaxDiff },
                    { label: 'Invoice Total', b: inspectRow.bookBill?.grandTotal ?? 0, p: inspectRow.portalDoc?.invoiceValue ?? 0, d: inspectRow.diffs.valueDiff },
                  ].map((item) => (
                    <tr key={item.label} className={TABLE_ROW}>
                      <td className="px-4 py-2 font-sans font-medium">{item.label}</td>
                      <td className="px-4 py-2 text-right">{formatINR(item.b)}</td>
                      <td className="px-4 py-2 text-right">{formatINR(item.p)}</td>
                      <td
                        className={`px-4 py-2 text-right font-semibold ${
                          Math.abs(item.d) <= tolerance
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : item.d < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatSignedINR(item.d)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Resolution Action</label>
                <Select
                  value={draftAction}
                  onChange={(e) => setDraftAction(e.target.value as Gstr2bResolutionAction)}
                  className="mt-1"
                >
                  {Object.entries(RESOLUTION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Auditor Note</label>
                <Input
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="Optional remark or vendor follow-up ref"
                  className="mt-1"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setInspectRow(null)}>
                Cancel
              </Button>
              <Button onClick={saveResolution}>Save Decision</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
