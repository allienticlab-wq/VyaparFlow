import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileSpreadsheet,
  Printer,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { downloadBlob, exportToCsv, exportToExcelXml } from '../lib/export-utils.ts';
import { formatINR } from '../shared/gst.ts';
import type { Gstr3bResult, ItcHeads, TaxHeads } from '../shared/gstr3b.ts';
import { Button, Card, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

function sumTaxRow(row: TaxHeads): number {
  return Math.round((row.iamt + row.camt + row.samt + row.csamt) * 100) / 100;
}

function sumItcRow(row: ItcHeads): number {
  return Math.round((row.iamt + row.camt + row.samt + row.csamt) * 100) / 100;
}

export const Gstr3bReportPanel: React.FC<{ report: Gstr3bResult }> = ({ report }) => {
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const safeGstin = report.gstin || 'UNREGISTERED';
  const fileSuffix = report.selectedPeriod === 'all' ? 'ALL' : report.fp;
  const formattedJson = JSON.stringify(report.filingJson, null, 2);

  const buildTabularRows = (): Array<Array<string | number>> => {
    const t31 = report.table31;
    const t4 = report.table4;
    const t5 = report.table5;
    const rows: Array<Array<string | number>> = [
      ['TABLE 3.1', 'Nature of Supplies', 'Taxable Value', 'IGST', 'CGST', 'SGST/UTGST', 'Cess'],
      ['3.1(a)', 'Outward taxable supplies (other than zero-rated, nil, exempt) — net of CN/DN', t31.osup_det.txval, t31.osup_det.iamt, t31.osup_det.camt, t31.osup_det.samt, t31.osup_det.csamt],
      ['3.1(b)', 'Outward taxable supplies (zero-rated — Exports & SEZ)', t31.osup_zero.txval, t31.osup_zero.iamt, t31.osup_zero.camt, t31.osup_zero.samt, t31.osup_zero.csamt],
      ['3.1(c)', 'Other outward supplies (Nil-rated, exempted, composition)', t31.osup_nil_exmp.txval, 0, 0, 0, 0],
      ['3.1(d)', 'Inward supplies (liable to reverse charge — Cash only)', t31.isup_rev.txval, t31.isup_rev.iamt, t31.isup_rev.camt, t31.isup_rev.samt, t31.isup_rev.csamt],
      ['3.1(e)', 'Non-GST outward supplies', t31.osup_nongst.txval, 0, 0, 0, 0],
      ['TOTAL', 'Total Outward & RCM Liability (3.1)', t31.total.txval, t31.total.iamt, t31.total.camt, t31.total.samt, t31.total.csamt],
      ['', '', '', '', '', '', ''],
      ['TABLE 4', 'Eligible Input Tax Credit (ITC)', '', 'IGST', 'CGST', 'SGST/UTGST', 'Cess'],
      ['4(A)(3)', 'Inward supplies liable to reverse charge', '', t4.inwardRcm.iamt, t4.inwardRcm.camt, t4.inwardRcm.samt, t4.inwardRcm.csamt],
      ['4(A)(5)', 'All other ITC (Eligible purchase bills & GST expenses)', '', t4.allOtherItc.iamt, t4.allOtherItc.camt, t4.allOtherItc.samt, t4.allOtherItc.csamt],
      ['4(B)', 'ITC Reversed (Rule 42/43 & others)', '', t4.reversedRule42_43.iamt + t4.reversedOthers.iamt, t4.reversedRule42_43.camt + t4.reversedOthers.camt, t4.reversedRule42_43.samt + t4.reversedOthers.samt, t4.reversedRule42_43.csamt + t4.reversedOthers.csamt],
      ['4(C)', 'Net ITC Available (A - B)', '', t4.netItc.iamt, t4.netItc.camt, t4.netItc.samt, t4.netItc.csamt],
      ['4(D)(2)', 'Ineligible ITC (Unregistered / Marked Ineligible)', '', t4.ineligibleOthers.iamt, t4.ineligibleOthers.camt, t4.ineligibleOthers.samt, t4.ineligibleOthers.csamt],
      ['', '', '', '', '', '', ''],
      ['TABLE 5', 'Exempt, Nil-rated & Non-GST Inward Supplies', 'Inter-State', 'Intra-State', '', '', ''],
      ['5(a)', 'Composition, Exempt & Nil-rated inward supplies', t5.interStateExempt, t5.intraStateExempt, '', '', ''],
      ['5(b)', 'Non-GST inward supplies', t5.interStateNonGst, t5.intraStateNonGst, '', '', ''],
      ['', '', '', '', '', '', ''],
      ['TABLE 6.1', 'Payment of Tax (Rule 88A Set-Off)', 'Forward Tax', 'RCM Cash', 'ITC Utilized', 'Total Cash Payable', 'Closing ITC'],
      ...report.table61.rows.map((r) => [
        r.head,
        'Tax Ledger',
        r.taxPayable,
        r.rcmPayableCash,
        r.totalItcUtilized,
        r.totalCashPayable,
        r.closingItcBalance,
      ]),
    ];

    if (report.table32.unreg_details.length > 0) {
      rows.push(['', '', '', '', '', '', '']);
      rows.push(['TABLE 3.2', 'Inter-State Supplies to Unregistered Persons', 'POS Code', 'State', 'Taxable Value', 'IGST', '']);
      for (const r of report.table32.unreg_details) {
        rows.push(['3.2', 'Unregistered B2C Inter-State', r.pos, r.stateName, r.txval, r.iamt, '']);
      }
    }
    return rows;
  };

  const handleExportJson = () => {
    downloadBlob(`GSTR3B_${safeGstin}_${fileSuffix}.json`, formattedJson, 'application/json');
    toast.success(`Downloaded GSTR3B_${safeGstin}_${fileSuffix}.json`);
  };

  const handleExportCsv = () => {
    exportToCsv(
      `GSTR3B_${safeGstin}_${fileSuffix}.csv`,
      ['Section', 'Description', 'Col 1', 'Col 2', 'Col 3', 'Col 4', 'Col 5'],
      buildTabularRows(),
    );
    toast.success(`Downloaded GSTR3B_${safeGstin}_${fileSuffix}.csv`);
  };

  const handleExportExcel = () => {
    exportToExcelXml(
      `GSTR3B_${safeGstin}_${fileSuffix}.xls`,
      `GSTR-3B ${fileSuffix}`,
      ['Section', 'Description', 'Col 1', 'Col 2', 'Col 3', 'Col 4', 'Col 5'],
      buildTabularRows(),
    );
    toast.success(`Downloaded GSTR3B_${safeGstin}_${fileSuffix}.xls`);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      toast.success('GSTN GSTR-3B JSON copied to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Clipboard access unavailable. Use the JSON download button.');
    }
  };

  const t31Rows: Array<{ code: string; label: string; hint?: string; data: TaxHeads }> = [
    {
      code: '3.1(a)',
      label: 'Outward taxable supplies (other than zero-rated, nil-rated and exempted)',
      hint: `Net of ${report.summary.creditNoteCount} credit note(s) & ${report.summary.debitNoteCount} debit note(s)`,
      data: report.table31.osup_det,
    },
    {
      code: '3.1(b)',
      label: 'Outward taxable supplies (zero-rated — Exports & SEZ)',
      data: report.table31.osup_zero,
    },
    {
      code: '3.1(c)',
      label: 'Other outward supplies (Nil-rated, exempted & composition)',
      data: report.table31.osup_nil_exmp,
    },
    {
      code: '3.1(d)',
      label: 'Inward supplies (liable to reverse charge)',
      hint: 'Mandatory cash ledger payment — cannot be offset with ITC',
      data: report.table31.isup_rev,
    },
    {
      code: '3.1(e)',
      label: 'Non-GST outward supplies',
      data: report.table31.osup_nongst,
    },
  ];

  const t4Rows: Array<{ code: string; label: string; data: ItcHeads; tone?: 'net' | 'ineligible' | 'normal' }> = [
    { code: '4(A)(1)', label: 'Import of goods', data: report.table4.importGoods },
    { code: '4(A)(2)', label: 'Import of services', data: report.table4.importServices },
    { code: '4(A)(3)', label: 'Inward supplies liable to reverse charge (from 3.1(d))', data: report.table4.inwardRcm },
    { code: '4(A)(4)', label: 'Inward supplies from ISD', data: report.table4.inwardIsd },
    {
      code: '4(A)(5)',
      label: `All other ITC (${report.summary.eligiblePurchaseCount} eligible bill(s) + ${report.summary.expenseItcCount} GST expense(s))`,
      data: report.table4.allOtherItc,
    },
    { code: '4(B)(1)', label: 'ITC Reversed — Rules 42 & 43', data: report.table4.reversedRule42_43 },
    { code: '4(B)(2)', label: 'ITC Reversed — Others', data: report.table4.reversedOthers },
    { code: '4(C)', label: 'Net ITC Available (4A − 4B)', data: report.table4.netItc, tone: 'net' },
    { code: '4(D)(1)', label: 'Ineligible ITC — Section 17(5)', data: report.table4.ineligibleSec17_5, tone: 'ineligible' },
    {
      code: '4(D)(2)',
      label: `Ineligible ITC — Others (${report.summary.ineligiblePurchaseCount} unregistered / ineligible bill(s))`,
      data: report.table4.ineligibleOthers,
      tone: 'ineligible',
    },
  ];

  const warningCount = report.checklist.filter((c) => c.status === 'warning').length;

  return (
    <div className="space-y-5">
      {/* Return Header & Filing Exports */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Form GSTR-3B — Monthly Return Summary
              </h2>
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                FP {report.fp}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
              <span>
                <strong className="font-medium text-slate-800 dark:text-slate-200">{report.legalName}</strong>
              </span>
              <span className="font-mono">
                GSTIN: <strong className="text-slate-800 dark:text-slate-200">{report.gstin || 'Not Set'}</strong>
              </span>
              <span>
                Period: <strong className="text-slate-800 dark:text-slate-200">{report.periodLabel}</strong>
              </span>
              {report.dueDate && (
                <span>
                  Filing Due: <strong className="font-mono text-slate-800 dark:text-slate-200">{report.dueDate}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <Button size="sm" variant="primary" onClick={handleExportJson}>
              <Download className="h-3.5 w-3.5" />
              <span>GSTR-3B JSON</span>
            </Button>
            <Button size="sm" variant="outline" onClick={handleExportExcel}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>3B Excel</span>
            </Button>
            <Button size="sm" variant="outline" onClick={handleExportCsv}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>3B CSV</span>
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <Card className="p-4 flex flex-col justify-between min-h-[108px]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Net Outward Tax (3.1)</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white">
            {formatINR(report.summary.totalOutputTax)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {report.summary.invoiceCount} active invoice(s) · RCM {formatINR(report.summary.rcmTaxPayable)}
          </div>
        </Card>

        <Card className="p-4 flex flex-col justify-between min-h-[108px]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Eligible Net ITC (4C)</div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {formatINR(report.summary.eligibleItc)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Ineligible excluded: {formatINR(report.summary.ineligibleItc)}
          </div>
        </Card>

        <Card className="p-4 flex flex-col justify-between min-h-[108px]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ITC Utilized (Rule 88A)</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white">
            {formatINR(report.summary.totalItcUtilized)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Carry-forward credit: {formatINR(report.summary.carryForwardItc)}
          </div>
        </Card>

        <Card className="p-4 flex flex-col justify-between min-h-[108px] border-indigo-200 bg-indigo-50/50 dark:border-indigo-900 dark:bg-indigo-950/30">
          <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            Net Cash Payable (6.1)
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-indigo-700 dark:text-indigo-300">
            {formatINR(report.summary.netGstPayable)}
          </div>
          <div className="mt-1 text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
            {report.summary.rcmTaxPayable > 0 ? 'Includes mandatory RCM cash' : 'Electronic Cash Ledger challan'}
          </div>
        </Card>
      </div>

      {/* Pre-Filing Compliance Readiness */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Pre-Filing Readiness Checks
          </h3>
          <span
            className={`text-xs font-medium ${
              warningCount === 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {warningCount === 0 ? 'All checks passed' : `${warningCount} item(s) to review before filing`}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {report.checklist.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
            >
              {item.status === 'pass' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{item.label}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-400">{item.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Table 3.1 — Outward Supplies & RCM */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Table 3.1 — Outward Supplies &amp; Inward Supplies Liable to Reverse Charge
          </h3>
          {(report.summary.creditNoteTaxAdjustment > 0 || report.summary.debitNoteTaxAdjustment > 0) && (
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              CN adj: −{formatINR(report.summary.creditNoteTaxAdjustment)} · DN adj: +{formatINR(report.summary.debitNoteTaxAdjustment)}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-5 py-3 font-medium whitespace-nowrap">Ref</th>
                <th className="px-5 py-3 font-medium">Nature of Supplies</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Total Taxable Value</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Integrated Tax</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Central Tax</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">State/UT Tax</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Cess</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {t31Rows.map((row) => (
                <tr key={row.code} className={TABLE_ROW}>
                  <td className="px-5 py-3 font-mono font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {row.code}
                  </td>
                  <td className="px-5 py-3 text-slate-800 dark:text-slate-200">
                    <div>{row.label}</div>
                    {row.hint && (
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{row.hint}</div>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.txval)}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.iamt)}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.camt)}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.samt)}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.csamt)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold text-slate-900 dark:bg-slate-800/60 dark:text-white">
                <td className="px-5 py-3 font-mono whitespace-nowrap">Total</td>
                <td className="px-5 py-3">
                  Total Tax Liability (Tax Sum: {formatINR(sumTaxRow(report.table31.total))})
                </td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table31.total.txval)}</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table31.total.iamt)}</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table31.total.camt)}</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table31.total.samt)}</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table31.total.csamt)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Table 3.2 — Inter-State Unregistered Supplies */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Table 3.2 — Inter-State Supplies to Unregistered Persons (Place of Supply)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-5 py-3 font-medium whitespace-nowrap">POS Code</th>
                <th className="px-5 py-3 font-medium">State / Territory</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Total Taxable Value</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Amount of Integrated Tax</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {report.table32.unreg_details.map((row) => (
                <tr key={row.pos} className={TABLE_ROW}>
                  <td className="px-5 py-3 font-mono font-semibold whitespace-nowrap">{row.pos}</td>
                  <td className="px-5 py-3 text-slate-800 dark:text-slate-200">{row.stateName}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.txval)}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.iamt)}</td>
                </tr>
              ))}
              {report.table32.unreg_details.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No inter-state B2C (unregistered) supplies recorded in this period.
                  </td>
                </tr>
              ) : (
                <tr className="bg-slate-50 font-semibold text-slate-900 dark:bg-slate-800/60 dark:text-white">
                  <td colSpan={2} className="px-5 py-3">Total Inter-State Unregistered Supplies</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table32.totalTxval)}</td>
                  <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table32.totalIamt)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Table 4 — Eligible Input Tax Credit */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Table 4 — Eligible Input Tax Credit (ITC)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-5 py-3 font-medium whitespace-nowrap">Ref</th>
                <th className="px-5 py-3 font-medium">Details</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Integrated Tax</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Central Tax</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">State/UT Tax</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Cess</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Total</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {t4Rows.map((row) => {
                const rowClass =
                  row.tone === 'net'
                    ? 'bg-emerald-50/70 font-semibold text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : row.tone === 'ineligible'
                      ? 'bg-amber-50/40 text-amber-900 dark:bg-amber-950/20 dark:text-amber-200'
                      : TABLE_ROW;
                return (
                  <tr key={row.code} className={rowClass}>
                    <td className="px-5 py-3 font-mono font-semibold whitespace-nowrap">{row.code}</td>
                    <td className="px-5 py-3">{row.label}</td>
                    <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.iamt)}</td>
                    <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.camt)}</td>
                    <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.samt)}</td>
                    <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(row.data.csamt)}</td>
                    <td className="px-5 py-3 text-right font-mono font-semibold whitespace-nowrap">
                      {formatINR(sumItcRow(row.data))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Table 5 — Exempt / Nil / Non-GST Inward Supplies */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Table 5 — Values of Exempt, Nil-Rated and Non-GST Inward Supplies
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-5 py-3 font-medium">Nature of Supplies</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Inter-State Supplies</th>
                <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Intra-State Supplies</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-3 text-slate-800 dark:text-slate-200">
                  From a supplier under composition scheme, Exempt and Nil-rated supply
                </td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table5.interStateExempt)}</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table5.intraStateExempt)}</td>
              </tr>
              <tr className={TABLE_ROW}>
                <td className="px-5 py-3 text-slate-800 dark:text-slate-200">Non-GST supply</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table5.interStateNonGst)}</td>
                <td className="px-5 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table5.intraStateNonGst)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Table 6.1 — Payment of Tax & Electronic Credit Ledger Set-Off */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Table 6.1 — Payment of Tax &amp; Electronic Credit Ledger Set-Off (Rule 88A)
          </h3>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            IGST credit is utilized first against IGST, CGST, and SGST/UTGST; CGST and SGST/UTGST cannot cross-utilize each other; RCM is settled strictly in cash.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Description</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Tax Payable</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Paid via IGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Paid via CGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Paid via SGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Paid via Cess</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">RCM Cash</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Net Cash Payable</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Carry-Fwd ITC</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {report.table61.rows.map((r) => (
                <tr key={r.code} className={TABLE_ROW}>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white whitespace-nowrap">{r.head}</td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap">{formatINR(r.taxPayable)}</td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                    {formatINR(r.paidUsingIgst)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                    {formatINR(r.paidUsingCgst)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                    {formatINR(r.paidUsingSgst)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                    {formatINR(r.paidUsingCess)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-amber-700 dark:text-amber-400">
                    {formatINR(r.rcmPayableCash)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold whitespace-nowrap text-indigo-700 dark:text-indigo-300">
                    {formatINR(r.totalCashPayable)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                    {formatINR(r.closingItcBalance)}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-semibold text-slate-900 dark:bg-slate-800/60 dark:text-white">
                <td className="px-4 py-3 whitespace-nowrap">Total</td>
                <td className="px-4 py-3 text-right font-mono whitespace-nowrap">{formatINR(report.table61.totalTaxPayable)}</td>
                <td colSpan={4} className="px-4 py-3 text-right font-mono whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                  Total ITC Set-Off: {formatINR(report.table61.totalItcUtilized)}
                </td>
                <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-amber-700 dark:text-amber-400">
                  {formatINR(report.table61.totalRcmCash)}
                </td>
                <td className="px-4 py-3 text-right font-mono font-bold whitespace-nowrap text-indigo-700 dark:text-indigo-300">
                  {formatINR(report.table61.totalCashPayable)}
                </td>
                <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                  {formatINR(report.table61.totalClosingItc)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Collapsible GSTN JSON Filing Payload Preview */}
      <Card className="overflow-hidden no-print">
        <button
          type="button"
          onClick={() => setShowJson((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
        >
          <div>
            <div className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              GSTN Offline Utility JSON Payload
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Preview or copy the exact structured JSON ready for GST portal import ({`GSTR3B_${safeGstin}_${fileSuffix}.json`}).
            </div>
          </div>
          {showJson ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
          )}
        </button>
        {showJson && (
          <div className="border-t border-slate-100 p-4 space-y-3 dark:border-slate-800">
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={handleCopyJson}>
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </Button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100 dark:border-slate-800">
              {formattedJson}
            </pre>
          </div>
        )}
      </Card>
    </div>
  );
};
