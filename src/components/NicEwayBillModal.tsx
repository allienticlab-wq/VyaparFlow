import {
  CheckCircle2,
  Copy,
  MapPin,
  Navigation,
  Printer,
  RefreshCw,
  Route,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import {
  calculateEwayValidityDays,
  calculatePinDistanceKm,
  extractIndianPincode,
  getDefaultPincodeForState,
  validateIndianPincode,
  validateIndianVehicleNo,
} from '../shared/ewaybill-distance.ts';
import { formatINR, getStateByCode } from '../shared/gst.ts';
import type { InvoiceRecord, Organization, Party } from '../types/app.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, Input, Modal, Select } from './ui/primitives.tsx';

export const NicEwayBillModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  org: Organization;
  invoice: InvoiceRecord;
  party?: Party;
  onSuccess: () => void;
  onPrint?: () => void;
}> = ({ open, onOpenChange, org, invoice, party, onSuccess, onPrint }) => {
  const existingEwb = invoice.eWayBill;
  const hasActiveEwb = Boolean(existingEwb?.ewbNo && existingEwb?.status !== 'cancelled');

  const detectedFromPin = useMemo(
    () =>
      existingEwb?.fromPincode ||
      org.pincode ||
      extractIndianPincode(org.address) ||
      getDefaultPincodeForState(org.stateCode),
    [existingEwb?.fromPincode, org.pincode, org.address, org.stateCode],
  );

  const detectedToPin = useMemo(
    () =>
      existingEwb?.toPincode ||
      extractIndianPincode(party?.shippingAddress) ||
      extractIndianPincode(party?.billingAddress) ||
      getDefaultPincodeForState(invoice.placeOfSupplyCode || party?.stateCode),
    [
      existingEwb?.toPincode,
      party?.shippingAddress,
      party?.billingAddress,
      invoice.placeOfSupplyCode,
      party?.stateCode,
    ],
  );

  const [showGeneratorForm, setShowGeneratorForm] = useState(!hasActiveEwb);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('Data Entry Mistake');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [distanceManualOverride, setDistanceManualOverride] = useState(false);
  const [calculatingRemote, setCalculatingRemote] = useState(false);

  const [form, setForm] = useState({
    supplyType: (existingEwb?.supplyType as 'Outward' | 'Inward') || 'Outward',
    subSupplyType: existingEwb?.subSupplyType || 'Supply',
    docType: existingEwb?.docType || 'Tax Invoice',
    fromPincode: detectedFromPin,
    toPincode: detectedToPin,
    transportMode: (existingEwb?.transportMode as 'Road' | 'Rail' | 'Air' | 'Ship') || 'Road',
    vehicleType: (existingEwb?.vehicleType as 'Regular' | 'ODC') || 'Regular',
    transporterName: existingEwb?.transporterName || 'SafeExpress Logistics India',
    transporterId: existingEwb?.transporterId || '29AABCS9999K1Z5',
    vehicleNo: existingEwb?.vehicleNo || 'KA01MX8421',
    transporterDocNo: existingEwb?.transporterDocNo || '',
    transporterDocDate: existingEwb?.transporterDocDate || new Date().toISOString().slice(0, 10),
    distanceKm: existingEwb?.distanceKm || 0,
  });

  const liveDistance = useMemo(
    () =>
      calculatePinDistanceKm({
        fromPincode: form.fromPincode,
        toPincode: form.toPincode,
        fromStateCode: org.stateCode,
        toStateCode: invoice.placeOfSupplyCode || party?.stateCode,
        vehicleType: form.vehicleType,
      }),
    [form.fromPincode, form.toPincode, form.vehicleType, org.stateCode, invoice.placeOfSupplyCode, party?.stateCode],
  );

  // Sync defaults & auto-calculate distance whenever modal opens for an invoice
  useEffect(() => {
    if (!open) return;
    setShowGeneratorForm(!hasActiveEwb);
    setShowCancelConfirm(false);
    setDistanceManualOverride(false);
    const auto = calculatePinDistanceKm({
      fromPincode: detectedFromPin,
      toPincode: detectedToPin,
      fromStateCode: org.stateCode,
      toStateCode: invoice.placeOfSupplyCode || party?.stateCode,
      vehicleType: (existingEwb?.vehicleType as 'Regular' | 'ODC') || 'Regular',
    });
    setForm({
      supplyType: (existingEwb?.supplyType as 'Outward' | 'Inward') || 'Outward',
      subSupplyType: existingEwb?.subSupplyType || 'Supply',
      docType: existingEwb?.docType || 'Tax Invoice',
      fromPincode: detectedFromPin,
      toPincode: detectedToPin,
      transportMode: (existingEwb?.transportMode as 'Road' | 'Rail' | 'Air' | 'Ship') || 'Road',
      vehicleType: (existingEwb?.vehicleType as 'Regular' | 'ODC') || 'Regular',
      transporterName: existingEwb?.transporterName || 'SafeExpress Logistics India',
      transporterId: existingEwb?.transporterId || '29AABCS9999K1Z5',
      vehicleNo: existingEwb?.vehicleNo || 'KA01MX8421',
      transporterDocNo: existingEwb?.transporterDocNo || '',
      transporterDocDate: existingEwb?.transporterDocDate || new Date().toISOString().slice(0, 10),
      distanceKm: existingEwb?.distanceKm || auto.distanceKm,
    });
  }, [open, invoice.id, hasActiveEwb, detectedFromPin, detectedToPin, org.stateCode, invoice.placeOfSupplyCode, party?.stateCode, existingEwb]);

  // Auto-recalculate distance when PINs or vehicle type change unless manually overridden
  useEffect(() => {
    if (!open || distanceManualOverride) return;
    setForm((prev) =>
      prev.distanceKm === liveDistance.distanceKm
        ? prev
        : { ...prev, distanceKm: liveDistance.distanceKm },
    );
  }, [open, distanceManualOverride, liveDistance.distanceKm]);

  const handleRecalculateFromServer = async () => {
    if (!validateIndianPincode(form.fromPincode) || !validateIndianPincode(form.toPincode)) {
      toast.error('Enter valid 6-digit Indian PIN codes for both Dispatch From and Ship To');
      return;
    }
    setCalculatingRemote(true);
    try {
      const qs = new URLSearchParams({
        fromPincode: form.fromPincode.trim(),
        toPincode: form.toPincode.trim(),
        fromState: org.stateCode || '',
        toState: invoice.placeOfSupplyCode || party?.stateCode || '',
        vehicleType: form.vehicleType,
      });
      const resp = await authFetch(`/api/e-way-bill/distance?${qs.toString()}`, {
        orgId: org.id,
      });
      if (!resp.ok) throw new Error('Distance calculation failed');
      const data = (await resp.json()) as { distanceKm: number; fromLabel: string; toLabel: string };
      setDistanceManualOverride(false);
      setForm((prev) => ({ ...prev, distanceKm: data.distanceKm }));
      toast.success(`Auto-calculated ${data.distanceKm} km (${data.fromLabel} → ${data.toLabel})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to calculate distance');
    } finally {
      setCalculatingRemote(false);
    }
  };

  const validityPreview = useMemo(
    () => calculateEwayValidityDays(form.distanceKm || liveDistance.distanceKm, form.vehicleType),
    [form.distanceKm, liveDistance.distanceKm, form.vehicleType],
  );
  const previewValidUpto = useMemo(
    () => new Date(Date.now() + validityPreview.validDays * 86_400_000).toISOString().slice(0, 10),
    [validityPreview.validDays],
  );

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateIndianPincode(form.fromPincode)) {
      toast.error('Enter a valid 6-digit Dispatch From PIN code');
      return;
    }
    if (!validateIndianPincode(form.toPincode)) {
      toast.error('Enter a valid 6-digit Ship To PIN code');
      return;
    }
    if (form.transportMode === 'Road' && !validateIndianVehicleNo(form.vehicleNo)) {
      toast.error('Enter a valid Indian Vehicle Number (e.g. KA01MX8421)');
      return;
    }
    setSubmitting(true);
    try {
      const resp = await authFetch(`/api/invoices/${invoice.id}/e-way-bill`, {
        method: 'POST',
        orgId: org.id,
        body: JSON.stringify({
          ...form,
          distanceKm: Number(form.distanceKm) || liveDistance.distanceKm,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string; eWayBill?: { ewbNo?: string } };
      if (!resp.ok) {
        throw new Error(data.error || 'NIC E-Way Bill generation failed');
      }
      toast.success(`NIC E-Way Bill ${data.eWayBill?.ewbNo || ''} generated`);
      setShowGeneratorForm(false);
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'E-Way Bill generation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelEwb = async () => {
    setCancelling(true);
    try {
      const resp = await authFetch(`/api/invoices/${invoice.id}/e-way-bill/cancel`, {
        method: 'POST',
        orgId: org.id,
        body: JSON.stringify({ reason: cancelReason }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Cancellation failed');
      }
      toast.success('NIC E-Way Bill cancelled');
      setShowCancelConfirm(false);
      setShowGeneratorForm(true);
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cancellation failed');
    } finally {
      setCancelling(false);
    }
  };

  const posState = getStateByCode(invoice.placeOfSupplyCode);
  const fromState = getStateByCode(org.stateCode);
  const isOverThreshold = invoice.grandTotal >= 50000;
  const fromPinValid = validateIndianPincode(form.fromPincode);
  const toPinValid = validateIndianPincode(form.toPincode);
  const vehicleValid = form.transportMode !== 'Road' || validateIndianVehicleNo(form.vehicleNo);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="NIC E-Way Bill (Part A & Part B)"
      description={`Invoice ${invoice.invoiceNumber} · ${formatINR(invoice.grandTotal, invoice.currency)}`}
      maxWidth="max-w-2xl"
    >
      {hasActiveEwb && !showGeneratorForm && existingEwb ? (
        <div className="space-y-4">
          {/* Active EWB Slip */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Active NIC E-Way Bill</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {existingEwb.ewbNo}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(existingEwb.ewbNo || '');
                      toast.success('E-Way Bill number copied');
                    }}
                    className="rounded-md p-1 text-slate-500 hover:bg-white/80 hover:text-slate-900 dark:hover:bg-slate-800 cursor-pointer"
                    title="Copy EWB Number"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Generated: <span className="font-mono font-semibold">{existingEwb.ewbDate}</span> · Valid Upto:{' '}
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                    {existingEwb.validUpto}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-1.5 shadow-2xs">
                <QrCodeCanvas
                  value={`EWB:${existingEwb.ewbNo}|GSTIN:${org.gstin}|INV:${invoice.invoiceNumber}|VAL:${invoice.grandTotal}|DIST:${existingEwb.distanceKm || 0}`}
                  size={84}
                  alt="NIC E-Way Bill QR"
                />
              </div>
            </div>
          </div>

          {/* Part A & Part B Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Part A — Consignment &amp; Route
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Dispatch PIN:</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {existingEwb.fromPincode || detectedFromPin}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Ship To PIN:</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {existingEwb.toPincode || detectedToPin}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Approx Distance:</span>
                <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                  {existingEwb.distanceKm} km
                </span>
              </div>
              {existingEwb.distanceSource && (
                <div className="text-[11px] text-slate-500 truncate" title={existingEwb.distanceSource}>
                  {existingEwb.distanceSource}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Part B — Transport Details
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Mode / Type:</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {existingEwb.transportMode || 'Road'} · {existingEwb.vehicleType || 'Regular'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Vehicle No:</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {existingEwb.vehicleNo}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Transporter:</span>
                <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[160px]">
                  {existingEwb.transporterName}
                </span>
              </div>
              {existingEwb.transporterId && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Transporter ID:</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {existingEwb.transporterId}
                  </span>
                </div>
              )}
            </div>
          </div>

          {showCancelConfirm && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 space-y-3 dark:border-red-900/50 dark:bg-red-950/25">
              <div className="text-xs font-semibold text-red-800 dark:text-red-300">
                Cancel NIC E-Way Bill (allowed within 24 hours of generation)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                <Select value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className="h-9 text-xs">
                  <option value="Data Entry Mistake">Data Entry Mistake</option>
                  <option value="Order Cancelled">Order Cancelled</option>
                  <option value="Duplicate">Duplicate</option>
                  <option value="Others">Others</option>
                </Select>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" onClick={() => setShowCancelConfirm(false)}>
                    Keep Active
                  </Button>
                  <Button size="sm" variant="danger" disabled={cancelling} onClick={handleCancelEwb}>
                    {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setShowGeneratorForm(true)}>
                <Truck className="h-3.5 w-3.5" />
                <span>Update Part-B / Re-issue</span>
              </Button>
              {!showCancelConfirm && (
                <Button size="sm" variant="ghost" onClick={() => setShowCancelConfirm(true)} className="text-red-600 hover:text-red-700">
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Cancel EWB</span>
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              {onPrint && (
                <Button
                  size="sm"
                  onClick={() => {
                    onOpenChange(false);
                    setTimeout(() => onPrint(), 150);
                  }}
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print Invoice + EWB</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleGenerate} className="space-y-4">
          {existingEwb?.status === 'cancelled' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              Previous E-Way Bill <span className="font-mono font-semibold">{existingEwb.ewbNo}</span> was cancelled ({existingEwb.cancelReason}). Generate a fresh E-Way Bill below.
            </div>
          )}

          {/* Part A: Pre-populated Dispatch & Threshold Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Part A · Auto-Filled from Finalized Invoice
              </span>
              {isOverThreshold ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Rule 138 Mandatory (&ge; ₹50,000)</span>
                </span>
              ) : (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Optional below ₹50,000 (allowed for voluntary / interstate goods)
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div>
                <div className="text-[10px] text-slate-500">Supplier GSTIN</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                  {org.gstin || 'URP'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">{fromState?.name || org.city}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Recipient GSTIN</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                  {party?.gstin || 'URP / B2C'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {posState ? `${posState.code}-${posState.name}` : invoice.placeOfSupplyCode}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Document Value</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">
                  {formatINR(invoice.grandTotal, invoice.currency)}
                </div>
                <div className="text-[10px] text-slate-500">{invoice.items.length} HSN line(s)</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Supply Sub-Type</div>
                <Select
                  value={form.subSupplyType}
                  onChange={(e) => setForm({ ...form, subSupplyType: e.target.value })}
                  className="mt-0.5 h-7 text-xs px-2"
                >
                  <option value="Supply">Outward Supply</option>
                  <option value="Export">Export</option>
                  <option value="Job Work">Job Work</option>
                  <option value="SKD/CKD/Lots">SKD / CKD / Lots</option>
                  <option value="Recipient Not Known">Recipient Not Known</option>
                </Select>
              </div>
            </div>
          </div>

          {/* PIN-to-PIN Distance Auto-Calculation */}
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 dark:border-indigo-900/50 dark:bg-indigo-950/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                <Route className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>NIC PIN-to-PIN Distance Auto-Calculation</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRecalculateFromServer}
                disabled={calculatingRemote}
                className="h-7 text-[11px] bg-white dark:bg-slate-900"
              >
                <RefreshCw className={`h-3 w-3 ${calculatingRemote ? 'animate-spin' : ''}`} />
                <span>Recalculate</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-slate-400" />
                  <span>Dispatch From PIN *</span>
                </label>
                <Input
                  required
                  maxLength={6}
                  value={form.fromPincode}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setDistanceManualOverride(false);
                    setForm({ ...form, fromPincode: v });
                  }}
                  placeholder="560100"
                  className="mt-1 font-mono"
                />
                {form.fromPincode && !fromPinValid && (
                  <div className="mt-0.5 text-[10px] text-red-600">Enter valid 6-digit PIN</div>
                )}
              </div>

              <div>
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <Navigation className="h-3 w-3 text-slate-400" />
                  <span>Ship To PIN *</span>
                </label>
                <Input
                  required
                  maxLength={6}
                  value={form.toPincode}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setDistanceManualOverride(false);
                    setForm({ ...form, toPincode: v });
                  }}
                  placeholder="411057"
                  className="mt-1 font-mono"
                />
                {form.toPincode && !toPinValid && (
                  <div className="mt-0.5 text-[10px] text-red-600">Enter valid 6-digit PIN</div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Approx Distance (km) *
                  </label>
                  {distanceManualOverride && (
                    <button
                      type="button"
                      onClick={() => {
                        setDistanceManualOverride(false);
                        setForm((prev) => ({ ...prev, distanceKm: liveDistance.distanceKm }));
                      }}
                      className="text-[10px] font-medium text-indigo-600 hover:underline cursor-pointer"
                    >
                      Use auto ({liveDistance.distanceKm})
                    </button>
                  )}
                </div>
                <Input
                  type="number"
                  required
                  min={1}
                  max={5000}
                  value={form.distanceKm}
                  onChange={(e) => {
                    setDistanceManualOverride(true);
                    setForm({ ...form, distanceKm: Math.max(1, Number(e.target.value) || 0) });
                  }}
                  className="mt-1 font-mono font-semibold"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-2 text-[11px] text-slate-700 dark:bg-slate-900/70 dark:text-slate-300">
              <div>
                Route: <span className="font-semibold text-slate-900 dark:text-white">{liveDistance.fromLabel}</span>{' '}
                → <span className="font-semibold text-slate-900 dark:text-white">{liveDistance.toLabel}</span>
              </div>
              <div className="font-mono text-indigo-700 dark:text-indigo-300 font-semibold">
                Valid {validityPreview.validDays} day(s) · upto {previewValidUpto} ({validityPreview.kmPerDayRule} km/day)
              </div>
            </div>
          </div>

          {/* Part B: Transporter & Vehicle Details */}
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Part B · Transporter &amp; Vehicle Details
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Transporter Name *
                </label>
                <Input
                  required
                  value={form.transporterName}
                  onChange={(e) => setForm({ ...form, transporterName: e.target.value })}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Transporter GSTIN / TRANSIN
                </label>
                <Input
                  maxLength={15}
                  value={form.transporterId}
                  onChange={(e) =>
                    setForm({ ...form, transporterId: e.target.value.toUpperCase() })
                  }
                  placeholder="29AABCS9999K1Z5"
                  className="mt-1 font-mono uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Transport Mode
                </label>
                <Select
                  value={form.transportMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      transportMode: e.target.value as 'Road' | 'Rail' | 'Air' | 'Ship',
                    })
                  }
                  className="mt-1"
                >
                  <option value="Road">Road</option>
                  <option value="Rail">Rail</option>
                  <option value="Air">Air</option>
                  <option value="Ship">Ship</option>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Vehicle Type
                </label>
                <Select
                  value={form.vehicleType}
                  onChange={(e) => {
                    setDistanceManualOverride(false);
                    setForm({ ...form, vehicleType: e.target.value as 'Regular' | 'ODC' });
                  }}
                  className="mt-1"
                >
                  <option value="Regular">Regular (200 km/day)</option>
                  <option value="ODC">Over Dimensional Cargo (20 km/day)</option>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Vehicle Number *
                </label>
                <Input
                  required
                  value={form.vehicleNo}
                  onChange={(e) =>
                    setForm({ ...form, vehicleNo: e.target.value.toUpperCase() })
                  }
                  placeholder="KA01MX8421"
                  className="mt-1 font-mono uppercase"
                />
                {form.vehicleNo && !vehicleValid && (
                  <div className="mt-0.5 text-[10px] text-amber-600">Format e.g. KA01MX8421</div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  LR / RR / Airway Bill No (Optional)
                </label>
                <Input
                  value={form.transporterDocNo}
                  onChange={(e) => setForm({ ...form, transporterDocNo: e.target.value })}
                  placeholder="LR-2026-8410"
                  className="mt-1 font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Transport Doc Date
                </label>
                <Input
                  type="date"
                  value={form.transporterDocDate}
                  onChange={(e) => setForm({ ...form, transporterDocDate: e.target.value })}
                  className="mt-1"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {hasActiveEwb ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowGeneratorForm(false)}>
                Back to Active EWB
              </Button>
            ) : (
              <span className="text-[11px] text-slate-500">
                1-click NIC E-Way Bill generation &amp; invoice attach
              </span>
            )}
            <div className="flex gap-2 ml-auto">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                <Truck className="h-4 w-4" />
                <span>{submitting ? 'Generating...' : hasActiveEwb ? 'Update NIC E-Way Bill' : 'Generate NIC E-Way Bill'}</span>
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
};
