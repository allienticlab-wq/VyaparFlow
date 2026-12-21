import {
  ArrowLeft,
  CheckCircle2,
  FileCheck,
  Lock,
  Plus,
  Printer,
  QrCode,
  Share2,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { calculateInvoiceTotals, formatINR, GST_SLABS, INDIAN_STATES, type SupplyType } from '../shared/gst.ts';
import type { InvoiceRecord, NavView, WorkspaceData } from '../types/app.ts';
import { INVOICE_TEMPLATES, InvoicePreviewSheet } from './InvoicePreviewTemplates.tsx';
import { ShareModal } from './ShareModal.tsx';
import { UpiQrCustomizerModal } from './UpiQrCustomizerModal.tsx';
import { Button, Card, CHECKBOX_CLASS, Input, Modal, Select, Textarea } from './ui/primitives.tsx';

export const InvoiceEditorView: React.FC<{
  workspace: WorkspaceData;
  invoiceId?: number;
  cloneFrom?: InvoiceRecord;
  onNavigate: (view: NavView, id?: number) => void;
  onRefresh: () => void;
}> = ({ workspace, invoiceId, cloneFrom, onNavigate, onRefresh }) => {
  const existing = invoiceId ? workspace.invoices.find((i) => i.id === invoiceId) : undefined;
  const seedSource = existing ?? cloneFrom;
  const isLocked = Boolean(existing?.isFinalized);

  const customers = workspace.parties.filter((p) => p.kind !== 'vendor');
  const defaultCustomer = customers[0];
  const today = new Date().toISOString().slice(0, 10);
  const defaultDue = new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10);

  const [partyId, setPartyId] = useState<number>(seedSource?.partyId ?? defaultCustomer?.id ?? 0);
  const [branchId, setBranchId] = useState<number>(
    seedSource?.branchId ?? workspace.branches[0]?.id ?? 0,
  );
  const [issueDate, setIssueDate] = useState(existing ? existing.issueDate : today);
  const [dueDate, setDueDate] = useState(existing ? existing.dueDate : defaultDue);
  const [currency, setCurrency] = useState(seedSource?.currency ?? 'INR');
  const [exchangeRate, setExchangeRate] = useState(seedSource?.exchangeRate ?? 1);
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(
    seedSource?.placeOfSupplyCode ?? defaultCustomer?.stateCode ?? workspace.organization.stateCode,
  );
  const [supplyType, setSupplyType] = useState<SupplyType>((seedSource?.supplyType as SupplyType) ?? 'regular');
  const [pricingMode, setPricingMode] = useState<'exclusive' | 'inclusive'>(seedSource?.pricingMode ?? 'exclusive');
  const [isRcm, setIsRcm] = useState(seedSource?.isRcm ?? false);
  const [billDiscountType, setBillDiscountType] = useState<'percent' | 'amount'>(seedSource?.billDiscountType ?? 'percent');
  const [billDiscountValue, setBillDiscountValue] = useState(seedSource?.billDiscountValue ?? 0);
  const [shippingCharges, setShippingCharges] = useState(seedSource?.shippingCharges ?? 0);
  const [adjustment, setAdjustment] = useState(seedSource?.adjustment ?? 0);
  const [tdsRate, setTdsRate] = useState(seedSource?.tdsRate ?? 0);
  const [tcsRate, setTcsRate] = useState(seedSource?.tcsRate ?? 0);
  const [templateId, setTemplateId] = useState(seedSource?.templateId ?? workspace.organization.invoiceTemplate ?? 'indigo-executive');
  const [notes, setNotes] = useState(seedSource?.notes ?? workspace.organization.defaultNotes);
  const [terms, setTerms] = useState(seedSource?.terms ?? workspace.organization.defaultTerms);
  const [customFields, setCustomFields] = useState<Array<{ label: string; value: string }>>(seedSource?.customFields ?? []);

  const [lines, setLines] = useState(
    seedSource?.items?.length
      ? seedSource.items.map((l) => ({
          itemId: l.itemId ?? null,
          name: l.name,
          description: l.description ?? '',
          hsnSac: l.hsnSac,
          quantity: l.quantity,
          unit: l.unit || 'PCS',
          unitPrice: l.unitPrice,
          discountType: (l.discountType as 'percent' | 'amount') || 'percent',
          discountValue: l.discountValue || 0,
          gstRate: l.gstRate,
          cessRate: l.cessRate || 0,
          taxTreatment: (l.taxTreatment as 'taxable' | 'nil_rated' | 'exempt' | 'non_gst') || 'taxable',
        }))
      : [
          {
            itemId: workspace.items[0]?.id ?? null,
            name: workspace.items[0]?.name ?? 'Consulting Service',
            description: '',
            hsnSac: workspace.items[0]?.hsnSac ?? '998314',
            quantity: 1,
            unit: workspace.items[0]?.unit ?? 'PCS',
            unitPrice: workspace.items[0]?.salePrice ?? 10000,
            discountType: 'percent' as const,
            discountValue: 0,
            gstRate: workspace.items[0]?.gstRate ?? 18,
            cessRate: 0,
            taxTreatment: 'taxable' as const,
          },
        ],
  );

  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [ewbModalOpen, setEwbModalOpen] = useState(false);
  const [ewbForm, setEwbForm] = useState({
    transporterName: 'SafeExpress Logistics',
    transporterId: '29AABCS9999K1Z5',
    vehicleNo: 'KA01MX8421',
    distanceKm: 250,
    transportMode: 'Road' as 'Road' | 'Rail' | 'Air' | 'Ship',
  });

  const selectedParty = customers.find((c) => c.id === partyId);
  const activeBranch = workspace.branches.find((b) => b.id === branchId);

  const handleCustomerChange = (newId: number) => {
    setPartyId(newId);
    const p = customers.find((c) => c.id === newId);
    if (p) {
      setPlaceOfSupplyCode(p.stateCode || workspace.organization.stateCode);
      if (p.gstTreatment === 'sez') setSupplyType('sez_with_lut');
      else if (p.gstTreatment === 'export') setSupplyType('export_with_lut');
      else setSupplyType('regular');
    }
  };

  const handleCatalogPick = (idx: number, catalogId: number) => {
    const it = workspace.items.find((i) => i.id === catalogId);
    if (!it) return;
    setLines((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              itemId: it.id,
              name: it.name,
              hsnSac: it.hsnSac,
              unit: it.unit,
              unitPrice: it.salePrice,
              gstRate: it.gstRate,
              cessRate: it.cessRate,
              taxTreatment: it.taxTreatment,
            }
          : row,
      ),
    );
  };

  const calc = calculateInvoiceTotals({
    supplierStateCode: activeBranch?.stateCode || workspace.organization.stateCode,
    placeOfSupplyCode,
    supplyType,
    isComposition: workspace.organization.isComposition,
    pricingMode,
    isRcm,
    billDiscountType,
    billDiscountValue,
    shippingCharges,
    adjustment,
    tdsRate,
    tcsRate,
    items: lines,
  });

  const handleSubmit = async (finalize: boolean) => {
    if (!partyId) {
      toast.error('Please select a customer');
      return;
    }
    if (lines.length === 0) {
      toast.error('Add at least one line item');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        partyId,
        branchId: branchId || null,
        finalize,
        issueDate,
        dueDate,
        currency,
        exchangeRate,
        placeOfSupplyCode,
        supplyType,
        pricingMode,
        isRcm,
        billDiscountType,
        billDiscountValue,
        shippingCharges,
        adjustment,
        tdsRate,
        tcsRate,
        templateId,
        notes,
        terms,
        customFields,
        items: lines,
      };
      const url = existing ? `/api/invoices/${existing.id}` : '/api/invoices';
      const method = existing ? 'PUT' : 'POST';
      const resp = await authFetch(url, {
        method,
        orgId: workspace.organization.id,
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const d = await resp.json();
        throw new Error(d.error || 'Failed to save invoice');
      }
      const saved = (await resp.json()) as InvoiceRecord;
      toast.success(finalize ? `Finalised ${saved.invoiceNumber}` : `Saved draft ${saved.invoiceNumber}`);
      onRefresh();
      onNavigate('invoice-editor', saved.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateIrn = async () => {
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/e-invoice`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      const d = await resp.json();
      toast.error(d.error || 'Failed to generate IRN');
      return;
    }
    toast.success('IRP e-Invoice IRN & Signed QR generated');
    onRefresh();
  };

  const handleCancelIrn = async () => {
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/e-invoice/cancel`, {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ reason: 'Data correction' }),
    });
    if (!resp.ok) {
      const d = await resp.json();
      toast.error(d.error || 'IRN cancellation failed');
      return;
    }
    toast.success('e-Invoice IRN cancelled');
    onRefresh();
  };

  const handleGenerateEwb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/e-way-bill`, {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(ewbForm),
    });
    if (!resp.ok) {
      const d = await resp.json();
      toast.error(d.error || 'E-Way Bill failed');
      return;
    }
    toast.success('E-Way Bill generated');
    setEwbModalOpen(false);
    onRefresh();
  };

  const handleVoid = async () => {
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/void`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Failed to void invoice');
      return;
    }
    toast.success('Invoice voided');
    onRefresh();
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => onNavigate('invoices')}>
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </Button>
          <div>
            <div className="flex items-center gap-2 font-display text-base font-bold">
              <span>{existing ? existing.invoiceNumber : 'New Tax Invoice'}</span>
              {isLocked && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Finalised (Immutable)</span>
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Tax Mode: <span className="font-mono uppercase">{calc.taxMode.replace('_', '+')}</span> · Total: <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">{formatINR(calc.grandTotal, currency)}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {existing && (
            <>
              <Button size="sm" variant="outline" onClick={() => setShareOpen(true)}>
                <Share2 className="h-3.5 w-3.5" />
                <span>Share</span>
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                <span>Print / PDF</span>
              </Button>
              {existing.isFinalized && workspace.organization.eInvoiceEnabled && !existing.eInvoice?.irn && (
                <Button size="sm" variant="outline" onClick={handleGenerateIrn}>
                  <FileCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Generate IRN</span>
                </Button>
              )}
              {existing.eInvoice?.status === 'generated' && (
                <Button size="sm" variant="outline" onClick={handleCancelIrn}>
                  <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                  <span>Cancel IRN</span>
                </Button>
              )}
              {existing.isFinalized && (
                <Button size="sm" variant="outline" onClick={() => setEwbModalOpen(true)}>
                  <Truck className="h-3.5 w-3.5" />
                  <span>E-Way Bill</span>
                </Button>
              )}
              {existing.status !== 'void' && (
                <Button size="sm" variant="danger" onClick={handleVoid}>
                  Void
                </Button>
              )}
            </>
          )}
          {!isLocked && (
            <>
              <Button size="sm" variant="outline" disabled={saving} onClick={() => handleSubmit(false)}>
                Save Draft
              </Button>
              <Button size="sm" disabled={saving} onClick={() => handleSubmit(true)}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Finalise &amp; Issue</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Split-Screen Editor + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Form Pane */}
        <Card className="xl:col-span-6 p-5 space-y-5 no-print">
          <fieldset disabled={isLocked} className="space-y-4 disabled:opacity-75">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Customer</label>
                <Select
                  value={partyId}
                  onChange={(e) => handleCustomerChange(Number(e.target.value))}
                  className="mt-1"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName || c.name} {c.gstin ? `(${c.gstin.slice(0, 2)})` : '(B2C)'}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Issuing Branch GSTIN</label>
                <Select value={branchId} onChange={(e) => setBranchId(Number(e.target.value))} className="mt-1">
                  {workspace.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.seriesPrefix})
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Issue Date</label>
                <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Due Date</label>
                <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Place of Supply</label>
                <Select value={placeOfSupplyCode} onChange={(e) => setPlaceOfSupplyCode(e.target.value)} className="mt-1 h-9">
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} - {s.name}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Currency</label>
                <Select
                  value={currency}
                  onChange={(e) => {
                    const c = e.target.value;
                    setCurrency(c);
                    const found = workspace.organization.currenciesConfig?.find((x) => x.code === c);
                    setExchangeRate(found?.rateToInr ?? 1);
                  }}
                  className="mt-1 h-9"
                >
                  {(workspace.organization.currenciesConfig ?? [{ code: 'INR', symbol: '₹', rateToInr: 1 }]).map((c) => (
                    <option key={c.code} value={c.code}>{c.code} (₹{c.rateToInr})</option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Supply Type</label>
                <Select value={supplyType} onChange={(e) => setSupplyType(e.target.value as SupplyType)} className="mt-1 h-9">
                  <option value="regular">Regular Taxable</option>
                  <option value="sez_with_lut">SEZ with LUT (0%)</option>
                  <option value="sez_without_lut">SEZ without LUT (IGST)</option>
                  <option value="export_with_lut">Export with LUT (0%)</option>
                  <option value="export_without_lut">Export without LUT (IGST)</option>
                  <option value="deemed_export">Deemed Export</option>
                  <option value="composition">Composition (Bill of Supply)</option>
                  <option value="nil_rated">Nil Rated</option>
                  <option value="exempt">Exempt Supply</option>
                  <option value="non_gst">Non-GST Supply</option>
                </Select>
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Tax Pricing</label>
                <Select value={pricingMode} onChange={(e) => setPricingMode(e.target.value as 'exclusive' | 'inclusive')} className="mt-1 h-9">
                  <option value="exclusive">Tax Exclusive</option>
                  <option value="inclusive">Tax Inclusive</option>
                </Select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" className={CHECKBOX_CLASS} checked={isRcm} onChange={(e) => setIsRcm(e.target.checked)} />
                  <span>Reverse Charge (RCM)</span>
                </label>
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Line Items (HSN/SAC &amp; GST Slabs)</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLines([
                      ...lines,
                      {
                        itemId: null,
                        name: '',
                        description: '',
                        hsnSac: '8483',
                        quantity: 1,
                        unit: 'PCS',
                        unitPrice: 0,
                        discountType: 'percent',
                        discountValue: 0,
                        gstRate: 18,
                        cessRate: 0,
                        taxTreatment: 'taxable',
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Row</span>
                </Button>
              </div>

              {lines.map((line, idx) => (
                <div key={idx} className="rounded-xl border border-slate-200 p-3 space-y-2 dark:border-slate-800">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <Select
                        value={line.itemId ?? ''}
                        onChange={(e) => handleCatalogPick(idx, Number(e.target.value))}
                        className="h-8 text-xs mb-1"
                      >
                        <option value="">-- Pick Catalog Item --</option>
                        {workspace.items.map((it) => (
                          <option key={it.id} value={it.id}>{it.name}</option>
                        ))}
                      </Select>
                      <Input
                        placeholder="Item name"
                        value={line.name}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l)))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] text-slate-400">HSN/SAC</label>
                      <Input
                        value={line.hsnSac}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, hsnSac: e.target.value } : l)))
                        }
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] text-slate-400">Qty</label>
                      <Input
                        type="number"
                        min={0.01}
                        step="any"
                        value={line.quantity}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) } : l)))
                        }
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="text-[10px] text-slate-400">Unit Price</label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={line.unitPrice}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, unitPrice: Number(e.target.value) } : l)))
                        }
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-12 gap-2 items-end">
                    <div className="col-span-2 sm:col-span-3">
                      <label className="text-[10px] text-slate-400">GST Slab %</label>
                      <Select
                        value={line.gstRate}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, gstRate: Number(e.target.value) } : l)))
                        }
                        className="h-8 text-xs font-mono"
                      >
                        {GST_SLABS.map((s) => (
                          <option key={s} value={s}>{s}%</option>
                        ))}
                      </Select>
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label className="text-[10px] text-slate-400">Cess %</label>
                      <Input
                        type="number"
                        min={0}
                        value={line.cessRate}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, cessRate: Number(e.target.value) } : l)))
                        }
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3">
                      <label className="text-[10px] text-slate-400">Disc (%)</label>
                      <Input
                        type="number"
                        min={0}
                        value={line.discountValue}
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, discountValue: Number(e.target.value) } : l)))
                        }
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-3 text-right font-mono text-xs font-semibold pb-1">
                      {formatINR(calc.items[idx]?.lineTotal ?? 0, currency)}
                    </div>
                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() => lines.length > 1 && setLines(lines.filter((_, i) => i !== idx))}
                        className="rounded p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Bill Discounts, Shipping, TDS/TCS */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="text-[10px] text-slate-500 dark:text-slate-400">Bill Disc ({billDiscountType === 'percent' ? '%' : '₹'})</label>
                <Input type="number" min={0} value={billDiscountValue} onChange={(e) => setBillDiscountValue(Number(e.target.value))} className="h-8 text-xs font-mono mt-1" />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 dark:text-slate-400">Shipping (₹)</label>
                <Input type="number" min={0} value={shippingCharges} onChange={(e) => setShippingCharges(Number(e.target.value))} className="h-8 text-xs font-mono mt-1" />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 dark:text-slate-400">TDS (%)</label>
                <Input type="number" min={0} value={tdsRate} onChange={(e) => setTdsRate(Number(e.target.value))} className="h-8 text-xs font-mono mt-1" />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 dark:text-slate-400">TCS (%)</label>
                <Input type="number" min={0} value={tcsRate} onChange={(e) => setTcsRate(Number(e.target.value))} className="h-8 text-xs font-mono mt-1" />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 dark:text-slate-400">Round Off</label>
                <Input type="number" step="0.01" value={adjustment} onChange={(e) => setAdjustment(Number(e.target.value))} className="h-8 text-xs font-mono mt-1" />
              </div>
            </div>

            {/* Custom Fields + Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Notes</label>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 text-xs" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Terms &amp; Conditions</label>
                <Textarea value={terms} onChange={(e) => setTerms(e.target.value)} className="mt-1 text-xs" />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCustomFields([...customFields, { label: 'PO Number', value: '' }])}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Custom Field</span>
              </Button>
              <button
                type="button"
                onClick={() => setBillDiscountType(billDiscountType === 'percent' ? 'amount' : 'percent')}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Switch bill discount to {billDiscountType === 'percent' ? 'Flat ₹' : 'Percentage %'}
              </button>
            </div>
            {customFields.map((cf, i) => (
              <div key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder="Field Label"
                  value={cf.label}
                  onChange={(e) => setCustomFields(customFields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  className="h-8 text-xs"
                />
                <Input
                  placeholder="Value"
                  value={cf.value}
                  onChange={(e) => setCustomFields(customFields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                  className="h-8 text-xs"
                />
              </div>
            ))}
          </fieldset>
        </Card>

        {/* Right Live Preview Pane */}
        <div className="xl:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Live Print-Ready Preview
            </span>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setQrModalOpen(true)}
                className="h-8 text-xs"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>UPI QR</span>
              </Button>
              <Select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="flex-1 sm:w-52 h-8 text-xs"
              >
                {INVOICE_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </Select>
            </div>
          </div>

          <InvoicePreviewSheet
            org={workspace.organization}
            party={selectedParty}
            doc={{
              invoiceNumber: existing?.invoiceNumber || 'PREVIEW',
              issueDate,
              dueDate,
              currency,
              placeOfSupplyCode,
              supplyType,
              pricingMode,
              isRcm,
              isComposition: workspace.organization.isComposition,
              billDiscountType,
              billDiscountValue,
              shippingCharges,
              shippingGstRate: 18,
              adjustment,
              tdsRate,
              tcsRate,
              notes,
              terms,
              templateId,
              balanceDue: existing?.balanceDue,
              customFields,
              eInvoice: existing?.eInvoice,
              eWayBill: existing?.eWayBill,
              items: lines,
            }}
          />
        </div>
      </div>

      {/* Share Modal */}
      {existing && shareOpen && (
        <ShareModal
          open={shareOpen}
          onOpenChange={setShareOpen}
          workspace={workspace}
          docType="invoice"
          docId={existing.id}
          docNumber={existing.invoiceNumber}
          partyId={existing.partyId}
          amount={existing.balanceDue > 0 ? existing.balanceDue : existing.grandTotal}
          dueDate={existing.dueDate}
          onRefresh={onRefresh}
        />
      )}

      {/* E-Way Bill Transport Form Modal */}
      <Modal open={ewbModalOpen} onOpenChange={setEwbModalOpen} title="Generate GST E-Way Bill">
        <form onSubmit={handleGenerateEwb} className="space-y-3">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Transporter Name</label>
            <Input required value={ewbForm.transporterName} onChange={(e) => setEwbForm({ ...ewbForm, transporterName: e.target.value })} className="mt-1" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Transporter GSTIN / ID</label>
              <Input value={ewbForm.transporterId} onChange={(e) => setEwbForm({ ...ewbForm, transporterId: e.target.value.toUpperCase() })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Vehicle Number</label>
              <Input required value={ewbForm.vehicleNo} onChange={(e) => setEwbForm({ ...ewbForm, vehicleNo: e.target.value.toUpperCase() })} className="mt-1 font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Approx Distance (km)</label>
              <Input type="number" required value={ewbForm.distanceKm} onChange={(e) => setEwbForm({ ...ewbForm, distanceKm: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Mode</label>
              <Select value={ewbForm.transportMode} onChange={(e) => setEwbForm({ ...ewbForm, transportMode: e.target.value as 'Road' })} className="mt-1">
                <option value="Road">Road</option>
                <option value="Rail">Rail</option>
                <option value="Air">Air</option>
                <option value="Ship">Ship</option>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEwbModalOpen(false)}>Cancel</Button>
            <Button type="submit">Generate E-Way Bill</Button>
          </div>
        </form>
      </Modal>

      <UpiQrCustomizerModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        org={workspace.organization}
        previewInvoiceNumber={existing?.invoiceNumber || 'PREVIEW'}
        previewAmount={existing?.balanceDue && existing.balanceDue > 0 ? existing.balanceDue : calc.grandTotal}
        currency={currency}
        onSaved={onRefresh}
      />
    </div>
  );
};
