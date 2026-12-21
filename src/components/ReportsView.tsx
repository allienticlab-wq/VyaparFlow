import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase.ts';
import { downloadBlob, exportToCsv, exportToExcelXml, exportToTallyXml } from '../lib/export-utils.ts';
import { formatINR } from '../shared/gst.ts';
import type { Gstr3bResult } from '../shared/gstr3b.ts';
import type { WorkspaceData } from '../types/app.ts';
import { Gstr1GstnSyncCard } from './Gstr1GstnSyncCard.tsx';
import { Gstr3bReportPanel } from './Gstr3bReportPanel.tsx';
import { Button, Card, Select, SkeletonRows, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

export const ReportsView: React.FC<{ workspace: WorkspaceData }> = ({ workspace }) => {
  const [tab, setTab] = useState<'gstr1' | 'gstr3b' | 'gstr2b' | 'sales' | 'aging'>('gstr1');
  const [period, setPeriod] = useState<string>('all');
  const [loadingGst, setLoadingGst] = useState<boolean>(true);
  const [gstReport, setGstReport] = useState<{
    selectedPeriod: string;
    availablePeriods: string[];
    gstr1Json: {
      gstin: string;
      fp: string;
      b2b: Array<{ ctin?: string; inv: Array<{ inum: string; idt: string; val: number; pos: string; txval: number; igst: number; cgst: number; sgst: number }> }>;
      b2cs: Array<{ pos: string; txval: number; cgst: number; sgst: number; igst: number }>;
      cdnr: Array<{ ctin?: string; nt_num: string; ntty: string; val: number; txval: number; tax: number }>;
      hsn: { data: Array<{ hsnSac: string; qty: number; taxable: number; cgst: number; sgst: number; igst: number; cess: number }> };
    };
    gstr3b: Gstr3bResult['summary'];
    gstr3bReport: Gstr3bResult;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingGst(true);
    const query = period !== 'all' ? `?period=${encodeURIComponent(period)}` : '';
    authFetch(`/api/reports/gst${query}`, { orgId: workspace.organization.id })
      .then((r) => r.json())
      .then((data) => {
        if (active) setGstReport(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingGst(false);
      });
    return () => {
      active = false;
    };
  }, [workspace.organization.id, workspace.invoices.length, workspace.purchases.length, workspace.expenses.length, workspace.creditDebitNotes.length, period]);

  const activeInvoices = workspace.invoices.filter((i) => i.status !== 'draft' && i.status !== 'void');
  const partyMap = new Map(workspace.parties.map((p) => [p.id, p]));

  const handleExportCsv = () => {
    exportToCsv(
      `sales_gst_register_${workspace.organization.slug}.csv`,
      ['Invoice #', 'Date', 'Customer', 'GSTIN', 'POS', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total'],
      activeInvoices.map((i) => [
        i.invoiceNumber,
        i.issueDate,
        partyMap.get(i.partyId)?.companyName || partyMap.get(i.partyId)?.name || '',
        partyMap.get(i.partyId)?.gstin || 'B2C',
        i.placeOfSupplyCode,
        i.taxableSubtotal,
        i.cgstTotal,
        i.sgstTotal + i.utgstTotal,
        i.igstTotal,
        i.grandTotal,
      ]),
    );
  };

  const handleExportExcel = () => {
    exportToExcelXml(
      `vyaparflow_gst_report_${workspace.organization.slug}.xls`,
      'GST Sales',
      ['Invoice #', 'Date', 'Customer', 'GSTIN', 'Taxable', 'Total Tax', 'Grand Total'],
      activeInvoices.map((i) => [
        i.invoiceNumber,
        i.issueDate,
        partyMap.get(i.partyId)?.companyName || partyMap.get(i.partyId)?.name || '',
        partyMap.get(i.partyId)?.gstin || 'B2C',
        i.taxableSubtotal,
        i.totalTax,
        i.grandTotal,
      ]),
    );
  };

  const handleExportTally = () => {
    exportToTallyXml(
      workspace.organization.legalName || workspace.organization.name,
      activeInvoices.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        issueDate: i.issueDate,
        partyName: partyMap.get(i.partyId)?.companyName || partyMap.get(i.partyId)?.name || 'Cash',
        grandTotal: i.grandTotal,
        taxableSubtotal: i.taxableSubtotal,
        totalTax: i.totalTax,
      })),
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { id: 'gstr1', label: 'GSTR-1 (Outward)' },
            { id: 'gstr3b', label: 'GSTR-3B Summary' },
            { id: 'gstr2b', label: 'GSTR-2B Recon (ITC)' },
            { id: 'sales', label: 'Sales by Customer & Item' },
            { id: 'aging', label: 'Receivables & Aging' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(tab === 'gstr1' || tab === 'gstr3b') && (
            <Select
              aria-label="Return filing period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="h-8 w-full sm:w-44 py-1 text-xs"
            >
              <option value="all">All Periods (Cumulative)</option>
              {(gstReport?.availablePeriods || []).map((p) => (
                <option key={p} value={p}>
                  {p} (Monthly)
                </option>
              ))}
            </Select>
          )}
          {gstReport && tab === 'gstr1' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadBlob(
                  `GSTR1_${workspace.organization.gstin || 'UNREGISTERED'}_${gstReport.gstr1Json.fp}.json`,
                  JSON.stringify(gstReport.gstr1Json, null, 2),
                  'application/json',
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              <span>GSTR-1 JSON</span>
            </Button>
          )}
          {tab !== 'gstr3b' && (
            <>
              <Button size="sm" variant="outline" onClick={handleExportCsv}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>CSV</span>
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportExcel}>
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Excel</span>
              </Button>
              <Button size="sm" variant="outline" onClick={handleExportTally}>
                <span>Tally XML</span>
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                <span>PDF</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {(tab === 'gstr1' || tab === 'gstr3b') && (!gstReport || loadingGst) && (
        <Card className="overflow-hidden">
          <SkeletonRows rows={5} />
        </Card>
      )}

      {tab === 'gstr1' && gstReport && !loadingGst && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">B2B Invoices</div>
              <div className="mt-1 font-mono text-xl font-bold">{gstReport.gstr1Json.b2b.length}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">B2C Supplies</div>
              <div className="mt-1 font-mono text-xl font-bold">{gstReport.gstr1Json.b2cs.length}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Credit/Debit Notes (CDNR)</div>
              <div className="mt-1 font-mono text-xl font-bold">{gstReport.gstr1Json.cdnr.length}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">HSN Summary Groups</div>
              <div className="mt-1 font-mono text-xl font-bold">{gstReport.gstr1Json.hsn.data.length}</div>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-3 font-display text-sm font-semibold dark:border-slate-800">
              GSTR-1 Table 12 — HSN-wise Summary of Outward Supplies
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead>
                  <tr className={`${TABLE_HEAD_ROW} font-sans`}>
                    <th className="px-5 py-3 font-medium whitespace-nowrap">HSN / SAC</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Qty</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Taxable Value</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">CGST</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">SGST/UTGST</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">IGST</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY}>
                  {gstReport.gstr1Json.hsn.data.map((row) => (
                    <tr key={row.hsnSac} className={TABLE_ROW}>
                      <td className="px-5 py-3 font-semibold whitespace-nowrap">{row.hsnSac}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">{row.qty}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">{formatINR(row.taxable)}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">{formatINR(row.cgst)}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">{formatINR(row.sgst)}</td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">{formatINR(row.igst)}</td>
                    </tr>
                  ))}
                  {gstReport.gstr1Json.hsn.data.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
                        No HSN outward supply records for this return period yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Gstr1GstnSyncCard
            orgId={workspace.organization.id}
            gstin={workspace.organization.gstin}
            period={period}
            fp={gstReport.gstr1Json.fp}
          />
        </div>
      )}

      {tab === 'gstr3b' && gstReport && !loadingGst && (
        <Gstr3bReportPanel report={gstReport.gstr3bReport} />
      )}

      {tab === 'gstr2b' && (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
            GSTR-2B ITC Reconciliation (Purchase Bills vs Portal Auto-Draft)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Bill #</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Vendor GSTIN</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Taxable</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">ITC Claimed</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">2B Match Status</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.purchases
                  .filter((p) => p.kind === 'purchase_bill')
                  .map((p) => {
                    const v = partyMap.get(p.vendorId);
                    const matched = Boolean(p.itcEligible && v?.gstin);
                    return (
                      <tr key={p.id} className={TABLE_ROW}>
                        <td className="px-5 py-3 font-mono text-xs whitespace-nowrap">{p.docNumber}</td>
                        <td className="px-5 py-3 font-mono text-xs whitespace-nowrap">{v?.gstin || 'Unregistered'}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(p.subtotal)}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap text-emerald-600 dark:text-emerald-400">{formatINR(p.totalTax)}</td>
                        <td className={`px-5 py-3 text-xs font-medium whitespace-nowrap ${matched ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                          {matched ? 'Matched in GSTR-2B' : 'Ineligible / Unregistered'}
                        </td>
                      </tr>
                    );
                  })}
                {workspace.purchases.filter((p) => p.kind === 'purchase_bill').length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No purchase bills available for GSTR-2B reconciliation.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {(tab === 'sales' || tab === 'aging') && (
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
            {tab === 'sales' ? 'Sales Register by Customer' : 'Customer Receivables & Overdue Aging'}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Customer</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Invoices</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Total Billed</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Paid</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Balance Due</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.parties
                  .filter((p) => p.kind !== 'vendor')
                  .map((p) => {
                    const invs = activeInvoices.filter((i) => i.partyId === p.id);
                    const billed = invs.reduce((s, i) => s + i.grandTotal, 0);
                    const paid = invs.reduce((s, i) => s + i.amountPaid, 0);
                    const due = invs.reduce((s, i) => s + i.balanceDue, 0);
                    return (
                      <tr key={p.id} className={TABLE_ROW}>
                        <td className="px-5 py-3 font-medium">{p.companyName || p.name}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap">{invs.length}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(billed)}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums whitespace-nowrap text-emerald-600 dark:text-emerald-400">{formatINR(paid)}</td>
                        <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-red-600 dark:text-red-400">{formatINR(due)}</td>
                      </tr>
                    );
                  })}
                {workspace.parties.filter((p) => p.kind !== 'vendor').length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No customer sales records available yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
