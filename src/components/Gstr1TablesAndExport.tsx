import { Download, FileJson, FileSpreadsheet, Search, SlidersHorizontal } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { downloadBlob, exportMultiSheetExcelXml, exportToCsv, exportToExcelXml } from '../lib/export-utils.ts';
import { formatINR } from '../shared/gst.ts';
import {
  buildGstr1ExportDataset,
  buildGstr1ExportFilename,
  buildGstr1Sheet,
  buildGstr1SummarySheet,
  formatGstr1Date,
  type Gstr1DateFormat,
  type Gstr1ExportSection,
} from '../shared/gstr1-export.ts';
import type { WorkspaceData } from '../types/app.ts';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  Input,
  Modal,
  Select,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

export const Gstr1TablesAndExport: React.FC<{
  workspace: WorkspaceData;
  period: string;
  fp: string;
}> = ({ workspace, period, fp }) => {
  const [activeTable, setActiveTable] = useState<Gstr1ExportSection>('b2b');
  const [search, setSearch] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Export Builder Options
  const [includeB2b, setIncludeB2b] = useState(true);
  const [includeB2c, setIncludeB2c] = useState(true);
  const [includeHsn, setIncludeHsn] = useState(true);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [includeTotals, setIncludeTotals] = useState(true);
  const [dateFormat, setDateFormat] = useState<Gstr1DateFormat>('gstn');
  const [exportFormat, setExportFormat] = useState<'excel' | 'csv'>('excel');

  const dataset = useMemo(
    () =>
      buildGstr1ExportDataset({
        gstin: workspace.organization.gstin,
        legalName: workspace.organization.legalName || workspace.organization.name,
        stateCode: workspace.organization.stateCode,
        period,
        fp,
        invoices: workspace.invoices,
        parties: workspace.parties,
      }),
    [workspace.organization, workspace.invoices, workspace.parties, period, fp],
  );

  const query = search.trim().toLowerCase();

  const filteredB2b = useMemo(() => {
    if (!query) return dataset.b2b;
    return dataset.b2b.filter(
      (r) =>
        r.ctin.toLowerCase().includes(query) ||
        r.receiverName.toLowerCase().includes(query) ||
        r.invoiceNumber.toLowerCase().includes(query) ||
        r.placeOfSupply.toLowerCase().includes(query),
    );
  }, [dataset.b2b, query]);

  const filteredB2c = useMemo(() => {
    if (!query) return dataset.b2c;
    return dataset.b2c.filter(
      (r) =>
        r.placeOfSupply.toLowerCase().includes(query) ||
        r.supplyType.toLowerCase().includes(query) ||
        String(r.gstRate).includes(query),
    );
  }, [dataset.b2c, query]);

  const filteredHsn = useMemo(() => {
    if (!query) return dataset.hsn;
    return dataset.hsn.filter(
      (r) =>
        r.hsnSac.toLowerCase().includes(query) ||
        r.description.toLowerCase().includes(query) ||
        r.uqc.toLowerCase().includes(query),
    );
  }, [dataset.hsn, query]);

  const handleQuickCsv = (section: Gstr1ExportSection) => {
    const sheet = buildGstr1Sheet(dataset, section, { dateFormat, includeTotals });
    const filename = buildGstr1ExportFilename({
      gstin: dataset.gstin,
      fp: dataset.fp,
      scope: section,
      ext: 'csv',
    });
    exportToCsv(filename, sheet.headers, sheet.rows, sheet.totalsRow);
    toast.success(`Exported ${sheet.name} as CSV`);
  };

  const handleQuickExcel = (section: Gstr1ExportSection) => {
    const sheet = buildGstr1Sheet(dataset, section, { dateFormat, includeTotals });
    const filename = buildGstr1ExportFilename({
      gstin: dataset.gstin,
      fp: dataset.fp,
      scope: section,
      ext: 'xls',
    });
    exportToExcelXml(filename, sheet.name, sheet.headers, sheet.rows, sheet.totalsRow);
    toast.success(`Exported ${sheet.name} as Excel`);
  };

  const handleExportAllWorkbook = () => {
    const sheets = [
      buildGstr1SummarySheet(dataset),
      buildGstr1Sheet(dataset, 'b2b', { dateFormat, includeTotals }),
      buildGstr1Sheet(dataset, 'b2c', { dateFormat, includeTotals }),
      buildGstr1Sheet(dataset, 'hsn', { dateFormat, includeTotals }),
    ];
    const filename = buildGstr1ExportFilename({
      gstin: dataset.gstin,
      fp: dataset.fp,
      scope: 'all',
      ext: 'xls',
    });
    exportMultiSheetExcelXml(filename, sheets);
    toast.success('Exported GSTR-1 workbook (Summary, B2B, B2C & HSN)');
  };

  const handleExportPortalJson = () => {
    const b2bByCtin = new Map<string, Array<{
      inum: string;
      idt: string;
      val: number;
      pos: string;
      rchrg: 'Y' | 'N';
      inv_typ: string;
      itms: Array<{
        num: number;
        itm_det: {
          txval: number;
          rt: number;
          camt: number;
          samt: number;
          iamt: number;
          csamt: number;
        };
      }>;
    }>>();

    for (const r of dataset.b2b) {
      const rate = r.taxableValue > 0 ? Math.round(((r.cgst + r.sgst + r.igst) / r.taxableValue) * 100) : 0;
      const entry = {
        inum: r.invoiceNumber,
        idt: formatGstr1Date(r.invoiceDate, 'gstn'),
        val: Number(r.invoiceValue.toFixed(2)),
        pos: r.placeOfSupplyCode,
        rchrg: r.reverseCharge,
        inv_typ: 'R',
        itms: [
          {
            num: 1,
            itm_det: {
              txval: Number(r.taxableValue.toFixed(2)),
              rt: rate,
              camt: Number(r.cgst.toFixed(2)),
              samt: Number(r.sgst.toFixed(2)),
              iamt: Number(r.igst.toFixed(2)),
              csamt: Number(r.cess.toFixed(2)),
            },
          },
        ],
      };
      const existing = b2bByCtin.get(r.ctin) || [];
      existing.push(entry);
      b2bByCtin.set(r.ctin, existing);
    }

    const portalPayload = {
      gstin: dataset.gstin || 'UNREGISTERED',
      fp: dataset.fp,
      gt: Number((dataset.b2bTotals.invoiceValue + dataset.b2cTotals.invoiceValue).toFixed(2)),
      cur_gt: Number((dataset.b2bTotals.invoiceValue + dataset.b2cTotals.invoiceValue).toFixed(2)),
      b2b: Array.from(b2bByCtin.entries()).map(([ctin, inv]) => ({ ctin, inv })),
      b2cs: dataset.b2c.map((r) => ({
        sply_ty: r.supplyType,
        rt: r.gstRate,
        typ: r.type,
        pos: r.placeOfSupplyCode,
        txval: Number(r.taxableValue.toFixed(2)),
        camt: Number(r.cgst.toFixed(2)),
        samt: Number(r.sgst.toFixed(2)),
        iamt: Number(r.igst.toFixed(2)),
        csamt: Number(r.cess.toFixed(2)),
      })),
      hsn: {
        data: dataset.hsn.map((r, idx) => ({
          num: idx + 1,
          hsn_sc: r.hsnSac,
          desc: r.description,
          uqc: r.uqc.split('-')[0] || 'OTH',
          qty: Number(r.totalQty.toFixed(2)),
          val: Number(r.totalValue.toFixed(2)),
          txval: Number(r.taxableValue.toFixed(2)),
          iamt: Number(r.igst.toFixed(2)),
          camt: Number(r.cgst.toFixed(2)),
          samt: Number(r.sgst.toFixed(2)),
          csamt: Number(r.cess.toFixed(2)),
          rt: r.gstRate,
        })),
      },
    };

    const filename = buildGstr1ExportFilename({
      gstin: dataset.gstin,
      fp: dataset.fp,
      scope: 'all',
      ext: 'json',
    });
    downloadBlob(filename, JSON.stringify(portalPayload, null, 2), 'application/json');
    toast.success('Downloaded GST Portal GSTR-1 JSON file');
  };

  const handleCustomExport = () => {
    const selectedSections: Gstr1ExportSection[] = [
      ...(includeB2b ? (['b2b'] as const) : []),
      ...(includeB2c ? (['b2c'] as const) : []),
      ...(includeHsn ? (['hsn'] as const) : []),
    ];
    if (selectedSections.length === 0 && !(exportFormat === 'excel' && includeSummary)) {
      toast.error('Select at least one GSTR-1 table to export');
      return;
    }

    if (exportFormat === 'excel') {
      const sheets = [
        ...(includeSummary ? [buildGstr1SummarySheet(dataset)] : []),
        ...selectedSections.map((sec) => buildGstr1Sheet(dataset, sec, { dateFormat, includeTotals })),
      ];
      const scope: 'all' | Gstr1ExportSection =
        selectedSections.length === 1 && !includeSummary ? selectedSections[0]! : 'all';
      const filename = buildGstr1ExportFilename({
        gstin: dataset.gstin,
        fp: dataset.fp,
        scope,
        ext: 'xls',
      });
      exportMultiSheetExcelXml(filename, sheets);
      toast.success(`Downloaded Excel workbook (${sheets.length} sheet${sheets.length > 1 ? 's' : ''})`);
      setExportModalOpen(false);
      return;
    }

    // CSV mode: download each selected table as a clean GSTN-ready CSV file
    selectedSections.forEach((sec) => {
      const sheet = buildGstr1Sheet(dataset, sec, { dateFormat, includeTotals });
      const filename = buildGstr1ExportFilename({
        gstin: dataset.gstin,
        fp: dataset.fp,
        scope: sec,
        ext: 'csv',
      });
      exportToCsv(filename, sheet.headers, sheet.rows, sheet.totalsRow);
    });
    toast.success(
      `Downloaded ${selectedSections.length} CSV file${selectedSections.length > 1 ? 's' : ''}`,
    );
    setExportModalOpen(false);
  };

  const periodLabel = period === 'all' ? 'All Periods (Cumulative)' : `${period} (FP ${dataset.fp})`;

  return (
    <Card className="overflow-hidden">
      {/* Header & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            GSTR-1 Summary Tables &amp; Excel/CSV Export
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Period: <span className="font-mono">{periodLabel}</span> · GSTN Offline Tool compatible columns for B2B, B2C &amp; HSN.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 no-print">
          <Button size="sm" onClick={handleExportAllWorkbook}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Export All (.xls)</span>
          </Button>
          <Button size="sm" variant="outline" onClick={handleExportPortalJson}>
            <FileJson className="h-3.5 w-3.5" />
            <span>GST Portal JSON</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => handleQuickExcel(activeTable)}>
            <Download className="h-3.5 w-3.5" />
            <span>{activeTable.toUpperCase()} Excel</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => handleQuickCsv(activeTable)}>
            <Download className="h-3.5 w-3.5" />
            <span>{activeTable.toUpperCase()} CSV</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setExportModalOpen(true)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Options</span>
          </Button>
        </div>
      </div>

      {/* Table Switcher & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-800/30 no-print">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'b2b', label: `B2B Invoices (${dataset.b2b.length})` },
              { id: 'b2c', label: `B2C Summary (${dataset.b2c.length})` },
              { id: 'hsn', label: `HSN Summary (${dataset.hsn.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTable(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTable === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              activeTable === 'b2b'
                ? 'Filter GSTIN, buyer or invoice...'
                : activeTable === 'b2c'
                  ? 'Filter state or rate...'
                  : 'Filter HSN/SAC or item...'
            }
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      {/* B2B Table 4 */}
      {activeTable === 'b2b' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className={`${TABLE_HEAD_ROW} font-sans`}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Recipient GSTIN</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Receiver Name</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Invoice #</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Date</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">POS</th>
                <th className="px-4 py-3 font-medium text-center whitespace-nowrap">RCM</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Taxable Value</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">CGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">SGST/UT</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">IGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Cess</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Invoice Value</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {filteredB2b.map((r) => (
                <tr key={`${r.ctin}-${r.invoiceNumber}`} className={TABLE_ROW}>
                  <td className="px-4 py-2.5 font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                    {r.ctin}
                  </td>
                  <td className="px-4 py-2.5 font-sans text-slate-800 dark:text-slate-200 max-w-[180px] truncate">
                    {r.receiverName}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{r.invoiceNumber}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 dark:text-slate-400">
                    {formatGstr1Date(r.invoiceDate, dateFormat)}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap font-sans">{r.placeOfSupply}</td>
                  <td className="px-4 py-2.5 text-center whitespace-nowrap">{r.reverseCharge}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.taxableValue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.cgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.sgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.igst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.cess)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">{formatINR(r.invoiceValue)}</td>
                </tr>
              ))}
              {filteredB2b.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-5 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
                    No B2B registered buyer invoices found for this return period.
                  </td>
                </tr>
              )}
            </tbody>
            {dataset.b2b.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white">
                  <td className="px-4 py-2.5 font-sans" colSpan={6}>
                    Total ({dataset.b2b.length} B2B invoice{dataset.b2b.length === 1 ? '' : 's'})
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2bTotals.taxableValue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2bTotals.cgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2bTotals.sgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2bTotals.igst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2bTotals.cess)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2bTotals.invoiceValue)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* B2C Table 7 (B2CS) */}
      {activeTable === 'b2c' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className={`${TABLE_HEAD_ROW} font-sans`}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Type</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Supply Type</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Place of Supply</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Rate (%)</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Invoices</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Taxable Value</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">CGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">SGST/UT</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">IGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Cess</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total Value</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {filteredB2c.map((r) => (
                <tr key={`${r.supplyType}-${r.placeOfSupplyCode}-${r.gstRate}`} className={TABLE_ROW}>
                  <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{r.type}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{r.supplyType}</td>
                  <td className="px-4 py-2.5 font-sans whitespace-nowrap">{r.placeOfSupply}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{r.gstRate}%</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{r.invoiceCount}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.taxableValue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.cgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.sgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.igst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.cess)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">{formatINR(r.totalValue)}</td>
                </tr>
              ))}
              {filteredB2c.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
                    No B2C unregistered supplies found for this return period.
                  </td>
                </tr>
              )}
            </tbody>
            {dataset.b2c.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white">
                  <td className="px-4 py-2.5 font-sans" colSpan={4}>
                    Total ({dataset.b2c.length} rate/state group{dataset.b2c.length === 1 ? '' : 's'})
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{dataset.b2cTotals.invoiceCount}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2cTotals.taxableValue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2cTotals.cgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2cTotals.sgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2cTotals.igst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2cTotals.cess)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.b2cTotals.invoiceValue)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* HSN Table 12 */}
      {activeTable === 'hsn' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead>
              <tr className={`${TABLE_HEAD_ROW} font-sans`}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">HSN / SAC</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Description</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">UQC</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Rate (%)</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Qty</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Taxable Value</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">CGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">SGST/UT</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">IGST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Cess</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total Value</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {filteredHsn.map((r) => (
                <tr key={`${r.hsnSac}-${r.uqc}-${r.gstRate}`} className={TABLE_ROW}>
                  <td className="px-4 py-2.5 font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                    {r.hsnSac}
                  </td>
                  <td className="px-4 py-2.5 font-sans text-slate-800 dark:text-slate-200 max-w-[180px] truncate">
                    {r.description}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 dark:text-slate-400">{r.uqc}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{r.gstRate}%</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{r.totalQty}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.taxableValue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.cgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.sgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.igst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(r.cess)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">{formatINR(r.totalValue)}</td>
                </tr>
              ))}
              {filteredHsn.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
                    No HSN outward supply records for this return period yet.
                  </td>
                </tr>
              )}
            </tbody>
            {dataset.hsn.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white">
                  <td className="px-4 py-2.5 font-sans" colSpan={4}>
                    Total ({dataset.hsn.length} HSN group{dataset.hsn.length === 1 ? '' : 's'})
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{dataset.hsnTotals.totalQty}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.hsnTotals.taxableValue)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.hsnTotals.cgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.hsnTotals.sgst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.hsnTotals.igst)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.hsnTotals.cess)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">{formatINR(dataset.hsnTotals.invoiceValue)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* Custom Export Builder Modal */}
      <Modal
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
        title="GSTR-1 Excel / CSV Export Options"
        description={`Configure which sections and formatting to export for ${periodLabel}.`}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">File Format</label>
              <Select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as 'excel' | 'csv')}
                className="mt-1"
              >
                <option value="excel">Excel Workbook (.xls — Multi-sheet)</option>
                <option value="csv">CSV Files (.csv — One per table)</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Invoice Date Format</label>
              <Select
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as Gstr1DateFormat)}
                className="mt-1"
              >
                <option value="gstn">DD-MM-YYYY (GSTN Portal)</option>
                <option value="iso">YYYY-MM-DD (ISO)</option>
              </Select>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Include Sections</div>
            <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={includeB2b}
                  onChange={(e) => setIncludeB2b(e.target.checked)}
                />
                <span>B2B Invoices (Table 4)</span>
              </span>
              <span className="font-mono text-slate-400">{dataset.b2b.length} rows</span>
            </label>
            <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={includeB2c}
                  onChange={(e) => setIncludeB2c(e.target.checked)}
                />
                <span>B2C Summary (Table 7 — B2CS)</span>
              </span>
              <span className="font-mono text-slate-400">{dataset.b2c.length} groups</span>
            </label>
            <label className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={includeHsn}
                  onChange={(e) => setIncludeHsn(e.target.checked)}
                />
                <span>HSN-wise Summary (Table 12)</span>
              </span>
              <span className="font-mono text-slate-400">{dataset.hsn.length} groups</span>
            </label>
            {exportFormat === 'excel' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1 border-t border-slate-100 dark:border-slate-800">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={includeSummary}
                  onChange={(e) => setIncludeSummary(e.target.checked)}
                />
                <span>Include GSTR-1 Overview Summary Sheet</span>
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                className={CHECKBOX_CLASS}
                checked={includeTotals}
                onChange={(e) => setIncludeTotals(e.target.checked)}
              />
              <span>Include Totals Row at bottom of each table</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCustomExport}>
              <Download className="h-3.5 w-3.5" />
              <span>{exportFormat === 'excel' ? 'Download Excel Workbook' : 'Download CSV Files'}</span>
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
};
