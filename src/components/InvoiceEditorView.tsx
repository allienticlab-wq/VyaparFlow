import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FileCheck,
  Lock,
  PencilLine,
  Plus,
  Printer,
  QrCode,
  Share2,
  Trash2,
  Truck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import {
  calculateInvoiceTotals,
  formatINR,
  getStateByCode,
  GST_SLABS,
  INDIAN_STATES,
  validateGSTIN,
  type SupplyType,
} from '../shared/gst.ts';
import {
  calculatePinDistanceKm,
  extractIndianPincode,
  getDefaultPincodeForState,
} from '../shared/ewaybill-distance.ts';
import type { InvoiceRecord, NavView, Party, WorkspaceData } from '../types/app.ts';
import { INVOICE_TEMPLATES, InvoicePreviewSheet } from './InvoicePreviewTemplates.tsx';
import { NicEwayBillModal } from './NicEwayBillModal.tsx';
import { ShareModal } from './ShareModal.tsx';
import { UpiQrCustomizerModal } from './UpiQrCustomizerModal.tsx';
import { Button, Card, CHECKBOX_CLASS, Input, Modal, Select, Textarea } from './ui/primitives.tsx';

function addDaysToIso(isoDate: string, days: number): string {
  const base = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(base)) return isoDate;
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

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
  const defaultDue = addDaysToIso(today, defaultCustomer?.paymentTermsDays || 15);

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
  const [supplyType, setSupplyType] = useState<SupplyType>(
    (seedSource?.supplyType as SupplyType) ?? 'regular',
  );
  const [pricingMode, setPricingMode] = useState<'exclusive' | 'inclusive'>(
    seedSource?.pricingMode ?? 'exclusive',
  );
  const [isRcm, setIsRcm] = useState(seedSource?.isRcm ?? false);
  const [billDiscountType, setBillDiscountType] = useState<'percent' | 'amount'>(
    seedSource?.billDiscountType ?? 'percent',
  );
  const [billDiscountValue, setBillDiscountValue] = useState(seedSource?.billDiscountValue ?? 0);
  const [shippingCharges, setShippingCharges] = useState(seedSource?.shippingCharges ?? 0);
  const [adjustment, setAdjustment] = useState(seedSource?.adjustment ?? 0);
  const [tdsRate, setTdsRate] = useState(seedSource?.tdsRate ?? 0);
  const [tcsRate, setTcsRate] = useState(seedSource?.tcsRate ?? 0);
  const [templateId, setTemplateId] = useState(
    seedSource?.templateId ?? workspace.organization.invoiceTemplate ?? 'indigo-executive',
  );
  const [notes, setNotes] = useState(seedSource?.notes ?? workspace.organization.defaultNotes);
  const [terms, setTerms] = useState(seedSource?.terms ?? workspace.organization.defaultTerms);
  const [customFields, setCustomFields] = useState<Array<{ label: string; value: string }>>(
    seedSource?.customFields ?? [],
  );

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
          taxTreatment:
            (l.taxTreatment as 'taxable' | 'nil_rated' | 'exempt' | 'non_gst') || 'taxable',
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

  // Progressive disclosure toggles — keep the default create screen calm & minimal
  const hasNonDefaultExtras = Boolean(
    (seedSource?.billDiscountValue ?? 0) > 0 ||
      (seedSource?.shippingCharges ?? 0) > 0 ||
      (seedSource?.tdsRate ?? 0) > 0 ||
      (seedSource?.tcsRate ?? 0) > 0 ||
      (seedSource?.adjustment ?? 0) !== 0 ||
      (seedSource?.isRcm ?? false) ||
      (seedSource?.supplyType && seedSource.supplyType !== 'regular') ||
      (seedSource?.currency && seedSource.currency !== 'INR') ||
      (seedSource?.customFields?.length ?? 0) > 0,
  );
  const [showAdvanced, setShowAdvanced] = useState(hasNonDefaultExtras);
  const [showNotes, setShowNotes] = useState(Boolean(existing?.notes || existing?.terms));
  const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({});
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');

  const [saving, setSaving] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [ewbModalOpen, setEwbModalOpen] = useState(false);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [quickCustomer, setQuickCustomer] = useState({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    gstin: '',
    stateCode: workspace.organization.stateCode || '29',
  });

  const selectedParty = customers.find((c) => c.id === partyId);
  const activeBranch = workspace.branches.find((b) => b.id === branchId);
  const posState = getStateByCode(placeOfSupplyCode);
  const quickGstinCheck = quickCustomer.gstin.trim() ? validateGSTIN(quickCustomer.gstin) : null;
  const activeEwb =
    existing?.eWayBill?.ewbNo && existing.eWayBill.status !== 'cancelled' ? existing.eWayBill : null;
  const autoEwbRoute = calculatePinDistanceKm({
    fromPincode:
      workspace.organization.pincode ||
      extractIndianPincode(workspace.organization.address) ||
      getDefaultPincodeForState(workspace.organization.stateCode),
    toPincode:
      extractIndianPincode(selectedParty?.shippingAddress) ||
      extractIndianPincode(selectedParty?.billingAddress) ||
      getDefaultPincodeForState(placeOfSupplyCode || selectedParty?.stateCode),
    fromStateCode: workspace.organization.stateCode,
    toStateCode: placeOfSupplyCode || selectedParty?.stateCode,
  });

  const handleCustomerChange = (newId: number) => {
    setPartyId(newId);
    const p = customers.find((c) => c.id === newId);
    if (p) {
      setPlaceOfSupplyCode(p.stateCode || workspace.organization.stateCode);
      if (!existing && p.paymentTermsDays >= 0) {
        setDueDate(addDaysToIso(issueDate, p.paymentTermsDays));
      }
      if (p.gstTreatment === 'sez') setSupplyType('sez_with_lut');
      else if (p.gstTreatment === 'export') setSupplyType('export_with_lut');
      else setSupplyType('regular');
    }
  };

  const handleCreateQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustomer.name.trim()) {
      toast.error('Enter customer contact or business name');
      return;
    }
    if (quickCustomer.gstin.trim() && !quickGstinCheck?.valid) {
      toast.error(quickGstinCheck?.error || 'Invalid GSTIN');
      return;
    }
    setCreatingCustomer(true);
    try {
      const resp = await authFetch('/api/parties', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          kind: 'customer',
          name: quickCustomer.name.trim(),
          companyName: quickCustomer.companyName.trim(),
          phone: quickCustomer.phone.trim(),
          email: quickCustomer.email.trim(),
          gstin: quickCustomer.gstin.trim().toUpperCase(),
          stateCode: quickGstinCheck?.stateCode || quickCustomer.stateCode,
          gstTreatment: quickCustomer.gstin.trim() ? 'regular' : 'unregistered',
          paymentTermsDays: 15,
        }),
      });
      const created = (await resp.json()) as Party & { error?: string };
      if (!resp.ok) throw new Error(created.error || 'Could not add customer');
      toast.success(`Added ${created.companyName || created.name}`);
      setPartyId(created.id);
      setPlaceOfSupplyCode(created.stateCode || workspace.organization.stateCode);
      setNewCustomerOpen(false);
      setQuickCustomer({
        name: '',
        companyName: '',
        phone: '',
        email: '',
        gstin: '',
        stateCode: workspace.organization.stateCode || '29',
      });
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add customer');
    } finally {
      setCreatingCustomer(false);
    }
  };

  const handleCatalogPick = (idx: number, catalogId: number) => {
    if (!catalogId) return;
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

  const addLineRow = () => {
    setLines((prev) => [
      ...prev,
      {
        itemId: null,
        name: '',
        description: '',
        hsnSac: '9983',
        quantity: 1,
        unit: 'PCS',
        unitPrice: 0,
        discountType: 'percent' as const,
        discountValue: 0,
        gstRate: 18,
        cessRate: 0,
        taxTreatment: 'taxable' as const,
      },
    ]);
  };

  const duplicateLineRow = (idx: number) => {
    const source = lines[idx];
    if (!source) return;
    setLines((prev) => [...prev.slice(0, idx + 1), { ...source }, ...prev.slice(idx + 1)]);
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
      toast.error('Please select or add a customer');
      return;
    }
    if (lines.length === 0 || lines.every((l) => !l.name.trim())) {
      toast.error('Enter at least one item name');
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
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || 'Failed to save invoice');
      }
      const saved = (await resp.json()) as InvoiceRecord;
      toast.success(
        finalize ? `Invoice ${saved.invoiceNumber} issued!` : `Draft ${saved.invoiceNumber} saved`,
      );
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
      const d = (await resp.json().catch(() => ({}))) as { error?: string };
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
      const d = (await resp.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || 'IRN cancellation failed');
      return;
    }
    toast.success('e-Invoice IRN cancelled');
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

  const taxSummaryLabel =
    calc.taxMode === 'igst'
      ? 'IGST (Inter-state)'
      : calc.taxMode === 'cgst_sgst'
        ? 'CGST + SGST (Intra-state)'
        : calc.taxMode.replace('_', ' ').toUpperCase();

  return (
    <div className="space-y-4">
      {/* Clean Sticky Action Header */}
      <div className="sticky top-0 z-20 -mx-1 rounded-xl border border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-md shadow-xs dark:border-slate-800 dark:bg-slate-900/95 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => onNavigate('invoices')}>
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Invoices</span>
            </Button>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-base font-bold text-slate-900 dark:text-white">
                  {existing ? existing.invoiceNumber : 'Create Invoice'}
                </h1>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    <Lock className="h-3 w-3" />
                    <span>Issued</span>
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Total{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatINR(calc.grandTotal, currency)}
                </span>{' '}
                · {taxSummaryLabel}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile Edit / Preview Switcher */}
            <div className="flex xl:hidden items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMobilePane('edit')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  mobilePane === 'edit'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                <PencilLine className="h-3 w-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('preview')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  mobilePane === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>Preview</span>
              </button>
            </div>

            {existing && (
              <>
                <Button size="sm" variant="outline" onClick={() => setShareOpen(true)}>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share</span>
                </Button>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Print / PDF</span>
                </Button>
                {existing.isFinalized &&
                  workspace.organization.eInvoiceEnabled &&
                  !existing.eInvoice?.irn && (
                    <Button size="sm" variant="outline" onClick={handleGenerateIrn}>
                      <FileCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>IRN</span>
                    </Button>
                  )}
                {existing.eInvoice?.status === 'generated' && (
                  <Button size="sm" variant="outline" onClick={handleCancelIrn}>
                    <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    <span>Cancel IRN</span>
                  </Button>
                )}
                {existing.isFinalized && existing.status !== 'void' && (
                  <Button
                    size="sm"
                    variant={activeEwb ? 'outline' : 'primary'}
                    onClick={() => setEwbModalOpen(true)}
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {activeEwb ? `EWB ${activeEwb.ewbNo}` : 'NIC E-Way Bill'}
                    </span>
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
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => handleSubmit(false)}
                >
                  Save Draft
                </Button>
                <Button size="sm" disabled={saving} onClick={() => handleSubmit(true)}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving...' : 'Issue Invoice'}</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Finalized Invoice: One-Click NIC E-Way Bill Banner */}
      {existing?.isFinalized && existing.status !== 'void' && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print ${
            activeEwb
              ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/25'
              : 'border-indigo-200 bg-indigo-50/60 dark:border-indigo-900/60 dark:bg-indigo-950/25'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                activeEwb
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300'
              }`}
            >
              <Truck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              {activeEwb ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                      NIC E-Way Bill Active:
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {activeEwb.ewbNo}
                    </span>
                    <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                      Valid upto {activeEwb.validUpto}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    {activeEwb.distanceSource || `${activeEwb.fromPincode} → ${activeEwb.toPincode}`} ·{' '}
                    <span className="font-mono font-semibold">{activeEwb.distanceKm} km</span> · Veh{' '}
                    <span className="font-mono">{activeEwb.vehicleNo}</span> ({activeEwb.transporterName})
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    NIC E-Way Bill Ready · Auto-Distance {autoEwbRoute.distanceKm} km
                    {existing.grandTotal >= 50000 && ' (Mandatory ≥ ₹50,000)'}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    Route: {autoEwbRoute.fromLabel} → {autoEwbRoute.toLabel} · Est. validity{' '}
                    {autoEwbRoute.validDays} day(s) per Rule 138
                  </div>
                </>
              )}
            </div>
          </div>

          <Button
            size="sm"
            variant={activeEwb ? 'outline' : 'primary'}
            onClick={() => setEwbModalOpen(true)}
            className="shrink-0"
          >
            <Truck className="h-3.5 w-3.5" />
            <span>{activeEwb ? 'View / Manage E-Way Bill' : 'Generate NIC E-Way Bill'}</span>
          </Button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT: Simplified Guided Form */}
        <div
          className={`xl:col-span-6 space-y-4 no-print ${
            mobilePane === 'preview' ? 'hidden xl:block' : 'block'
          }`}
        >
          <fieldset disabled={isLocked} className="space-y-4 disabled:opacity-80">
            {/* Step 1: Customer & Dates */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    1
                  </span>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Customer &amp; Dates
                  </h2>
                </div>
                {!isLocked && (
                  <button
                    type="button"
                    onClick={() => setNewCustomerOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>New Customer</span>
                  </button>
                )}
              </div>

              <div>
                <Select
                  aria-label="Select customer"
                  value={partyId}
                  onChange={(e) => handleCustomerChange(Number(e.target.value))}
                  className="h-10 text-sm font-medium"
                >
                  {customers.length === 0 && <option value={0}>No customers yet — click New Customer</option>}
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName || c.name}
                      {c.gstin ? ` · ${c.gstin}` : ' · Consumer (B2C)'}
                    </option>
                  ))}
                </Select>
                {selectedParty && (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Place of supply:{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {posState ? `${posState.code} – ${posState.name}` : placeOfSupplyCode}
                    </span>
                    {' · '}Tax:{' '}
                    <span className="font-medium text-indigo-600 dark:text-indigo-400">
                      {taxSummaryLabel}
                    </span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Invoice Date
                  </label>
                  <Input
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Due Date
                    </label>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {[
                        { label: 'Today', days: 0 },
                        { label: '7d', days: 7 },
                        { label: '15d', days: 15 },
                        { label: '30d', days: 30 },
                      ].map((t) => {
                        const target = addDaysToIso(issueDate, t.days);
                        const active = dueDate === target;
                        return (
                          <button
                            key={t.label}
                            type="button"
                            onClick={() => setDueDate(target)}
                            className={`cursor-pointer font-medium transition-colors ${
                              active
                                ? 'text-indigo-600 dark:text-indigo-400 underline'
                                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <Input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1 h-9"
                  />
                </div>
              </div>
            </Card>

            {/* Step 2: Clean Items & Services */}
            <Card className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    2
                  </span>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Items &amp; Services
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPricingMode(pricingMode === 'exclusive' ? 'inclusive' : 'exclusive')
                  }
                  className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Prices {pricingMode === 'exclusive' ? 'exclude' : 'include'} GST
                </button>
              </div>

              <div className="space-y-3">
                {lines.map((line, idx) => {
                  const isExpanded = Boolean(expandedRows[idx]);
                  const hasExtras = line.discountValue > 0 || line.cessRate > 0;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-900/40"
                    >
                      {/* Row Top: Name + Catalog Picker + Actions */}
                      <div className="flex items-start gap-2">
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <div className="sm:col-span-7">
                            <Input
                              placeholder="Item or service description"
                              value={line.name}
                              onChange={(e) =>
                                setLines(
                                  lines.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l)),
                                )
                              }
                              className="h-9 bg-white text-sm font-medium dark:bg-slate-950"
                            />
                          </div>
                          {workspace.items.length > 0 && (
                            <div className="sm:col-span-5">
                              <Select
                                aria-label="Pick from catalog"
                                value={line.itemId ?? ''}
                                onChange={(e) => handleCatalogPick(idx, Number(e.target.value))}
                                className="h-9 bg-white text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-300"
                              >
                                <option value="">From catalog...</option>
                                {workspace.items.map((it) => (
                                  <option key={it.id} value={it.id}>
                                    {it.name} ({formatINR(it.salePrice)})
                                  </option>
                                ))}
                              </Select>
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 pt-1">
                          <button
                            type="button"
                            onClick={() => duplicateLineRow(idx)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            title="Duplicate item"
                            aria-label="Duplicate item"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={lines.length <= 1}
                            onClick={() =>
                              lines.length > 1 && setLines(lines.filter((_, i) => i !== idx))
                            }
                            className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 cursor-pointer dark:hover:bg-red-950/40"
                            title="Remove item"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Row Main: Qty · Rate · GST · Line Total */}
                      <div className="grid grid-cols-12 gap-2.5 items-end">
                        <div className="col-span-3 sm:col-span-2">
                          <label className="text-[11px] text-slate-500 dark:text-slate-400">Qty</label>
                          <Input
                            type="number"
                            min={0.01}
                            step="any"
                            value={line.quantity}
                            onChange={(e) =>
                              setLines(
                                lines.map((l, i) =>
                                  i === idx ? { ...l, quantity: Number(e.target.value) } : l,
                                ),
                              )
                            }
                            className="mt-0.5 h-9 bg-white font-mono text-xs dark:bg-slate-950"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-4">
                          <label className="text-[11px] text-slate-500 dark:text-slate-400">
                            Rate ({currency})
                          </label>
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={line.unitPrice}
                            onChange={(e) =>
                              setLines(
                                lines.map((l, i) =>
                                  i === idx ? { ...l, unitPrice: Number(e.target.value) } : l,
                                ),
                              )
                            }
                            className="mt-0.5 h-9 bg-white font-mono text-xs dark:bg-slate-950"
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-3">
                          <label className="text-[11px] text-slate-500 dark:text-slate-400">GST</label>
                          <Select
                            value={line.gstRate}
                            onChange={(e) =>
                              setLines(
                                lines.map((l, i) =>
                                  i === idx ? { ...l, gstRate: Number(e.target.value) } : l,
                                ),
                              )
                            }
                            className="mt-0.5 h-9 bg-white font-mono text-xs dark:bg-slate-950"
                          >
                            {GST_SLABS.map((s) => (
                              <option key={s} value={s}>
                                {s}%
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="col-span-12 sm:col-span-3 text-right pb-1.5">
                          <div className="text-[10px] text-slate-400">Amount</div>
                          <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatINR(calc.items[idx]?.lineTotal ?? 0, currency)}
                          </div>
                        </div>
                      </div>

                      {/* Subtle expandable HSN / Discount / Cess */}
                      <div className="flex items-center justify-between pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRows((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                          <span>
                            {isExpanded
                              ? 'Hide HSN / Discount'
                              : `HSN ${line.hsnSac || '—'}${hasExtras ? ` · Disc ${line.discountValue}%${line.cessRate ? ` · Cess ${line.cessRate}%` : ''}` : ' · Add Discount / HSN'}`}
                          </span>
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                          <div>
                            <label className="text-[10px] text-slate-500">HSN / SAC</label>
                            <Input
                              value={line.hsnSac}
                              onChange={(e) =>
                                setLines(
                                  lines.map((l, i) =>
                                    i === idx ? { ...l, hsnSac: e.target.value } : l,
                                  ),
                                )
                              }
                              className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-500">Discount (%)</label>
                            <Input
                              type="number"
                              min={0}
                              value={line.discountValue}
                              onChange={(e) =>
                                setLines(
                                  lines.map((l, i) =>
                                    i === idx ? { ...l, discountValue: Number(e.target.value) } : l,
                                  ),
                                )
                              }
                              className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-500">Cess (%)</label>
                            <Input
                              type="number"
                              min={0}
                              value={line.cessRate}
                              onChange={(e) =>
                                setLines(
                                  lines.map((l, i) =>
                                    i === idx ? { ...l, cessRate: Number(e.target.value) } : l,
                                  ),
                                )
                              }
                              className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={addLineRow}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/20"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Another Item</span>
              </button>
            </Card>

            {/* Step 3: Live Summary + Collapsible Extras */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                  3
                </span>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Summary &amp; Extras
                </h2>
              </div>

              {/* Clean Live Totals Box */}
              <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-xs dark:bg-slate-900/70">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Taxable Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(calc.taxableSubtotal, currency)}
                  </span>
                </div>
                {calc.cgstTotal > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>CGST</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.cgstTotal, currency)}
                    </span>
                  </div>
                )}
                {(calc.sgstTotal + calc.utgstTotal) > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>SGST / UTGST</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.sgstTotal + calc.utgstTotal, currency)}
                    </span>
                  </div>
                )}
                {calc.igstTotal > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>IGST</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.igstTotal, currency)}
                    </span>
                  </div>
                )}
                {calc.shippingCharges > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Shipping</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.shippingCharges, currency)}
                    </span>
                  </div>
                )}
                {calc.tdsAmount > 0 && (
                  <div className="flex justify-between text-amber-700 dark:text-amber-400">
                    <span>TDS ({tdsRate}%)</span>
                    <span className="font-mono tabular-nums">
                      −{formatINR(calc.tdsAmount, currency)}
                    </span>
                  </div>
                )}
                {calc.tcsAmount > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>TCS ({tcsRate}%)</span>
                    <span className="font-mono tabular-nums">
                      +{formatINR(calc.tcsAmount, currency)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Grand Total
                  </span>
                  <span className="font-mono text-lg font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
                    {formatINR(calc.grandTotal, currency)}
                  </span>
                </div>
              </div>

              {/* Clean Collapsible Toggles */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setShowNotes(!showNotes)}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-400 cursor-pointer"
                >
                  {showNotes ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  <span>{showNotes ? 'Hide Notes & Terms' : 'Add Notes / Terms'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-400 cursor-pointer"
                >
                  {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  <span>
                    {showAdvanced
                      ? 'Hide Adjustments & Tax Options'
                      : 'Discounts, Shipping, TDS/TCS & GST Options'}
                  </span>
                </button>
              </div>

              {showNotes && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">
                      Note to Customer
                    </label>
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Thank you for your business!"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">
                      Terms &amp; Conditions
                    </label>
                    <Textarea
                      value={terms}
                      onChange={(e) => setTerms(e.target.value)}
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
              )}

              {showAdvanced && (
                <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                  {/* Discounts, Shipping, TDS/TCS */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] text-slate-500">
                          Bill Disc ({billDiscountType === 'percent' ? '%' : '₹'})
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setBillDiscountType(billDiscountType === 'percent' ? 'amount' : 'percent')
                          }
                          className="text-[10px] text-indigo-600 cursor-pointer"
                        >
                          {billDiscountType === 'percent' ? '₹' : '%'}
                        </button>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        value={billDiscountValue}
                        onChange={(e) => setBillDiscountValue(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Shipping (₹)</label>
                      <Input
                        type="number"
                        min={0}
                        value={shippingCharges}
                        onChange={(e) => setShippingCharges(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">TDS (%)</label>
                      <Input
                        type="number"
                        min={0}
                        value={tdsRate}
                        onChange={(e) => setTdsRate(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">TCS (%)</label>
                      <Input
                        type="number"
                        min={0}
                        value={tcsRate}
                        onChange={(e) => setTcsRate(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Round Off</label>
                      <Input
                        type="number"
                        step="0.01"
                        value={adjustment}
                        onChange={(e) => setAdjustment(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* Branch / POS / Supply Type / Currency */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-500">Issuing Branch GSTIN</label>
                      <Select
                        value={branchId}
                        onChange={(e) => setBranchId(Number(e.target.value))}
                        className="mt-1 h-9 text-xs"
                      >
                        {workspace.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.seriesPrefix})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Place of Supply</label>
                      <Select
                        value={placeOfSupplyCode}
                        onChange={(e) => setPlaceOfSupplyCode(e.target.value)}
                        className="mt-1 h-9 text-xs"
                      >
                        {INDIAN_STATES.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.code} - {s.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Supply Type</label>
                      <Select
                        value={supplyType}
                        onChange={(e) => setSupplyType(e.target.value as SupplyType)}
                        className="mt-1 h-9 text-xs"
                      >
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
                      <label className="text-[11px] text-slate-500">Currency</label>
                      <Select
                        value={currency}
                        onChange={(e) => {
                          const c = e.target.value;
                          setCurrency(c);
                          const found = workspace.organization.currenciesConfig?.find(
                            (x) => x.code === c,
                          );
                          setExchangeRate(found?.rateToInr ?? 1);
                        }}
                        className="mt-1 h-9 text-xs"
                      >
                        {(
                          workspace.organization.currenciesConfig ?? [
                            { code: 'INR', symbol: '₹', rateToInr: 1 },
                          ]
                        ).map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} (₹{c.rateToInr})
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        className={CHECKBOX_CLASS}
                        checked={isRcm}
                        onChange={(e) => setIsRcm(e.target.checked)}
                      />
                      <span>Reverse Charge Applicable (RCM)</span>
                    </label>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setCustomFields([...customFields, { label: 'PO Number', value: '' }])
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Custom Field</span>
                    </Button>
                  </div>

                  {customFields.map((cf, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        placeholder="Field Label"
                        value={cf.label}
                        onChange={(e) =>
                          setCustomFields(
                            customFields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                          )
                        }
                        className="h-8 text-xs"
                      />
                      <Input
                        placeholder="Value"
                        value={cf.value}
                        onChange={(e) =>
                          setCustomFields(
                            customFields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)),
                          )
                        }
                        className="h-8 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setCustomFields(customFields.filter((_, j) => j !== i))}
                        className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove custom field"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </fieldset>
        </div>

        {/* RIGHT: Sticky Live Preview */}
        <div
          className={`xl:col-span-6 xl:sticky xl:top-20 space-y-3 ${
            mobilePane === 'edit' ? 'hidden xl:block' : 'block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Live Preview
            </span>
            <div className="flex flex-wrap items-center gap-2">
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
                aria-label="Invoice template"
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-48 h-8 text-xs"
              >
                {INVOICE_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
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

      {/* Quick Add Customer Modal */}
      <Modal
        open={newCustomerOpen}
        onOpenChange={setNewCustomerOpen}
        title="Quick Add Customer"
        description="Add a customer right here without leaving your invoice."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateQuickCustomer} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Customer Name *
            </label>
            <Input
              required
              autoFocus
              value={quickCustomer.name}
              onChange={(e) => setQuickCustomer({ ...quickCustomer, name: e.target.value })}
              placeholder="e.g. Rajesh Kumar"
              className="mt-1"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Company / Trade Name
            </label>
            <Input
              value={quickCustomer.companyName}
              onChange={(e) => setQuickCustomer({ ...quickCustomer, companyName: e.target.value })}
              placeholder="Optional"
              className="mt-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Phone</label>
              <Input
                value={quickCustomer.phone}
                onChange={(e) => setQuickCustomer({ ...quickCustomer, phone: e.target.value })}
                placeholder="+91..."
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Email</label>
              <Input
                type="email"
                value={quickCustomer.email}
                onChange={(e) => setQuickCustomer({ ...quickCustomer, email: e.target.value })}
                placeholder="name@company.com"
                className="mt-1"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                GSTIN (Optional)
              </label>
              <Input
                maxLength={15}
                value={quickCustomer.gstin}
                onChange={(e) => {
                  const up = e.target.value.toUpperCase();
                  const chk = validateGSTIN(up);
                  setQuickCustomer({
                    ...quickCustomer,
                    gstin: up,
                    stateCode: chk.stateCode || quickCustomer.stateCode,
                  });
                }}
                placeholder="29ABCDE1234F1Z5"
                className="mt-1 font-mono uppercase"
              />
              {quickGstinCheck && (
                <div
                  className={`mt-1 text-[10px] ${
                    quickGstinCheck.valid ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {quickGstinCheck.valid ? quickGstinCheck.stateName : quickGstinCheck.error}
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">State</label>
              <Select
                value={quickCustomer.stateCode}
                onChange={(e) => setQuickCustomer({ ...quickCustomer, stateCode: e.target.value })}
                className="mt-1"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setNewCustomerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingCustomer}>
              {creatingCustomer ? 'Adding...' : 'Add & Select'}
            </Button>
          </div>
        </form>
      </Modal>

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

      {/* NIC E-Way Bill Modal */}
      {existing && ewbModalOpen && (
        <NicEwayBillModal
          open={ewbModalOpen}
          onOpenChange={setEwbModalOpen}
          org={workspace.organization}
          invoice={existing}
          party={selectedParty}
          onSuccess={onRefresh}
          onPrint={() => window.print()}
        />
      )}

      <UpiQrCustomizerModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        org={workspace.organization}
        previewInvoiceNumber={existing?.invoiceNumber || 'PREVIEW'}
        previewAmount={
          existing?.balanceDue && existing.balanceDue > 0 ? existing.balanceDue : calc.grandTotal
        }
        currency={currency}
        onSaved={onRefresh}
      />
    </div>
  );
};
