import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Landmark,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { downloadBlob, exportToCsv, exportToExcelXml } from '../lib/export-utils.ts';
import { formatINR } from '../shared/gst.ts';
import {
  buildQuarterlyFormExportJson,
  computeTdsTcsReport,
  getIndianFY,
  getIndianQuarter,
  listAvailableFYs,
  TDS_SECTION_OPTIONS,
  type IndianQuarter,
  type TdsChallanRecord,
  type TdsFormType,
  type TdsMatchStatus,
  type TdsPartySummaryRow,
} from '../shared/tds-tcs.ts';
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

type SubTab = 'ledger' | '26q' | '27q' | 'tcs' | 'challans';

const STATUS_META: Record<TdsMatchStatus, { label: string; className: string }> = {
  matched: { label: 'Matched', className: 'text-emerald-700 dark:text-emerald-400' },
  tcs_collected: { label: 'TCS Collected', className: 'text-indigo-700 dark:text-indigo-400' },
  partial_deduction: { label: 'Short Deduction', className: 'text-amber-700 dark:text-amber-400' },
  excess_deduction: { label: 'Excess Deduction', className: 'text-rose-700 dark:text-rose-400' },
  unmatched_payment: { label: 'Unmatched Pay', className: 'text-rose-700 dark:text-rose-400' },
  pending_payment: { label: 'Pending Pay', className: 'text-slate-600 dark:text-slate-400' },
};

const formatSignedINR = (amount: number): string => {
  if (Math.abs(amount) < 0.01) return '₹0.00';
  return `${amount > 0 ? '+' : '−'}${formatINR(Math.abs(amount))}`;
};

interface StoredTdsState {
  tan: string;
  sectionOverrides: Record<string, string>;
  challans: TdsChallanRecord[];
}

export const TdsTcsReconciliationView: React.FC<{ workspace: WorkspaceData }> = ({ workspace }) => {
  const storageKey = `vf_tds_tcs_org_${workspace.organization.id}`;
  const todayIso = new Date().toISOString().slice(0, 10);
  const currentFy = getIndianFY(todayIso);
  const currentQ = getIndianQuarter(todayIso);

  const [fy, setFy] = useState<string>(currentFy);
  const [quarter, setQuarter] = useState<IndianQuarter | 'ALL'>('ALL');
  const [subTab, setSubTab] = useState<SubTab>('ledger');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'action' | 'matched' | '26Q' | '27Q' | '27EQ'>('all');
  const [search, setSearch] = useState('');

  const [tan, setTan] = useState('');
  const [sectionOverrides, setSectionOverrides] = useState<Record<string, string>>({});
  const [challans, setChallans] = useState<TdsChallanRecord[]>([]);

  const [challanModalOpen, setChallanModalOpen] = useState(false);
  const [challanForm, setChallanForm] = useState({
    fy: currentFy,
    quarter: currentQ as IndianQuarter,
    form: '26Q' as TdsFormType,
    section: '194C',
    bsrCode: '',
    challanNo: '',
    depositDate: todayIso,
    amount: 0,
    notes: '',
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredTdsState>;
        if (typeof parsed.tan === 'string') setTan(parsed.tan);
        if (parsed.sectionOverrides && typeof parsed.sectionOverrides === 'object') {
          setSectionOverrides(parsed.sectionOverrides);
        }
        if (Array.isArray(parsed.challans)) setChallans(parsed.challans);
      }
    } catch {
      // Ignore corrupt cache
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      const payload: StoredTdsState = { tan, sectionOverrides, challans };
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Storage full fallback
    }
  }, [storageKey, tan, sectionOverrides, challans]);

  const availableFYs = useMemo(
    () => listAvailableFYs(workspace.invoices, workspace.payments, challans),
    [workspace.invoices, workspace.payments, challans],
  );

  const report = useMemo(
    () =>
      computeTdsTcsReport({
        invoices: workspace.invoices,
        payments: workspace.payments,
        parties: workspace.parties,
        fy,
        quarter,
        sectionOverrides,
        challans,
      }),
    [workspace.invoices, workspace.payments, workspace.parties, fy, quarter, sectionOverrides, challans],
  );

  const filteredLedgerRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.rows.filter((r) => {
      if (ledgerFilter === 'action') {
        if (!['partial_deduction', 'excess_deduction', 'unmatched_payment', 'pending_payment'].includes(r.status)) {
          return false;
        }
      } else if (ledgerFilter === 'matched') {
        if (r.status !== 'matched' && r.status !== 'tcs_collected') return false;
      } else if (ledgerFilter !== 'all' && r.form !== ledgerFilter) {
        return false;
      }

      if (!q) return true;
      return (
        r.partyName.toLowerCase().includes(q) ||
        r.partyPan.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q) ||
        r.paymentNumbers.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [report.rows, ledgerFilter, search]);

  const periodChallans = useMemo(
    () =>
      challans
        .filter((c) => (fy === 'ALL' || c.fy === fy) && (quarter === 'ALL' || c.quarter === quarter))
        .sort((a, b) => b.depositDate.localeCompare(a.depositDate)),
    [challans, fy, quarter],
  );

  const handleSaveChallan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!challanForm.challanNo.trim() || challanForm.amount <= 0) {
      toast.error('Enter a valid Challan number and amount greater than 0.');
      return;
    }
    const entry: TdsChallanRecord = {
      id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fy: challanForm.fy,
      quarter: challanForm.quarter,
      form: challanForm.form,
      section: challanForm.section,
      bsrCode: challanForm.bsrCode.trim(),
      challanNo: challanForm.challanNo.trim(),
      depositDate: challanForm.depositDate,
      amount: Math.round(challanForm.amount * 100) / 100,
      notes: challanForm.notes.trim(),
    };
    setChallans((prev) => [entry, ...prev]);
    setChallanModalOpen(false);
    setChallanForm((prev) => ({ ...prev, bsrCode: '', challanNo: '', amount: 0, notes: '' }));
    toast.success(`Recorded Challan ${entry.challanNo} for Form ${entry.form}`);
  };

  const deleteChallan = (id: string) => {
    setChallans((prev) => prev.filter((c) => c.id !== id));
    toast.success('Challan removed');
  };

  const exportFormCsv = (form: TdsFormType) => {
    const subset =
      form === '26Q' ? report.form26QRows : form === '27Q' ? report.form27QRows : report.tcsRows;
    const tag = `${fy}_${quarter}`.replace(/\s+/g, '');
    exportToCsv(
      `Form_${form}_Summary_${tan || workspace.organization.slug}_${tag}.csv`,
      [
        'Form',
        'FY',
        'Quarter',
        'Section',
        'Deductee / Party',
        'PAN',
        'PAN Status',
        'GSTIN',
        'Date',
        'Invoice #',
        'Payment #',
        'Currency',
        'Gross Amount',
        'Rate (%)',
        'Expected TDS/TCS',
        'Deducted/Collected',
        'Variance',
        'Status',
      ],
      subset.map((r) => [
        `Form ${r.form}`,
        r.fy,
        r.quarter,
        r.section,
        r.partyName,
        r.partyPan || 'MISSING',
        r.panStatus.toUpperCase(),
        r.partyGstin,
        r.date,
        r.invoiceNumber,
        r.paymentNumbers.join('; '),
        r.currency,
        r.taxableValue,
        r.ratePercent,
        r.expectedAmount,
        r.deductedAmount,
        r.variance,
        STATUS_META[r.status].label,
      ]),
    );
    toast.success(`Downloaded Form ${form} summary CSV (${subset.length} row${subset.length === 1 ? '' : 's'})`);
  };

  const exportFormExcel = (form: TdsFormType) => {
    const schedule =
      form === '26Q'
        ? report.partySummary26Q
        : form === '27Q'
          ? report.partySummary27Q
          : report.partySummaryTcs;
    const tag = `${fy}_${quarter}`.replace(/\s+/g, '');
    exportToExcelXml(
      `Form_${form}_Summary_${tan || workspace.organization.slug}_${tag}.xls`,
      `Form ${form}`,
      ['Section', 'Deductee / Party', 'PAN', 'PAN Status', 'Docs', 'Gross Amount', 'Expected', 'Deducted / Collected', 'Variance'],
      schedule.map((p) => [
        p.section,
        p.partyName,
        p.pan || 'MISSING',
        p.panStatus.toUpperCase(),
        p.docCount,
        p.grossAmount,
        p.expectedAmount,
        p.deductedAmount,
        p.variance,
      ]),
    );
    toast.success(`Downloaded Form ${form} summary Excel`);
  };

  const exportFormJson = (form: TdsFormType) => {
    const payload = buildQuarterlyFormExportJson({
      org: workspace.organization,
      tan,
      form,
      report,
      challans,
    });
    const tag = `${fy}_${quarter}`.replace(/\s+/g, '');
    downloadBlob(
      `Form_${form}_Summary_${tan || workspace.organization.slug}_${tag}.json`,
      JSON.stringify(payload, null, 2),
      'application/json',
    );
    toast.success(`Downloaded Form ${form} quarterly JSON summary`);
  };

  const renderFormSchedule = (form: TdsFormType, partyRows: TdsPartySummaryRow[], subtitle: string) => {
    const secRows = report.sectionSummary.filter((s) => s.form === form);
    const dueDate =
      form === '26Q'
        ? report.dueDates.form26Q
        : form === '27Q'
          ? report.dueDates.form27Q
          : report.dueDates.form27EQ;

    return (
      <div className="space-y-4">
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Form {form} Quarterly Return Summary ({fy} · {quarter === 'ALL' ? 'All Quarters' : quarter})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {subtitle} · Filing due date: <span className="font-semibold text-slate-700 dark:text-slate-200">{dueDate}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => exportFormCsv(form)}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>{form} CSV</span>
              </Button>
              <Button size="sm" variant="outline" onClick={() => exportFormExcel(form)}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>{form} Excel</span>
              </Button>
              <Button size="sm" onClick={() => exportFormJson(form)}>
                <Download className="h-3.5 w-3.5" />
                <span>{form} JSON</span>
              </Button>
            </div>
          </div>
        </Card>

        {/* Section-wise Summary */}
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800">
            Section-wise Summary (Form {form})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-2.5 font-medium">Section</th>
                  <th className="px-4 py-2.5 font-medium text-right">Records</th>
                  <th className="px-4 py-2.5 font-medium text-right">Gross Value</th>
                  <th className="px-4 py-2.5 font-medium text-right">Expected</th>
                  <th className="px-4 py-2.5 font-medium text-right">Deducted / Coll.</th>
                  <th className="px-4 py-2.5 font-medium text-right">Deposited</th>
                  <th className="px-5 py-2.5 font-medium text-right">Pending Deposit</th>
                </tr>
              </thead>
              <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                {secRows.map((s) => (
                  <tr key={`${s.form}-${s.section}`} className={TABLE_ROW}>
                    <td className="px-5 py-2.5 font-semibold text-slate-900 dark:text-white">{s.section}</td>
                    <td className="px-4 py-2.5 text-right">{s.count}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(s.grossAmount)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(s.expectedAmount)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-indigo-700 dark:text-indigo-400">
                      {formatINR(s.deductedAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-emerald-700 dark:text-emerald-400">
                      {formatINR(s.depositedAmount)}
                    </td>
                    <td className="px-5 py-2.5 text-right font-semibold text-rose-600 dark:text-rose-400">
                      {formatINR(s.pendingDeposit)}
                    </td>
                  </tr>
                ))}
                {secRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center font-sans text-slate-500 dark:text-slate-400">
                      No Form {form} entries found for the selected FY and quarter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Deductee / Party Schedule */}
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800">
            Deductee / Party-wise Schedule (Form {form})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-2.5 font-medium">Deductee / Party</th>
                  <th className="px-4 py-2.5 font-medium">PAN</th>
                  <th className="px-4 py-2.5 font-medium">Section</th>
                  <th className="px-4 py-2.5 font-medium text-right">Docs</th>
                  <th className="px-4 py-2.5 font-medium text-right">Gross Amount</th>
                  <th className="px-4 py-2.5 font-medium text-right">Expected</th>
                  <th className="px-4 py-2.5 font-medium text-right">Deducted / Coll.</th>
                  <th className="px-5 py-2.5 font-medium text-right">Variance</th>
                </tr>
              </thead>
              <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                {partyRows.map((p) => (
                  <tr key={`${p.partyId}-${p.section}`} className={TABLE_ROW}>
                    <td className="px-5 py-2.5 font-sans font-medium text-slate-900 dark:text-white">
                      {p.partyName}
                    </td>
                    <td className="px-4 py-2.5">
                      {p.panStatus === 'valid' ? (
                        <span className="text-slate-700 dark:text-slate-300">{p.pan}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-sans text-rose-600 dark:text-rose-400 font-medium">
                          <AlertTriangle className="h-3 w-3" />
                          {p.pan || 'Missing PAN'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-semibold">{p.section}</td>
                    <td className="px-4 py-2.5 text-right">{p.docCount}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(p.grossAmount)}</td>
                    <td className="px-4 py-2.5 text-right">{formatINR(p.expectedAmount)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatINR(p.deductedAmount)}</td>
                    <td
                      className={`px-5 py-2.5 text-right font-semibold ${
                        Math.abs(p.variance) <= 1
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {formatSignedINR(p.variance)}
                    </td>
                  </tr>
                ))}
                {partyRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center font-sans text-slate-500 dark:text-slate-400">
                      No deductee records for Form {form} in this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Controls & Statutory TAN / Period Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
              <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>TDS / TCS Reconciliation &amp; Quarterly Form 26Q / 27Q</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Reconcile invoice TDS/TCS against settled payment deductions, validate PANs, track challan deposits, and export quarterly return summaries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Deductor TAN"
              value={tan}
              maxLength={10}
              onChange={(e) => setTan(e.target.value.toUpperCase())}
              placeholder="TAN (e.g. BLRA12345B)"
              className="h-8 w-40 font-mono text-xs uppercase"
            />
            <Select
              aria-label="Financial Year"
              value={fy}
              onChange={(e) => setFy(e.target.value)}
              className="h-8 w-32 py-1 text-xs"
            >
              <option value="ALL">All FYs</option>
              {availableFYs.map((f) => (
                <option key={f} value={f}>
                  FY {f}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Quarter"
              value={quarter}
              onChange={(e) => setQuarter(e.target.value as IndianQuarter | 'ALL')}
              className="h-8 w-36 py-1 text-xs"
            >
              <option value="ALL">All Quarters</option>
              <option value="Q1">Q1 (Apr–Jun)</option>
              <option value="Q2">Q2 (Jul–Sep)</option>
              <option value="Q3">Q3 (Oct–Dec)</option>
              <option value="Q4">Q4 (Jan–Mar)</option>
            </Select>
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportFormCsv('26Q')}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export 26Q</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportFormCsv('27Q')}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export 27Q</span>
            </Button>
            <Button size="sm" onClick={() => setChallanModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span>Record Challan</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Invoice TDS Expected</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
            {formatINR(report.summary.totalTdsExpected)}
          </div>
          <div className="text-[11px] text-slate-500">
            26Q: {formatINR(report.summary.form26QTds)} · 27Q: {formatINR(report.summary.form27QTds)}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">TDS Deducted (Payments)</div>
          <div className="mt-1 font-mono text-lg font-bold text-indigo-700 dark:text-indigo-400">
            {formatINR(report.summary.totalTdsDeducted)}
          </div>
          <div className="text-[11px] text-slate-500">
            Variance: <span className={Math.abs(report.summary.totalTdsVariance) <= 1 ? 'text-emerald-600' : 'text-amber-600'}>{formatSignedINR(report.summary.totalTdsVariance)}</span>
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">TCS Collected (27EQ)</div>
          <div className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
            {formatINR(report.summary.totalTcsCollected)}
          </div>
          <div className="text-[11px] text-slate-500">{report.tcsRows.length} invoice(s)</div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Challan Deposited</div>
          <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
            {formatINR(report.summary.totalDeposited)}
          </div>
          <div className="text-[11px] text-rose-600 dark:text-rose-400">
            Pending: {formatINR(report.summary.pendingDeposit)}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Compliance Alerts</div>
          <div className="mt-1 font-mono text-lg font-bold text-amber-700 dark:text-amber-400">
            {report.summary.panIssueCount + report.summary.actionCount}
          </div>
          <div className="text-[11px] text-slate-500">
            {report.summary.panIssueCount} PAN issue · {report.summary.actionCount} recon
          </div>
        </Card>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { id: 'ledger', label: `Reconciliation Ledger (${report.rows.length})` },
            { id: '26q', label: `Form 26Q (${report.form26QRows.length})` },
            { id: '27q', label: `Form 27Q (${report.form27QRows.length})` },
            { id: 'tcs', label: `TCS / 27EQ (${report.tcsRows.length})` },
            { id: 'challans', label: `Challans (${periodChallans.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as SubTab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                subTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          Due Dates · <span className="font-medium text-slate-700 dark:text-slate-300">26Q/27Q:</span> {report.dueDates.form26Q} ·{' '}
          <span className="font-medium text-slate-700 dark:text-slate-300">27EQ:</span> {report.dueDates.form27EQ}
        </div>
      </div>

      {/* LEDGER SUB-TAB */}
      {subTab === 'ledger' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1">
              {(['all', 'action', 'matched', '26Q', '27Q', '27EQ'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLedgerFilter(f)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                    ledgerFilter === f
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'action' ? 'Action Req.' : f === 'matched' ? 'Matched' : `Form ${f}`}
                </button>
              ))}
            </div>
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party / PAN / invoice..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Form / Section</th>
                  <th className="px-4 py-3 font-medium">Party &amp; PAN</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Invoice / Payment</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Gross Base</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Expected</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Deducted / Coll.</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Variance</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {filteredLedgerRows.map((row) => {
                  const meta = STATUS_META[row.status];
                  return (
                    <tr key={row.key} className={TABLE_ROW}>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 font-semibold ${meta.className}`}>
                          {row.status === 'matched' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : row.status === 'tcs_collected' ? null : (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          )}
                          {meta.label}
                        </span>
                        <div className="text-[10px] text-slate-400">
                          {row.fy} · {row.quarter}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          Form {row.form}
                        </div>
                        <select
                          aria-label={`Section code for ${row.invoiceNumber}`}
                          value={row.section}
                          onChange={(e) =>
                            setSectionOverrides((prev) => ({
                              ...prev,
                              [row.key]: e.target.value,
                            }))
                          }
                          className="mt-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          {TDS_SECTION_OPTIONS.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{row.partyName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {row.panStatus === 'valid' ? (
                            row.partyPan
                          ) : (
                            <span className="text-rose-600 dark:text-rose-400 font-sans font-medium">
                              {row.partyPan || 'PAN Missing'} (206AA)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                          {row.invoiceNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.date}
                          {row.paymentNumbers.length > 0 ? ` · ${row.paymentNumbers.join(', ')}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{formatINR(row.taxableValue)}</div>
                        <div className="text-[10px] text-slate-400">{row.ratePercent}%</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatINR(row.expectedAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-indigo-700 dark:text-indigo-400">
                        {formatINR(row.deductedAmount)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          Math.abs(row.variance) <= 1
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : row.variance < 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedINR(row.variance)}
                      </td>
                    </tr>
                  );
                })}
                {filteredLedgerRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No invoices with TDS/TCS or payments with TDS deducted found in this FY/quarter. Add TDS or TCS rates in the Invoice Editor or record TDS on a payment to reconcile here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* FORM 26Q SUMMARY */}
      {subTab === '26q' &&
        renderFormSchedule(
          '26Q',
          report.partySummary26Q,
          'Quarterly statement for resident deductees (domestic invoices & payments)',
        )}

      {/* FORM 27Q SUMMARY */}
      {subTab === '27q' &&
        renderFormSchedule(
          '27Q',
          report.partySummary27Q,
          'Quarterly statement for non-resident / foreign currency & export supplies',
        )}

      {/* TCS / FORM 27EQ SUMMARY */}
      {subTab === 'tcs' &&
        renderFormSchedule(
          '27EQ',
          report.partySummaryTcs,
          'Quarterly statement for Tax Collected at Source (Sec 206C / 206C(1H))',
        )}

      {/* CHALLAN TRACKER */}
      {subTab === 'challans' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                TDS / TCS Challan Deposits (Challan 281 Tracker)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Log BSR code, challan serial number, and deposit date to reconcile deducted tax against government remittances.
              </p>
            </div>
            <Button size="sm" onClick={() => setChallanModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Challan Deposit</span>
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium">Deposit Date</th>
                  <th className="px-4 py-3 font-medium">Form / Section</th>
                  <th className="px-4 py-3 font-medium">FY / Quarter</th>
                  <th className="px-4 py-3 font-medium">BSR Code</th>
                  <th className="px-4 py-3 font-medium">Challan #</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                {periodChallans.map((c) => (
                  <tr key={c.id} className={TABLE_ROW}>
                    <td className="px-5 py-3">{c.depositDate}</td>
                    <td className="px-4 py-3 font-semibold">
                      Form {c.form} · {c.section}
                    </td>
                    <td className="px-4 py-3">
                      {c.fy} · {c.quarter}
                    </td>
                    <td className="px-4 py-3">{c.bsrCode || '—'}</td>
                    <td className="px-4 py-3 font-semibold">{c.challanNo}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatINR(c.amount)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button size="sm" variant="ghost" onClick={() => deleteChallan(c.id)} title="Remove challan">
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {periodChallans.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center font-sans text-slate-500 dark:text-slate-400">
                      No challan deposits logged for this period yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Record Challan Modal */}
      <Modal
        open={challanModalOpen}
        onOpenChange={setChallanModalOpen}
        title="Record TDS / TCS Challan Deposit"
        description="Track Challan 281 remittances against your quarterly Form 26Q, 27Q, or 27EQ liability."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveChallan} className="space-y-3.5">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Financial Year</label>
              <Select
                value={challanForm.fy}
                onChange={(e) => setChallanForm({ ...challanForm, fy: e.target.value })}
                className="mt-1"
              >
                {availableFYs.map((f) => (
                  <option key={f} value={f}>
                    FY {f}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Quarter</label>
              <Select
                value={challanForm.quarter}
                onChange={(e) => setChallanForm({ ...challanForm, quarter: e.target.value as IndianQuarter })}
                className="mt-1"
              >
                <option value="Q1">Q1 (Apr–Jun)</option>
                <option value="Q2">Q2 (Jul–Sep)</option>
                <option value="Q3">Q3 (Oct–Dec)</option>
                <option value="Q4">Q4 (Jan–Mar)</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Form</label>
              <Select
                value={challanForm.form}
                onChange={(e) => {
                  const nextForm = e.target.value as TdsFormType;
                  setChallanForm({
                    ...challanForm,
                    form: nextForm,
                    section: nextForm === '27Q' ? '195' : nextForm === '27EQ' ? '206C(1H)' : '194C',
                  });
                }}
                className="mt-1"
              >
                <option value="26Q">Form 26Q</option>
                <option value="27Q">Form 27Q</option>
                <option value="27EQ">Form 27EQ (TCS)</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Section</label>
              <Select
                value={challanForm.section}
                onChange={(e) => setChallanForm({ ...challanForm, section: e.target.value })}
                className="mt-1"
              >
                {TDS_SECTION_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Deposit Date</label>
              <Input
                type="date"
                required
                value={challanForm.depositDate}
                onChange={(e) => setChallanForm({ ...challanForm, depositDate: e.target.value })}
                className="mt-1"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">BSR Code (7 digits)</label>
              <Input
                value={challanForm.bsrCode}
                maxLength={7}
                placeholder="0210001"
                onChange={(e) => setChallanForm({ ...challanForm, bsrCode: e.target.value })}
                className="mt-1 font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Challan Serial #</label>
              <Input
                required
                value={challanForm.challanNo}
                placeholder="00452"
                onChange={(e) => setChallanForm({ ...challanForm, challanNo: e.target.value })}
                className="mt-1 font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Amount (INR)</label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={challanForm.amount || ''}
                onChange={(e) => setChallanForm({ ...challanForm, amount: Number(e.target.value) })}
                className="mt-1 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Notes (Optional)</label>
            <Input
              value={challanForm.notes}
              onChange={(e) => setChallanForm({ ...challanForm, notes: e.target.value })}
              placeholder="e.g. Paid via HDFC Netbanking"
              className="mt-1"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setChallanModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Challan</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
