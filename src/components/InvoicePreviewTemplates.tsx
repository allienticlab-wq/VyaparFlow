import React from 'react';
import {
  buildUpiUri,
  calculateInvoiceTotals,
  formatINR,
  getStateByCode,
  type SupplyType,
} from '../shared/gst.ts';
import {
  normalizeInvoiceStyle,
  resolveBodyFontCss,
  resolveHeadingFontCss,
  useInvoiceStyle,
  type InvoiceStyle,
} from '../lib/invoice-style.ts';
import { useUpiQrStyle } from '../lib/upi-qr-style.ts';
import type { Organization, Party } from '../types/app.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';

export const INVOICE_TEMPLATES = [
  { id: 'modern-blue-banner', name: 'Modern Blue Showcase' },
  { id: 'gst-boxed-hsn', name: 'GST Boxed Grid (HSN Table)' },
  { id: 'consulting-clean-pro', name: 'Clean Consulting Executive' },
  { id: 'retail-minimal-clean', name: 'Minimal Retail & E-Commerce' },
  { id: 'indigo-executive', name: 'Indigo Executive' },
  { id: 'classic-gst', name: 'Classic GST Ledger' },
  { id: 'modern-minimal', name: 'Modern Minimal' },
  { id: 'compact-retail', name: 'Compact A5 / Retail' },
  { id: 'detailed-export', name: 'Detailed HSN & Tax Summary' },
  { id: 'emerald-ledger', name: 'Emerald Trade Ledger' },
  { id: 'obsidian-pro', name: 'Obsidian Pro Header' },
  { id: 'saffron-retail', name: 'Saffron Merchant Bill' },
  { id: 'corporate-bordered', name: 'Corporate Audit Boxed' },
  { id: 'thermal-80mm', name: '80mm Thermal POS Receipt' },
] as const;

export interface PreviewDocumentData {
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  placeOfSupplyCode: string;
  supplyType: string;
  pricingMode: 'exclusive' | 'inclusive';
  isRcm: boolean;
  isComposition: boolean;
  billDiscountType: 'percent' | 'amount';
  billDiscountValue: number;
  shippingCharges: number;
  shippingGstRate: number;
  adjustment: number;
  tdsRate: number;
  tcsRate: number;
  notes: string;
  terms: string;
  templateId: string;
  balanceDue?: number;
  customFields?: Array<{ label: string; value: string }>;
  eInvoice?: { irn?: string; ackNo?: string; signedQr?: string; status?: string } | null;
  eWayBill?: {
    ewbNo?: string;
    ewbDate?: string;
    vehicleNo?: string;
    transporterName?: string;
    validUpto?: string;
    distanceKm?: number;
    status?: string;
  } | null;
  items: Array<{
    name: string;
    description?: string;
    hsnSac: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    discountType?: 'percent' | 'amount';
    discountValue?: number;
    gstRate: number;
    cessRate?: number;
    taxTreatment?: 'taxable' | 'nil_rated' | 'exempt' | 'non_gst';
  }>;
}

function formatDisplayDate(iso: string): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m) - 1;
  if (idx < 0 || idx > 11) return iso;
  return `${d} ${months[idx]} ${y}`;
}

const DigitalSignatureSeal: React.FC<{ color?: string }> = ({ color = '#1e3a8a' }) => (
  <svg viewBox="0 0 110 110" className="h-16 w-16 ml-auto opacity-90" aria-hidden="true">
    <circle cx="55" cy="55" r="48" fill="none" stroke={color} strokeWidth="2.5" />
    <circle cx="55" cy="55" r="38" fill="none" stroke={color} strokeWidth="1" strokeDasharray="3 2" />
    <text
      x="55"
      y="30"
      textAnchor="middle"
      fill={color}
      fontSize="7.5"
      fontWeight="700"
      letterSpacing="1.2"
    >
      AUTHORISED
    </text>
    <rect x="13" y="44" width="84" height="22" rx="4" fill="#ffffff" stroke={color} strokeWidth="1.5" />
    <text
      x="55"
      y="58.5"
      textAnchor="middle"
      fill={color}
      fontSize="10.5"
      fontWeight="800"
      letterSpacing="0.8"
    >
      SIGNATURE
    </text>
    <text
      x="55"
      y="84"
      textAnchor="middle"
      fill={color}
      fontSize="7.5"
      fontWeight="700"
      letterSpacing="1.2"
    >
      DIGITALLY SIGNED
    </text>
  </svg>
);

export interface InvoicePreviewSheetProps {
  org: Organization;
  party?: Party;
  doc: PreviewDocumentData;
  accentColor?: string;
  copyLabel?: string;
  paperSize?: 'a4' | 'a5' | 'thermal80' | 'thermal58';
  invoiceStyle?: Partial<InvoiceStyle>;
  showPlatformBranding?: boolean;
}

export const InvoicePreviewSheet: React.FC<InvoicePreviewSheetProps> = (props) => {
  const savedStyle = useInvoiceStyle(props.org.id);
  const resolvedStyle = normalizeInvoiceStyle({
    ...savedStyle,
    ...(props.invoiceStyle ?? {}),
  });
  const showBranding = props.showPlatformBranding ?? Boolean(props.org.showPlatformBranding);
  const isThermalSheet =
    props.paperSize === 'thermal80' ||
    props.paperSize === 'thermal58' ||
    props.doc.templateId === 'thermal-80mm';
  const fontVars = {
    '--inv-heading-font': resolveHeadingFontCss(resolvedStyle),
    '--inv-body-font': resolveBodyFontCss(resolvedStyle),
  } as React.CSSProperties;

  return (
    <div className="invoice-font-scope" style={fontVars}>
      <InvoicePreviewSheetInner {...props} resolvedStyle={resolvedStyle} showBranding={showBranding} />
      {showBranding && !isThermalSheet && (
        <div
          className={`mt-2 flex items-center justify-center gap-1.5 border-t border-slate-200/80 pt-2 pb-1 text-[10px] text-slate-500 print-section-avoid ${
            props.paperSize === 'a5' ? 'max-w-[560px] mx-auto' : ''
          }`}
        >
          <span
            aria-hidden="true"
            className="inline-block h-1.5 w-1.5 rounded-full bg-indigo-600/80"
          />
          <span>Powered by</span>
          <span className="font-semibold tracking-tight text-slate-700">VyaparFlow</span>
          <span className="text-slate-300">·</span>
          <span className="text-slate-400">GST Billing &amp; Invoicing</span>
        </div>
      )}
    </div>
  );
};

const InvoicePreviewSheetInner: React.FC<
  InvoicePreviewSheetProps & { resolvedStyle: InvoiceStyle; showBranding: boolean }
> = ({ org, party, doc, accentColor, copyLabel, paperSize, resolvedStyle, showBranding }) => {
  const brandColor = accentColor || org.brandColor || '#4f46e5';
  const copyBadgeText =
    copyLabel === 'original'
      ? 'ORIGINAL FOR RECIPIENT'
      : copyLabel === 'duplicate'
        ? 'DUPLICATE FOR TRANSPORTER'
        : copyLabel === 'triplicate'
          ? 'TRIPLICATE FOR SUPPLIER'
          : copyLabel && copyLabel !== 'none'
            ? copyLabel
            : '';
  const sizeClass =
    paperSize === 'a5'
      ? 'print-page-a5 max-w-[560px] mx-auto'
      : paperSize === 'thermal58'
        ? 'print-thermal-58 max-w-[240px] mx-auto'
        : paperSize === 'thermal80'
          ? 'print-thermal-80 max-w-[330px] mx-auto'
          : 'print-page-a4';
  const copyRibbon = copyBadgeText ? (
    <div className="flex items-center justify-end mb-1.5 print-section-avoid">
      <span
        className="inline-block rounded border px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase"
        style={{ borderColor: brandColor, color: brandColor }}
      >
        {copyBadgeText}
      </span>
    </div>
  ) : null;
  const calc = calculateInvoiceTotals({
    supplierStateCode: org.stateCode || '29',
    placeOfSupplyCode: doc.placeOfSupplyCode || org.stateCode || '29',
    supplyType: (doc.supplyType as SupplyType) || 'regular',
    isComposition: doc.isComposition || org.isComposition,
    pricingMode: doc.pricingMode,
    isRcm: doc.isRcm,
    billDiscountType: doc.billDiscountType,
    billDiscountValue: doc.billDiscountValue,
    shippingCharges: doc.shippingCharges,
    shippingGstRate: doc.shippingGstRate,
    adjustment: doc.adjustment,
    tdsRate: doc.tdsRate,
    tcsRate: doc.tcsRate,
    items: doc.items,
  });

  const qrStyle = useUpiQrStyle(org.id);
  const posState = getStateByCode(doc.placeOfSupplyCode);
  const posLabel = posState ? `${posState.code}-${posState.name.toUpperCase()}` : doc.placeOfSupplyCode;
  const orgState = getStateByCode(org.stateCode);
  const payableAmount =
    doc.balanceDue !== undefined && doc.balanceDue > 0 ? doc.balanceDue : calc.grandTotal;
  const amountPaid =
    doc.balanceDue !== undefined
      ? Math.max(0, Math.round((calc.grandTotal - doc.balanceDue) * 100) / 100)
      : 0;
  const totalQty = calc.items.reduce((s, i) => s + i.quantity, 0);
  const totalDiscountAmount = calc.items.reduce((s, i) => s + i.itemDiscountAmount, 0) + calc.billDiscountTotal;

  const upiUri = buildUpiUri({
    vpa: org.upiVpa || 'business@okicici',
    payeeName: org.upiPayeeName || org.name,
    amount: payableAmount,
    invoiceNumber: doc.invoiceNumber || 'INV',
    includeAmount: qrStyle.showAmount,
  });

  const forceThermal = paperSize === 'thermal80' || paperSize === 'thermal58';

  // Render compact thermal receipt early whenever user picks 58mm/80mm paper size
  if (forceThermal || doc.templateId === 'thermal-80mm') {
    const is58 = paperSize === 'thermal58' || (!paperSize && resolvedStyle.thermalWidth === '58mm');
    const hdr = resolvedStyle.thermalHeader;
    const widthClass = is58
      ? 'print-thermal-58 max-w-[240px] p-3 text-[10px]'
      : 'print-thermal-80 max-w-[330px] p-4 text-[11px]';

    return (
      <div className={`print-only-sheet bg-white text-slate-900 rounded-xl border border-slate-300 shadow-xs mx-auto space-y-2 ${widthClass}`}>
        {/* Thermal Header Variant */}
        {hdr === 'ultra-compact' ? (
          <div className="border-b border-dashed border-slate-400 pb-1.5">
            <div className="flex items-baseline justify-between gap-2 bg-slate-100 px-2 py-1 rounded-xs">
              <span className="inv-heading font-bold tracking-tight truncate">
                {org.name}
              </span>
              {org.gstin && (
                <span className="font-mono text-[9px] text-slate-600 shrink-0">
                  {is58 ? org.gstin : `GSTIN ${org.gstin}`}
                </span>
              )}
            </div>
            {resolvedStyle.thermalTagline && (
              <div className="mt-0.5 text-center text-[9px] text-slate-500 truncate">
                {resolvedStyle.thermalTagline}
              </div>
            )}
            {(resolvedStyle.thermalShowAddress || resolvedStyle.thermalShowContact) && (
              <div className="mt-0.5 text-center text-[9px] text-slate-500 truncate">
                {[
                  resolvedStyle.thermalShowAddress ? [org.city, org.pincode].filter(Boolean).join('-') : '',
                  resolvedStyle.thermalShowContact && org.phone ? `Ph:${org.phone}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </div>
        ) : hdr === 'compact' ? (
          <div className="text-center border-b border-dashed border-slate-400 pb-1.5 space-y-0.5">
            {resolvedStyle.thermalShowLogo && org.logoUrl && (
              <img
                src={org.logoUrl}
                alt={org.name}
                referrerPolicy="no-referrer"
                className={`${is58 ? 'h-7 w-7' : 'h-8 w-8'} mx-auto rounded object-contain mb-0.5`}
              />
            )}
            <div className={`inv-heading font-bold leading-tight ${is58 ? 'text-xs' : 'text-sm'}`}>
              {org.name}
            </div>
            {resolvedStyle.thermalTagline && (
              <div className="text-[9px] font-medium" style={{ color: brandColor }}>
                {resolvedStyle.thermalTagline}
              </div>
            )}
            <div className="text-[9px] text-slate-600">
              {[
                org.gstin ? `GSTIN: ${org.gstin}` : '',
                resolvedStyle.thermalShowContact && org.phone ? `Ph: ${org.phone}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {resolvedStyle.thermalShowAddress && (org.city || org.address) && (
              <div className="text-[9px] text-slate-500 truncate">
                {[org.city, org.pincode].filter(Boolean).join(' - ') || org.address}
              </div>
            )}
          </div>
        ) : (
          <div className="text-center border-b border-dashed border-slate-400 pb-2 space-y-0.5">
            {resolvedStyle.thermalShowLogo && org.logoUrl && (
              <img
                src={org.logoUrl}
                alt={org.name}
                referrerPolicy="no-referrer"
                className={`${is58 ? 'h-9 w-9' : 'h-11 w-11'} mx-auto rounded object-contain mb-1`}
              />
            )}
            <div className={`inv-heading font-bold uppercase tracking-wide ${is58 ? 'text-xs' : 'text-sm'}`}>
              {org.legalName || org.name}
            </div>
            {resolvedStyle.thermalTagline && (
              <div className="text-[9.5px] font-medium" style={{ color: brandColor }}>
                {resolvedStyle.thermalTagline}
              </div>
            )}
            {resolvedStyle.thermalShowAddress && (
              <div className="text-[9.5px] text-slate-600">
                {[org.address, org.city, org.pincode].filter(Boolean).join(', ')}
              </div>
            )}
            {org.gstin && <div className="text-[9.5px] font-mono font-semibold">GSTIN: {org.gstin}</div>}
            {resolvedStyle.thermalShowContact && (org.phone || org.email) && (
              <div className="text-[9.5px] text-slate-500">
                {[org.phone ? `Ph: ${org.phone}` : '', org.email || ''].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        )}

        <div className="border-b border-dashed border-slate-400 pb-1.5 space-y-0.5 text-[9.5px]">
          <div className="flex justify-between font-mono tabular-nums">
            <span>BILL: <strong>#{doc.invoiceNumber || 'POS'}</strong></span>
            <span>{doc.issueDate}</span>
          </div>
          <div className="truncate">
            PARTY: {party?.companyName || party?.name || 'Walk-in Customer'}
          </div>
          {party?.gstin && <div className="font-mono">BUYER GSTIN: {party.gstin}</div>}
        </div>

        <div className="space-y-1.5 border-b border-dashed border-slate-400 pb-1.5">
          <div className="flex justify-between text-[9.5px] font-bold text-slate-600">
            <span>ITEM x QTY</span>
            <span>AMT</span>
          </div>
          {calc.items.map((item, idx) => (
            <div key={idx}>
              <div className="flex justify-between gap-2">
                <span className="truncate">{item.name}</span>
                <span className="font-mono font-semibold tabular-nums shrink-0">{formatINR(item.lineTotal, doc.currency)}</span>
              </div>
              <div className="text-[8.5px] text-slate-500 font-mono tabular-nums">
                {item.quantity} {item.unit} x {formatINR(item.unitPrice, doc.currency)} · {item.effectiveGstRate}% GST
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 text-[9.5px] font-mono tabular-nums border-b border-dashed border-slate-400 pb-1.5">
          <div className="flex justify-between">
            <span>Taxable</span>
            <span>{formatINR(calc.taxableSubtotal, doc.currency)}</span>
          </div>
          {calc.cgstTotal > 0 && (
            <div className="flex justify-between">
              <span>CGST</span>
              <span>{formatINR(calc.cgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.sgstTotal > 0 && (
            <div className="flex justify-between">
              <span>SGST</span>
              <span>{formatINR(calc.sgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.igstTotal > 0 && (
            <div className="flex justify-between">
              <span>IGST</span>
              <span>{formatINR(calc.igstTotal, doc.currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold pt-1 border-t border-slate-300">
            <span>TOTAL</span>
            <span>{formatINR(calc.grandTotal, doc.currency)}</span>
          </div>
        </div>

        <div className="flex flex-col items-center pt-1 text-center space-y-1">
          <QrCodeCanvas
            value={upiUri}
            size={is58 ? 64 : 76}
            darkColor={qrStyle.fgColor}
            lightColor={qrStyle.bgColor}
            margin={qrStyle.margin}
            errorCorrectionLevel={qrStyle.errorCorrection}
            alt="UPI Payment QR"
          />
          {qrStyle.showVpa && (
            <div className="text-[9px] text-slate-600">{qrStyle.caption} ({org.upiVpa})</div>
          )}
          <div className="text-[9px] text-slate-500 pt-0.5">Thank you for your business!</div>
          {showBranding && (
            <div className="mt-1 w-full border-t border-dashed border-slate-300 pt-1 text-[8.5px] font-medium tracking-wide text-slate-500">
              Powered by <span className="font-semibold text-slate-700">VyaparFlow</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // TEMPLATE 1: Modern Blue Showcase (Swipe-style full blue top banner + cards)
  // ============================================================================
  if (doc.templateId === 'modern-blue-banner') {
    const royalBlue = accentColor || '#1a56db';
    return (
      <div className={sizeClass}>
        {copyRibbon}
        <div className="print-only-sheet bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xs overflow-hidden text-xs">
        {/* Top Royal Blue Header Banner */}
        <div className="px-6 py-5 text-white" style={{ backgroundColor: royalBlue }}>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {org.logoUrl && (
                <img
                  src={org.logoUrl}
                  alt={org.name}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-lg bg-white object-contain p-1"
                />
              )}
              <div>
                <div className="font-display text-2xl font-bold tracking-tight leading-none">
                  {org.name}
                </div>
                <div className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-100">
                  {calc.documentTitle}
                </div>
              </div>
            </div>
            {doc.isRcm && (
              <span className="rounded bg-white/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider">
                Reverse Charge (RCM)
              </span>
            )}
          </div>
        </div>

        <div className="p-6 space-y-4">
          {/* Seller Card */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 rounded-lg bg-slate-100/90 p-4">
            <div className="sm:col-span-7 space-y-0.5">
              <div className="text-sm font-bold text-slate-900">{org.legalName || org.name}</div>
              <div className="text-[11px] text-slate-600">{org.address}</div>
              <div className="text-[11px] text-slate-600">
                {org.city}
                {orgState ? `, ${orgState.name.toUpperCase()}` : ''}
                {org.pincode ? `, ${org.pincode}` : ''}
              </div>
            </div>
            <div className="sm:col-span-5 text-[11px] space-y-0.5 sm:text-right">
              {org.gstin && (
                <div>
                  <span className="font-bold text-slate-900">GSTIN</span>{' '}
                  <span className="font-mono text-slate-800">{org.gstin}</span>
                </div>
              )}
              {org.phone && (
                <div>
                  <span className="font-bold text-slate-900">Mobile</span>{' '}
                  <span className="text-slate-700">{org.phone}</span>
                </div>
              )}
              {org.email && (
                <div>
                  <span className="font-bold text-slate-900">Email</span>{' '}
                  <span className="text-slate-700">{org.email}</span>
                </div>
              )}
            </div>
          </div>

          {/* 3-Pill Metadata Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg bg-slate-100/90 px-3.5 py-2 text-[11px] font-semibold text-slate-800">
              Invoice #: <span className="font-mono">{doc.invoiceNumber || 'DRAFT'}</span>
            </div>
            <div className="rounded-lg bg-slate-100/90 px-3.5 py-2 text-[11px] font-semibold text-slate-800">
              Invoice Date: {formatDisplayDate(doc.issueDate)}
            </div>
            <div className="rounded-lg bg-slate-100/90 px-3.5 py-2 text-[11px] font-semibold text-slate-800">
              Due Date: {formatDisplayDate(doc.dueDate)}
            </div>
          </div>

          {/* Customer & Billing Address Rounded Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg bg-slate-100/90 p-3.5 text-[11px] space-y-0.5">
              <div className="text-slate-500 font-medium">Customer Details:</div>
              <div className="font-bold text-slate-900 text-xs">
                {party?.companyName || party?.name || 'Select Customer'}
              </div>
              {party?.phone && <div className="text-slate-700">Ph: {party.phone}</div>}
              {party?.gstin && <div className="font-mono text-slate-700">GSTIN: {party.gstin}</div>}
            </div>
            <div className="rounded-lg bg-slate-100/90 p-3.5 text-[11px] space-y-0.5">
              <div className="text-slate-500 font-medium">Billing Address:</div>
              <div className="text-slate-700">
                {party?.billingAddress || 'Address not specified'}
              </div>
              <div className="pt-0.5 text-slate-800">
                Place of Supply: <span className="font-bold">{posLabel}</span>
              </div>
              {doc.eWayBill?.ewbNo && doc.eWayBill.status !== 'cancelled' && (
                <div className="pt-0.5 font-mono text-[10.5px] text-slate-700">
                  E-Way Bill: <span className="font-bold">{doc.eWayBill.ewbNo}</span> · Veh{' '}
                  {doc.eWayBill.vehicleNo}
                  {doc.eWayBill.distanceKm ? ` (${doc.eWayBill.distanceKm} km)` : ''}
                </div>
              )}
            </div>
          </div>

          {/* Items Table with Solid Blue Header */}
          <div className="overflow-x-auto pt-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-white text-[11px] font-semibold" style={{ backgroundColor: royalBlue }}>
                  <th className="py-2 px-3 rounded-l-md w-8">#</th>
                  <th className="py-2 px-3">Item</th>
                  <th className="py-2 px-3 text-right">Rate / Item</th>
                  <th className="py-2 px-3 text-right">Qty</th>
                  <th className="py-2 px-3 text-right rounded-r-md">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {calc.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 align-top font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-2.5 px-3 align-top">
                      <div className="font-bold text-slate-900">{item.name || 'Item'}</div>
                      {item.hsnSac && (
                        <div className="text-[10px] font-mono text-slate-500">HSN: {item.hsnSac}</div>
                      )}
                      {item.description && (
                        <div className="text-[10px] text-slate-600 mt-0.5">{item.description}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top text-right font-mono">
                      <div>{formatINR(item.unitPrice, doc.currency).replace('₹', '')}</div>
                      {item.itemDiscountAmount > 0 && (
                        <div className="text-[10px] text-slate-500">
                          (-{item.discountType === 'amount' ? formatINR(item.itemDiscountAmount, doc.currency) : `${item.discountValue || 0}%`})
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top text-right font-mono">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-2.5 px-3 align-top text-right font-mono font-semibold text-slate-900">
                      {formatINR(item.taxableValue, doc.currency).replace('₹', '')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Bottom Split: Bank + Words | Blue Pill Total + Signatory */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 border-t border-slate-300 pt-4 items-start">
            <div className="sm:col-span-6 space-y-3 text-[11px]">
              <div>
                <div className="font-bold text-slate-900 mb-1">Bank Details:</div>
                <div className="grid grid-cols-3 gap-y-0.5 text-slate-700">
                  <span className="text-slate-500">Bank:</span>
                  <span className="col-span-2 font-semibold text-slate-900">
                    {org.bankDetails?.bankName || '—'}
                  </span>
                  <span className="text-slate-500">Account #:</span>
                  <span className="col-span-2 font-mono font-semibold text-slate-900">
                    {org.bankDetails?.accountNo || '—'}
                  </span>
                  <span className="text-slate-500">IFSC Code:</span>
                  <span className="col-span-2 font-mono font-semibold text-slate-900">
                    {org.bankDetails?.ifsc || '—'}
                  </span>
                  <span className="text-slate-500">Branch:</span>
                  <span className="col-span-2 font-semibold text-slate-900">
                    {org.bankDetails?.branch || '—'}
                  </span>
                </div>
              </div>
              <div className="text-[11px] text-slate-700">
                <span className="font-semibold text-slate-900">Total amount (in words): </span>
                {calc.amountInWords}
              </div>
              <div className="flex items-center gap-2.5 pt-1">
                <QrCodeCanvas
                  value={upiUri}
                  size={68}
                  darkColor={qrStyle.fgColor}
                  lightColor={qrStyle.bgColor}
                  margin={qrStyle.margin}
                  errorCorrectionLevel={qrStyle.errorCorrection}
                  alt="UPI QR"
                />
                <div className="text-[10px] text-slate-500">
                  <div className="font-semibold text-slate-800">{qrStyle.caption}</div>
                  {qrStyle.showVpa && <div className="font-mono">{org.upiVpa}</div>}
                </div>
              </div>
            </div>

            <div className="sm:col-span-6 space-y-1.5 text-[11px]">
              {calc.shippingCharges > 0 && (
                <div className="flex justify-between px-2">
                  <span className="font-semibold text-slate-700">Delivery / Shipping Charges</span>
                  <span className="font-mono font-semibold">{formatINR(calc.shippingCharges, doc.currency)}</span>
                </div>
              )}
              <div className="flex justify-between px-2">
                <span className="font-bold text-slate-800">Taxable Amount</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatINR(calc.taxableSubtotal, doc.currency)}
                </span>
              </div>
              {calc.cgstTotal > 0 && (
                <div className="flex justify-between px-2">
                  <span className="font-semibold text-slate-700">CGST</span>
                  <span className="font-mono font-semibold">{formatINR(calc.cgstTotal, doc.currency)}</span>
                </div>
              )}
              {(calc.sgstTotal + calc.utgstTotal) > 0 && (
                <div className="flex justify-between px-2">
                  <span className="font-semibold text-slate-700">SGST / UTGST</span>
                  <span className="font-mono font-semibold">
                    {formatINR(calc.sgstTotal + calc.utgstTotal, doc.currency)}
                  </span>
                </div>
              )}
              {calc.igstTotal > 0 && (
                <div className="flex justify-between px-2">
                  <span className="font-semibold text-slate-700">IGST</span>
                  <span className="font-mono font-semibold">{formatINR(calc.igstTotal, doc.currency)}</span>
                </div>
              )}
              {calc.tdsAmount > 0 && (
                <div className="flex justify-between px-2 text-amber-700">
                  <span className="font-semibold">Less TDS</span>
                  <span className="font-mono font-semibold">−{formatINR(calc.tdsAmount, doc.currency)}</span>
                </div>
              )}
              {calc.tcsAmount > 0 && (
                <div className="flex justify-between px-2">
                  <span className="font-semibold text-slate-700">Add TCS</span>
                  <span className="font-mono font-semibold">+{formatINR(calc.tcsAmount, doc.currency)}</span>
                </div>
              )}

              {/* Solid Royal Blue Total Pill Bar */}
              <div
                className="flex items-center justify-between rounded-md px-3.5 py-2 text-sm font-bold text-white my-1.5"
                style={{ backgroundColor: royalBlue }}
              >
                <span>Total</span>
                <span className="font-mono">{formatINR(calc.grandTotal, doc.currency)}</span>
              </div>

              {totalDiscountAmount > 0 && (
                <div className="flex justify-between px-2">
                  <span className="font-semibold text-slate-700">Total Discount</span>
                  <span className="font-mono font-semibold">
                    {formatINR(totalDiscountAmount, doc.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between px-2">
                <span className="font-semibold text-slate-700">Amount Payable:</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatINR(payableAmount, doc.currency)}
                </span>
              </div>

              <div className="pt-5 text-right text-[11px]">
                <div className="font-semibold text-slate-700">For {org.legalName || org.name}</div>
                <div className="h-9" />
                <div className="font-medium text-slate-600">
                  {org.signatureName || 'Authorised Signatory'}
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-2.5 flex justify-between text-[10px] text-slate-500">
            <span>{doc.notes || 'Thank you for your business!'}</span>
            <span>Page 1 / 1 · This is a digitally signed document.</span>
          </div>
        </div>
      </div>
      </div>
    );
  }

  // ============================================================================
  // TEMPLATE 2: GST Boxed Grid + HSN Table (Swipe Unilever / Tata Motors style)
  // ============================================================================
  if (doc.templateId === 'gst-boxed-hsn') {
    const isInterState = calc.igstTotal > 0 && calc.cgstTotal === 0;
    return (
      <div className={sizeClass}>
      <div className="print-only-sheet bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xs p-5 text-[11px]">
        {/* Top Title Strip */}
        <div className="relative flex items-center justify-center pb-1.5">
          <div className="font-display text-xs font-bold tracking-wider uppercase" style={{ color: accentColor || '#1e3a8a' }}>
            {calc.documentTitle}
          </div>
          <div className="absolute right-0 text-[9px] font-semibold uppercase tracking-wider text-slate-600">
            {copyBadgeText || 'ORIGINAL FOR RECIPIENT'}
          </div>
        </div>

        {/* Outer Boxed Frame */}
        <div className="border border-slate-900">
          {/* Header Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-12 border-b border-slate-900">
            {/* Seller Info */}
            <div className="sm:col-span-6 p-3 sm:border-r border-slate-900 flex items-start gap-3">
              {org.logoUrl && (
                <img
                  src={org.logoUrl}
                  alt={org.name}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 object-contain border border-slate-200 bg-white p-0.5"
                />
              )}
              <div className="space-y-0.5 min-w-0">
                <div className="font-bold text-xs text-slate-900">
                  {org.legalName || org.name}
                </div>
                {org.gstin && (
                  <div className="font-mono font-bold text-[10px]">GSTIN {org.gstin}</div>
                )}
                <div className="text-[10px] text-slate-700">
                  {org.address}, {org.city}
                  {orgState ? `, ${orgState.name.toUpperCase()}` : ''}, {org.pincode}
                </div>
                <div className="text-[10px] text-slate-700">
                  Mobile {org.phone} · Email {org.email}
                </div>
              </div>
            </div>

            {/* Invoice Meta 2x2 Sub-Grid */}
            <div className="sm:col-span-6 grid grid-cols-2 border-t sm:border-t-0 border-slate-900">
              <div className="p-2.5 border-r border-b border-slate-900">
                <div className="text-[10px] text-slate-500">Invoice #:</div>
                <div className="font-mono font-bold text-slate-900">{doc.invoiceNumber || 'DRAFT'}</div>
              </div>
              <div className="p-2.5 border-b border-slate-900">
                <div className="text-[10px] text-slate-500">Invoice Date:</div>
                <div className="font-bold text-slate-900">{formatDisplayDate(doc.issueDate)}</div>
              </div>
              <div className="p-2.5 border-r border-slate-900">
                <div className="text-[10px] text-slate-500">Place of Supply:</div>
                <div className="font-bold text-slate-900">{posLabel}</div>
              </div>
              <div className="p-2.5">
                <div className="text-[10px] text-slate-500">Due Date:</div>
                <div className="font-bold text-slate-900">{formatDisplayDate(doc.dueDate)}</div>
              </div>
            </div>
          </div>

          {/* Billing & Shipping Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 border-b border-slate-900">
            <div className="sm:col-span-6 p-3 sm:border-r border-slate-900 space-y-0.5 text-[10px]">
              <div className="font-semibold text-slate-700">Customer Details:</div>
              <div className="font-bold text-xs text-slate-900">
                {party?.companyName || party?.name || 'Select Customer'}
              </div>
              {party?.gstin && <div className="font-mono text-slate-700">GSTIN: {party.gstin}</div>}
              <div className="text-slate-600">Billing address: {party?.billingAddress || '—'}</div>
              {party?.phone && <div className="text-slate-700">Ph: {party.phone}</div>}
            </div>
            <div className="sm:col-span-6 p-3 border-t sm:border-t-0 border-slate-900 space-y-0.5 text-[10px]">
              <div className="font-semibold text-slate-700">Shipping address:</div>
              <div className="text-slate-700">
                {party?.shippingAddress || party?.billingAddress || 'Same as billing address'}
              </div>
              {doc.eWayBill?.ewbNo && doc.eWayBill.status !== 'cancelled' && (
                <div className="font-mono text-slate-600 pt-1">
                  EWB: {doc.eWayBill.ewbNo} · Veh: {doc.eWayBill.vehicleNo}
                  {doc.eWayBill.distanceKm ? ` · ${doc.eWayBill.distanceKm} km` : ''}
                  {doc.eWayBill.validUpto ? ` · Valid: ${doc.eWayBill.validUpto}` : ''}
                </div>
              )}
            </div>
          </div>

          {/* Bordered Items Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[10px]">
              <thead>
                <tr className="border-b border-slate-900 bg-slate-50 font-bold text-slate-900">
                  <th className="py-1.5 px-2 border-r border-slate-900 w-7">#</th>
                  <th className="py-1.5 px-2 border-r border-slate-900">Item</th>
                  <th className="py-1.5 px-2 border-r border-slate-900">HSN/SAC</th>
                  <th className="py-1.5 px-2 border-r border-slate-900 text-right">Rate/ Item</th>
                  <th className="py-1.5 px-2 border-r border-slate-900 text-right">Qty</th>
                  <th className="py-1.5 px-2 border-r border-slate-900 text-right">Taxable Value</th>
                  <th className="py-1.5 px-2 border-r border-slate-900 text-right">Tax Amount</th>
                  <th className="py-1.5 px-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {calc.items.map((item, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="py-1.5 px-2 border-r border-slate-900 font-mono">{idx + 1}</td>
                    <td className="py-1.5 px-2 border-r border-slate-900">
                      <div className="font-bold text-slate-900">{item.name || 'Item'}</div>
                      {item.description && (
                        <div className="text-[9.5px] text-slate-600">{item.description}</div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 border-r border-slate-900 font-mono">{item.hsnSac}</td>
                    <td className="py-1.5 px-2 border-r border-slate-900 text-right font-mono">
                      {formatINR(item.unitPrice, doc.currency).replace('₹', '')}
                    </td>
                    <td className="py-1.5 px-2 border-r border-slate-900 text-right font-mono">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-1.5 px-2 border-r border-slate-900 text-right font-mono">
                      {formatINR(item.taxableValue, doc.currency).replace('₹', '')}
                    </td>
                    <td className="py-1.5 px-2 border-r border-slate-900 text-right font-mono">
                      {formatINR(item.totalTax, doc.currency).replace('₹', '')} ({item.effectiveGstRate}%)
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono font-semibold">
                      {formatINR(item.lineTotal, doc.currency).replace('₹', '')}
                    </td>
                  </tr>
                ))}

                {/* Inline Tax Subtotal Rows inside Boxed Grid */}
                <tr className="border-t border-slate-300 font-mono">
                  <td className="py-1 px-2 border-r border-slate-900" colSpan={5} />
                  <td className="py-1 px-2 border-r border-slate-900 font-sans font-bold text-right" colSpan={2}>
                    Taxable Amount
                  </td>
                  <td className="py-1 px-2 text-right font-semibold">
                    {formatINR(calc.taxableSubtotal, doc.currency)}
                  </td>
                </tr>
                {calc.cgstTotal > 0 && (
                  <tr className="font-mono">
                    <td className="py-0.5 px-2 border-r border-slate-900" colSpan={5} />
                    <td className="py-0.5 px-2 border-r border-slate-900 font-sans font-semibold text-right" colSpan={2}>
                      CGST
                    </td>
                    <td className="py-0.5 px-2 text-right">{formatINR(calc.cgstTotal, doc.currency)}</td>
                  </tr>
                )}
                {(calc.sgstTotal + calc.utgstTotal) > 0 && (
                  <tr className="font-mono">
                    <td className="py-0.5 px-2 border-r border-slate-900" colSpan={5} />
                    <td className="py-0.5 px-2 border-r border-slate-900 font-sans font-semibold text-right" colSpan={2}>
                      SGST / UTGST
                    </td>
                    <td className="py-0.5 px-2 text-right">
                      {formatINR(calc.sgstTotal + calc.utgstTotal, doc.currency)}
                    </td>
                  </tr>
                )}
                {calc.igstTotal > 0 && (
                  <tr className="font-mono">
                    <td className="py-0.5 px-2 border-r border-slate-900" colSpan={5} />
                    <td className="py-0.5 px-2 border-r border-slate-900 font-sans font-semibold text-right" colSpan={2}>
                      IGST
                    </td>
                    <td className="py-0.5 px-2 text-right">{formatINR(calc.igstTotal, doc.currency)}</td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-y border-slate-900 font-bold text-xs bg-slate-50">
                  <td className="py-1.5 px-2 font-sans text-[10px] font-medium" colSpan={4}>
                    Total Items / Qty : {calc.items.length} / {totalQty.toFixed(2)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-sans" colSpan={2}>
                    Total
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono" colSpan={2}>
                    {formatINR(calc.grandTotal, doc.currency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Amount Chargeable in Words */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-900 text-[10px]">
            <div>
              <span className="text-slate-600">Amount Chargeable (in words): </span>
              <span className="font-semibold text-slate-900">{calc.amountInWords}</span>
            </div>
            <span className="font-semibold italic text-slate-600 shrink-0">E &amp; O.E</span>
          </div>

          {/* Detailed HSN / SAC Tax Summary Table */}
          {calc.hsnSummary.length > 0 && (
            <div className="overflow-x-auto border-b border-slate-900">
              <table className="w-full text-left border-collapse text-[10px] font-mono">
                <thead>
                  <tr className="border-b border-slate-900 bg-slate-50 font-sans">
                    <th className="py-1 px-2 border-r border-slate-900" rowSpan={2}>HSN/SAC</th>
                    <th className="py-1 px-2 border-r border-slate-900 text-right" rowSpan={2}>Taxable Value</th>
                    {isInterState ? (
                      <th className="py-1 px-2 border-r border-slate-900 text-center" colSpan={2}>
                        Integrated Tax
                      </th>
                    ) : (
                      <>
                        <th className="py-1 px-2 border-r border-slate-900 text-center" colSpan={2}>
                          Central Tax
                        </th>
                        <th className="py-1 px-2 border-r border-slate-900 text-center" colSpan={2}>
                          State Tax
                        </th>
                      </>
                    )}
                    <th className="py-1 px-2 text-right" rowSpan={2}>Total Tax Amount</th>
                  </tr>
                  <tr className="border-b border-slate-900 bg-slate-50 font-sans">
                    {isInterState ? (
                      <>
                        <th className="py-0.5 px-2 border-r border-slate-900 text-right">Rate</th>
                        <th className="py-0.5 px-2 border-r border-slate-900 text-right">Amount</th>
                      </>
                    ) : (
                      <>
                        <th className="py-0.5 px-2 border-r border-slate-900 text-right">Rate</th>
                        <th className="py-0.5 px-2 border-r border-slate-900 text-right">Amount</th>
                        <th className="py-0.5 px-2 border-r border-slate-900 text-right">Rate</th>
                        <th className="py-0.5 px-2 border-r border-slate-900 text-right">Amount</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {calc.hsnSummary.map((h, i) => {
                    const effRate =
                      h.taxableValue > 0
                        ? Math.round((h.totalTax / h.taxableValue) * 100 * 10) / 10
                        : 0;
                    const halfRate = Math.round((effRate / 2) * 10) / 10;
                    return (
                      <tr key={i} className="border-b border-slate-300">
                        <td className="py-1 px-2 border-r border-slate-900">{h.hsnSac}</td>
                        <td className="py-1 px-2 border-r border-slate-900 text-right">
                          {formatINR(h.taxableValue, doc.currency).replace('₹', '')}
                        </td>
                        {isInterState ? (
                          <>
                            <td className="py-1 px-2 border-r border-slate-900 text-right">{effRate}%</td>
                            <td className="py-1 px-2 border-r border-slate-900 text-right">
                              {formatINR(h.igstAmount, doc.currency).replace('₹', '')}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="py-1 px-2 border-r border-slate-900 text-right">{halfRate}%</td>
                            <td className="py-1 px-2 border-r border-slate-900 text-right">
                              {formatINR(h.cgstAmount, doc.currency).replace('₹', '')}
                            </td>
                            <td className="py-1 px-2 border-r border-slate-900 text-right">{halfRate}%</td>
                            <td className="py-1 px-2 border-r border-slate-900 text-right">
                              {formatINR(h.sgstAmount + h.utgstAmount, doc.currency).replace('₹', '')}
                            </td>
                          </>
                        )}
                        <td className="py-1 px-2 text-right font-semibold">
                          {formatINR(h.totalTax, doc.currency).replace('₹', '')}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="font-bold bg-slate-50">
                    <td className="py-1 px-2 border-r border-slate-900 text-right font-sans">TOTAL</td>
                    <td className="py-1 px-2 border-r border-slate-900 text-right">
                      {formatINR(calc.taxableSubtotal, doc.currency).replace('₹', '')}
                    </td>
                    {isInterState ? (
                      <>
                        <td className="py-1 px-2 border-r border-slate-900" />
                        <td className="py-1 px-2 border-r border-slate-900 text-right">
                          {formatINR(calc.igstTotal, doc.currency).replace('₹', '')}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-1 px-2 border-r border-slate-900" />
                        <td className="py-1 px-2 border-r border-slate-900 text-right">
                          {formatINR(calc.cgstTotal, doc.currency).replace('₹', '')}
                        </td>
                        <td className="py-1 px-2 border-r border-slate-900" />
                        <td className="py-1 px-2 border-r border-slate-900 text-right">
                          {formatINR(calc.sgstTotal + calc.utgstTotal, doc.currency).replace('₹', '')}
                        </td>
                      </>
                    )}
                    <td className="py-1 px-2 text-right">
                      {formatINR(calc.totalTax, doc.currency).replace('₹', '')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {/* Bank Details | Pay Using UPI QR | Signature Seal */}
          <div className="grid grid-cols-1 sm:grid-cols-12 border-b border-slate-900 text-[10px]">
            <div className="sm:col-span-5 p-3 space-y-0.5">
              <div className="font-bold text-slate-900 mb-1">Bank Details:</div>
              <div>
                <span className="text-slate-500">Bank:</span>{' '}
                <span className="font-semibold text-slate-900">{org.bankDetails?.bankName || '—'}</span>
              </div>
              <div>
                <span className="text-slate-500">Account #:</span>{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {org.bankDetails?.accountNo || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">IFSC:</span>{' '}
                <span className="font-mono font-semibold text-slate-900">{org.bankDetails?.ifsc || '—'}</span>
              </div>
              <div>
                <span className="text-slate-500">Branch:</span>{' '}
                <span className="font-semibold text-slate-900">{org.bankDetails?.branch || '—'}</span>
              </div>
            </div>

            <div className="sm:col-span-3 p-3 sm:border-r border-slate-900 flex flex-col items-start justify-center">
              <div className="font-bold text-slate-900 mb-1">Pay using UPI:</div>
              <QrCodeCanvas
                value={upiUri}
                size={76}
                darkColor={qrStyle.fgColor}
                lightColor={qrStyle.bgColor}
                margin={qrStyle.margin}
                errorCorrectionLevel={qrStyle.errorCorrection}
                alt="UPI QR"
              />
            </div>

            <div className="sm:col-span-4 p-3 flex flex-col justify-between text-right border-t sm:border-t-0 border-slate-900">
              <div className="font-semibold text-slate-800">For {org.legalName || org.name}</div>
              <DigitalSignatureSeal color="#1e3a8a" />
              <div className="font-semibold text-slate-700">
                {org.signatureName || 'Authorised Signatory'}
              </div>
            </div>
          </div>

          {/* Notes | Terms & Conditions */}
          <div className="grid grid-cols-1 sm:grid-cols-12 text-[10px]">
            <div className="sm:col-span-6 p-3 sm:border-r border-slate-900">
              <div className="font-bold text-slate-900">Notes:</div>
              <div className="mt-0.5 text-slate-600">{doc.notes || 'Thank you for the Business'}</div>
            </div>
            <div className="sm:col-span-6 p-3 border-t sm:border-t-0 border-slate-900">
              <div className="font-bold text-slate-900">Terms and Conditions:</div>
              <div className="mt-0.5 text-slate-600 whitespace-pre-line">
                {doc.terms ||
                  '1. Goods once sold cannot be taken back or exchanged.\n2. Subject to local jurisdiction.'}
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2 text-[9.5px] text-slate-500">
          Page 1 / 1 · This is a digitally signed document.
        </div>
      </div>
      </div>
    );
  }

  // ============================================================================
  // TEMPLATE 3: Clean Consulting Executive (Swipe LTIMindtree airy style)
  // ============================================================================
  if (doc.templateId === 'consulting-clean-pro') {
    const deepNavy = accentColor || '#0f4c81';
    return (
      <div className={sizeClass}>
        {copyRibbon}
        <div className="print-only-sheet bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xs p-6 sm:p-8 text-xs space-y-5">
        {/* Top Row: Logo left | TAX INVOICE + Invoice # right */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {org.logoUrl && (
              <img
                src={org.logoUrl}
                alt={org.name}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-md object-contain"
              />
            )}
            <div className="font-display text-lg font-bold tracking-tight" style={{ color: deepNavy }}>
              {org.name}
            </div>
          </div>
          <div className="text-right">
            <div className="font-display text-xl font-bold uppercase tracking-wide" style={{ color: deepNavy }}>
              {calc.documentTitle}
            </div>
            <div className="text-[11px] font-mono text-slate-600 mt-0.5">
              Invoice #: <span className="font-bold text-slate-900">{doc.invoiceNumber || 'DRAFT'}</span>
            </div>
          </div>
        </div>

        {/* Seller Address Block */}
        <div className="text-[11px] space-y-0.5 text-slate-700">
          <div className="font-bold text-sm text-slate-900">{org.legalName || org.name}</div>
          {org.gstin && <div className="font-mono font-bold text-slate-900">GSTIN {org.gstin}</div>}
          <div>
            {org.address}, {org.city}
            {orgState ? `, ${orgState.name.toUpperCase()}` : ''}, {org.pincode}
          </div>
          <div>
            {org.phone ? `Mobile ${org.phone}` : ''}
            {org.email ? ` · Email ${org.email}` : ''}
            {org.website ? ` · Website ${org.website}` : ''}
          </div>
        </div>

        {/* Bill To & Dates */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 text-[11px]">
          <div className="sm:col-span-7 space-y-0.5">
            <div className="font-semibold text-slate-500">Bill To:</div>
            <div className="font-bold text-xs text-slate-900">
              {party?.companyName || party?.name || 'Select Customer'}
            </div>
            {party?.gstin && <div className="font-mono font-bold text-slate-800">GSTIN: {party.gstin}</div>}
            {party?.billingAddress && <div className="text-slate-600">{party.billingAddress}</div>}
            {party?.phone && <div className="text-slate-600">Ph: {party.phone}</div>}
            {party?.email && <div className="text-slate-600">{party.email}</div>}
          </div>
          <div className="sm:col-span-5 space-y-1 sm:text-right">
            <div className="flex justify-between sm:justify-end sm:gap-6">
              <span className="font-semibold text-slate-600">Invoice Date:</span>
              <span className="font-bold text-slate-900">{formatDisplayDate(doc.issueDate)}</span>
            </div>
            <div className="flex justify-between sm:justify-end sm:gap-6">
              <span className="font-semibold text-slate-600">Due Date:</span>
              <span className="font-bold text-slate-900">{formatDisplayDate(doc.dueDate)}</span>
            </div>
            <div className="flex justify-between sm:justify-end sm:gap-6">
              <span className="font-semibold text-slate-600">Place of Supply:</span>
              <span className="font-bold text-slate-900">{posLabel}</span>
            </div>
            {doc.eWayBill?.ewbNo && doc.eWayBill.status !== 'cancelled' && (
              <div className="flex justify-between sm:justify-end sm:gap-4 font-mono text-[10.5px] text-slate-700">
                <span className="font-semibold">E-Way Bill:</span>
                <span>
                  {doc.eWayBill.ewbNo} · Veh {doc.eWayBill.vehicleNo}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Clean Navy-Ruled Line Items Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-y-2 text-slate-900 font-bold" style={{ borderColor: deepNavy }}>
                <th className="py-2 px-2.5 w-8">#</th>
                <th className="py-2 px-2.5">Item</th>
                <th className="py-2 px-2.5 text-right">Rate / Item</th>
                <th className="py-2 px-2.5 text-right">Qty</th>
                <th className="py-2 px-2.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {calc.items.map((item, idx) => (
                <tr key={idx} className={idx % 2 === 0 ? 'bg-slate-100/75' : 'bg-white'}>
                  <td className="py-2 px-2.5 font-mono text-slate-600">{idx + 1}</td>
                  <td className="py-2 px-2.5">
                    <div className="font-bold text-slate-900">{item.name || 'Service'}</div>
                    {item.hsnSac && (
                      <div className="text-[10px] font-mono text-slate-500">SAC/HSN: {item.hsnSac} · GST {item.effectiveGstRate}%</div>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono">
                    {formatINR(item.unitPrice, doc.currency).replace('₹', '')}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono">{item.quantity}</td>
                  <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                    {formatINR(item.taxableValue, doc.currency).replace('₹', '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 3-Column Footer: Bank Details | UPI QR | Boxed Total */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start border-t-2 pt-4" style={{ borderColor: deepNavy }}>
          <div className="sm:col-span-4 space-y-0.5 text-[11px]">
            <div className="font-bold text-slate-900 mb-1">Bank Details:</div>
            <div className="grid grid-cols-3 gap-y-0.5 text-slate-700">
              <span className="text-slate-500">Bank:</span>
              <span className="col-span-2 font-bold text-slate-900">{org.bankDetails?.bankName || '—'}</span>
              <span className="text-slate-500">Account #:</span>
              <span className="col-span-2 font-mono font-bold text-slate-900">{org.bankDetails?.accountNo || '—'}</span>
              <span className="text-slate-500">IFSC:</span>
              <span className="col-span-2 font-mono font-bold text-slate-900">{org.bankDetails?.ifsc || '—'}</span>
              <span className="text-slate-500">Branch:</span>
              <span className="col-span-2 font-bold text-slate-900">{org.bankDetails?.branch || '—'}</span>
            </div>
          </div>

          <div className="sm:col-span-3 flex flex-col items-start sm:items-center">
            <div className="font-bold text-[11px] text-slate-900 mb-1">Pay using UPI:</div>
            <QrCodeCanvas
              value={upiUri}
              size={78}
              darkColor={qrStyle.fgColor}
              lightColor={qrStyle.bgColor}
              margin={qrStyle.margin}
              errorCorrectionLevel={qrStyle.errorCorrection}
              alt="UPI QR"
            />
          </div>

          <div className="sm:col-span-5 space-y-1 text-[11px]">
            {calc.shippingCharges > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">Service / Shipping Charges</span>
                <span className="font-mono font-semibold">{formatINR(calc.shippingCharges, doc.currency)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="font-bold text-slate-800">Taxable Amount</span>
              <span className="font-mono font-bold">{formatINR(calc.taxableSubtotal, doc.currency)}</span>
            </div>
            {calc.cgstTotal > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">CGST</span>
                <span className="font-mono font-semibold">{formatINR(calc.cgstTotal, doc.currency)}</span>
              </div>
            )}
            {(calc.sgstTotal + calc.utgstTotal) > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">SGST / UTGST</span>
                <span className="font-mono font-semibold">{formatINR(calc.sgstTotal + calc.utgstTotal, doc.currency)}</span>
              </div>
            )}
            {calc.igstTotal > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">IGST</span>
                <span className="font-mono font-semibold">{formatINR(calc.igstTotal, doc.currency)}</span>
              </div>
            )}

            {/* Bordered Total Callout Box */}
            <div
              className="flex items-center justify-between border-2 px-3 py-1.5 text-sm font-bold text-slate-900 my-1.5"
              style={{ borderColor: deepNavy }}
            >
              <span>Total</span>
              <span className="font-mono">{formatINR(calc.grandTotal, doc.currency)}</span>
            </div>

            <div className="flex justify-between">
              <span className="font-semibold text-slate-700">Amount Payable:</span>
              <span className="font-mono font-bold">{formatINR(payableAmount, doc.currency)}</span>
            </div>
            {amountPaid > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span className="font-semibold">Amount Paid:</span>
                <span className="font-mono font-bold">{formatINR(amountPaid, doc.currency)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="text-[11px] text-slate-700">
          <span className="font-semibold text-slate-900">Total amount (in words): </span>
          {calc.amountInWords}
        </div>

        {/* Notes, Terms & Receiver's Signature */}
        <div className="space-y-3 text-[10.5px] text-slate-600 pt-1">
          {doc.notes && (
            <div>
              <div className="font-bold text-slate-900">Notes:</div>
              <div>{doc.notes}</div>
            </div>
          )}
          {doc.terms && (
            <div>
              <div className="font-bold text-slate-900">Terms and Conditions:</div>
              <div className="whitespace-pre-line">{doc.terms}</div>
            </div>
          )}
          <div className="flex items-end justify-between pt-6">
            <div className="w-48 border-t border-slate-700 pt-1 text-[10.5px] font-medium text-slate-700">
              Receiver&apos;s Signature
            </div>
            <div className="text-right">
              <div className="font-semibold text-slate-800">For {org.legalName || org.name}</div>
              <div className="text-[10px] text-slate-500">{org.signatureName || 'Authorised Signatory'}</div>
            </div>
          </div>
        </div>

        <div className="text-[9.5px] text-slate-500 pt-1">
          Page 1 / 1 · This is a digitally signed document.
        </div>
      </div>
      </div>
    );
  }

  // ============================================================================
  // TEMPLATE 4: Minimal Retail & E-Commerce (Swipe Amazon clean style)
  // ============================================================================
  if (doc.templateId === 'retail-minimal-clean') {
    const navyAccent = accentColor || '#1e3a8a';
    return (
      <div className={sizeClass}>
        {copyRibbon}
        <div className="print-only-sheet bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xs p-6 sm:p-8 text-xs space-y-4">
        {/* Header: TAX INVOICE + Seller Left | ORIGINAL + Logo Right */}
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5 text-[11px]">
            <div className="font-display text-sm font-bold tracking-wider uppercase" style={{ color: navyAccent }}>
              {calc.documentTitle}
            </div>
            <div className="text-base font-bold text-slate-900 pt-1">{org.legalName || org.name}</div>
            {org.gstin && <div className="font-mono font-bold text-slate-900">GSTIN {org.gstin}</div>}
            <div className="text-slate-600 max-w-sm">
              {org.address}, {org.city}
              {orgState ? `, ${orgState.name.toUpperCase()}` : ''}, {org.pincode}
            </div>
            <div className="text-slate-700">
              {org.phone ? `Mobile ${org.phone}` : ''}
              {org.email ? `  Email ${org.email}` : ''}
            </div>
          </div>

          <div className="text-right space-y-2 shrink-0">
            <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-600">
              ORIGINAL FOR RECIPIENT
            </div>
            {org.logoUrl ? (
              <img
                src={org.logoUrl}
                alt={org.name}
                referrerPolicy="no-referrer"
                className="h-14 w-auto ml-auto object-contain"
              />
            ) : (
              <div className="font-display text-2xl font-black tracking-tight text-slate-900">
                {org.name}
              </div>
            )}
          </div>
        </div>

        {/* 3-Column Borderless Meta Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px] pt-1">
          <div>
            <span className="text-slate-500">Invoice #: </span>
            <span className="font-mono font-bold text-slate-900">{doc.invoiceNumber || 'DRAFT'}</span>
          </div>
          <div>
            <span className="text-slate-500">Invoice Date: </span>
            <span className="font-bold text-slate-900">{formatDisplayDate(doc.issueDate)}</span>
          </div>
          <div>
            <span className="text-slate-500">Due Date: </span>
            <span className="font-bold text-slate-900">{formatDisplayDate(doc.dueDate)}</span>
          </div>
        </div>

        {/* 3-Column Customer / Billing / Shipping */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
          <div className="space-y-0.5">
            <div className="text-slate-500 font-medium">Customer Details:</div>
            <div className="font-bold text-slate-900">{party?.companyName || party?.name || 'Select Customer'}</div>
            {party?.phone && <div className="text-slate-700">Ph: {party.phone}</div>}
            {party?.gstin && <div className="font-mono text-slate-700">GSTIN: {party.gstin}</div>}
          </div>
          <div className="space-y-0.5">
            <div className="text-slate-500 font-medium">Billing address:</div>
            <div className="text-slate-700">{party?.billingAddress || '—'}</div>
          </div>
          <div className="space-y-0.5">
            <div className="text-slate-500 font-medium">Shipping address:</div>
            <div className="text-slate-700">
              {party?.shippingAddress || party?.billingAddress || 'Same as billing'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div>
            <span className="text-slate-600">Place of Supply: </span>
            <span className="font-bold text-slate-900">{posLabel}</span>
          </div>
          {doc.eWayBill?.ewbNo && doc.eWayBill.status !== 'cancelled' && (
            <div className="font-mono text-[10.5px] text-slate-700">
              E-Way Bill: <span className="font-bold">{doc.eWayBill.ewbNo}</span> · Veh{' '}
              {doc.eWayBill.vehicleNo}
              {doc.eWayBill.distanceKm ? ` · ${doc.eWayBill.distanceKm} km` : ''}
            </div>
          )}
        </div>

        {/* Crisp Retail Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-y-2 text-slate-900 font-bold" style={{ borderColor: navyAccent }}>
                <th className="py-2 px-2 w-7">#</th>
                <th className="py-2 px-2">Item</th>
                <th className="py-2 px-2 text-right">Rate/ Item</th>
                <th className="py-2 px-2 text-right">Qty</th>
                <th className="py-2 px-2 text-right">Taxable Value</th>
                <th className="py-2 px-2 text-right">Tax Amount</th>
                <th className="py-2 px-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {calc.items.map((item, idx) => (
                <tr key={idx} className={idx % 2 === 0 ? 'bg-slate-100/80' : 'bg-white'}>
                  <td className="py-2.5 px-2 align-top font-mono text-slate-600">{idx + 1}</td>
                  <td className="py-2.5 px-2 align-top">
                    <div className="font-bold text-slate-900">{item.name || 'Item'}</div>
                    {item.hsnSac && (
                      <div className="text-[10px] font-mono text-slate-600">HSN: {item.hsnSac}</div>
                    )}
                    {item.description && (
                      <div className="text-[10px] text-slate-500 mt-0.5">{item.description}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 align-top text-right font-mono">
                    {formatINR(item.unitPrice, doc.currency).replace('₹', '')}
                  </td>
                  <td className="py-2.5 px-2 align-top text-right font-mono">{item.quantity}</td>
                  <td className="py-2.5 px-2 align-top text-right font-mono">
                    {formatINR(item.taxableValue, doc.currency).replace('₹', '')}
                  </td>
                  <td className="py-2.5 px-2 align-top text-right font-mono">
                    {formatINR(item.totalTax, doc.currency).replace('₹', '')} ({item.effectiveGstRate}%)
                  </td>
                  <td className="py-2.5 px-2 align-top text-right font-mono font-semibold text-slate-900">
                    {formatINR(item.lineTotal, doc.currency).replace('₹', '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Right + Items Qty / Words Strip */}
        <div className="border-t-2 pt-2.5" style={{ borderColor: navyAccent }}>
          <div className="sm:ml-auto sm:w-72 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span className="font-bold text-slate-800">Taxable Amount</span>
              <span className="font-mono font-bold">{formatINR(calc.taxableSubtotal, doc.currency)}</span>
            </div>
            {calc.cgstTotal > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">CGST</span>
                <span className="font-mono font-semibold">{formatINR(calc.cgstTotal, doc.currency)}</span>
              </div>
            )}
            {(calc.sgstTotal + calc.utgstTotal) > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">SGST / UTGST</span>
                <span className="font-mono font-semibold">
                  {formatINR(calc.sgstTotal + calc.utgstTotal, doc.currency)}
                </span>
              </div>
            )}
            {calc.igstTotal > 0 && (
              <div className="flex justify-between">
                <span className="font-semibold text-slate-700">IGST</span>
                <span className="font-mono font-semibold">{formatINR(calc.igstTotal, doc.currency)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-1 text-base font-bold text-slate-900">
              <span>Total</span>
              <span className="font-mono">{formatINR(calc.grandTotal, doc.currency)}</span>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-y border-slate-300 py-1.5 text-[10.5px]">
            <span className="text-slate-600">
              Total Items / Qty : {calc.items.length} / {totalQty.toFixed(2)}
            </span>
            <span className="text-slate-800">
              Total amount (in words): <span className="font-medium">{calc.amountInWords}</span>
            </span>
          </div>

          <div className="mt-1.5 flex justify-end gap-6 text-[11px]">
            <span className="font-semibold text-slate-700">Amount Payable:</span>
            <span className="font-mono font-bold text-slate-900">
              {formatINR(payableAmount, doc.currency)}
            </span>
          </div>
        </div>

        {/* 3-Column Footer: UPI QR | Bank Details | Stamp & Signatory */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-2 items-start text-[11px]">
          <div className="sm:col-span-3">
            <div className="font-bold text-slate-900 mb-1.5">Pay using UPI:</div>
            <QrCodeCanvas
              value={upiUri}
              size={84}
              darkColor={qrStyle.fgColor}
              lightColor={qrStyle.bgColor}
              margin={qrStyle.margin}
              errorCorrectionLevel={qrStyle.errorCorrection}
              alt="UPI QR"
            />
          </div>

          <div className="sm:col-span-5 space-y-0.5">
            <div className="font-bold text-slate-900 mb-1">Bank Details:</div>
            <div className="grid grid-cols-3 gap-y-0.5">
              <span className="text-slate-500">Bank:</span>
              <span className="col-span-2 font-bold text-slate-900">{org.bankDetails?.bankName || '—'}</span>
              <span className="text-slate-500">Account #:</span>
              <span className="col-span-2 font-mono font-bold text-slate-900">
                {org.bankDetails?.accountNo || '—'}
              </span>
              <span className="text-slate-500">IFSC:</span>
              <span className="col-span-2 font-mono font-bold text-slate-900">{org.bankDetails?.ifsc || '—'}</span>
              <span className="text-slate-500">Branch:</span>
              <span className="col-span-2 font-bold text-slate-900">{org.bankDetails?.branch || '—'}</span>
            </div>
          </div>

          <div className="sm:col-span-4 text-right space-y-1">
            <div className="text-slate-700 font-medium">For {org.legalName || org.name}</div>
            <DigitalSignatureSeal color={navyAccent} />
            <div className="text-[10.5px] font-medium text-slate-600">
              {org.signatureName || 'Authorised Signatory'}
            </div>
          </div>
        </div>

        {/* Notes & Terms */}
        <div className="space-y-2 border-t border-slate-200 pt-3 text-[10.5px] text-slate-600">
          {doc.notes && (
            <div>
              <div className="font-bold text-slate-900">Notes:</div>
              <div>{doc.notes}</div>
            </div>
          )}
          {doc.terms && (
            <div>
              <div className="font-bold text-slate-900">Terms and Conditions:</div>
              <div className="whitespace-pre-line">{doc.terms}</div>
            </div>
          )}
        </div>

        <div className="text-[9.5px] text-slate-500">
          Page 1 / 1 · This is a digitally signed document.
        </div>
      </div>
      </div>
    );
  }

  // ============================================================================
  // LEGACY / CLASSIC TEMPLATES (Indigo Executive, Classic GST, Obsidian, etc.)
  // ============================================================================
  const isClassic = doc.templateId === 'classic-gst' || doc.templateId === 'corporate-bordered';
  const isMinimal = doc.templateId === 'modern-minimal';
  const isCompact = doc.templateId === 'compact-retail';
  const isDetailed = doc.templateId === 'detailed-export' || doc.templateId === 'corporate-bordered';
  const isObsidian = doc.templateId === 'obsidian-pro';
  const isEmerald = doc.templateId === 'emerald-ledger';
  const isSaffron = doc.templateId === 'saffron-retail';
  const isBordered = doc.templateId === 'corporate-bordered';
  const isThermal = doc.templateId === 'thermal-80mm';

  const effectiveBrand = accentColor
    ? accentColor
    : isEmerald
      ? '#059669'
      : isSaffron
        ? '#d97706'
        : isObsidian
          ? '#0f172a'
          : brandColor;

  if (isThermal) {
    return (
      <div className="print-only-sheet bg-white text-slate-900 rounded-xl border border-slate-300 shadow-xs p-4 font-mono text-[11px] max-w-[330px] mx-auto space-y-2.5">
        <div className="text-center border-b border-dashed border-slate-400 pb-2">
          <div className="text-sm font-bold uppercase tracking-wide">{org.legalName || org.name}</div>
          <div className="text-[10px] text-slate-600">{org.address}, {org.city} - {org.pincode}</div>
          {org.gstin && <div className="text-[10px] font-semibold">GSTIN: {org.gstin}</div>}
          <div className="text-[10px] text-slate-500">Ph: {org.phone}</div>
        </div>

        <div className="border-b border-dashed border-slate-400 pb-2 space-y-0.5 text-[10px]">
          <div className="flex justify-between">
            <span>BILL: <strong>#{doc.invoiceNumber || 'POS'}</strong></span>
            <span>{doc.issueDate}</span>
          </div>
          <div className="flex justify-between">
            <span>PARTY: {party?.companyName || party?.name || 'Walk-in Customer'}</span>
          </div>
          {party?.gstin && <div>BUYER GSTIN: {party.gstin}</div>}
        </div>

        <div className="space-y-1.5 border-b border-dashed border-slate-400 pb-2">
          <div className="flex justify-between text-[10px] font-bold text-slate-600">
            <span>ITEM x QTY</span>
            <span>AMT</span>
          </div>
          {calc.items.map((item, idx) => (
            <div key={idx}>
              <div className="flex justify-between">
                <span className="truncate pr-2">{item.name}</span>
                <span className="font-semibold shrink-0">{formatINR(item.lineTotal, doc.currency)}</span>
              </div>
              <div className="text-[9px] text-slate-500">
                {item.quantity} {item.unit} x {formatINR(item.unitPrice, doc.currency)} · HSN {item.hsnSac} · {item.effectiveGstRate}% GST
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1 text-[10px] border-b border-dashed border-slate-400 pb-2">
          <div className="flex justify-between">
            <span>Taxable Value</span>
            <span>{formatINR(calc.taxableSubtotal, doc.currency)}</span>
          </div>
          {calc.cgstTotal > 0 && (
            <div className="flex justify-between">
              <span>CGST</span>
              <span>{formatINR(calc.cgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.sgstTotal > 0 && (
            <div className="flex justify-between">
              <span>SGST</span>
              <span>{formatINR(calc.sgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.igstTotal > 0 && (
            <div className="flex justify-between">
              <span>IGST</span>
              <span>{formatINR(calc.igstTotal, doc.currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold pt-1 border-t border-slate-300">
            <span>NET PAYABLE</span>
            <span>{formatINR(calc.grandTotal, doc.currency)}</span>
          </div>
        </div>

        <div className="flex flex-col items-center pt-1 text-center space-y-1">
          <QrCodeCanvas
            value={upiUri}
            size={76}
            darkColor={qrStyle.fgColor}
            lightColor={qrStyle.bgColor}
            margin={qrStyle.margin}
            errorCorrectionLevel={qrStyle.errorCorrection}
            alt="UPI Payment QR"
          />
          {qrStyle.showVpa && (
            <div className="text-[9px] text-slate-600">{qrStyle.caption} ({org.upiVpa})</div>
          )}
          <div className="text-[9px] text-slate-500 pt-1">Thank you for your business!</div>
        </div>
      </div>
    );
  }

  return (
    <div className={sizeClass}>
      {copyRibbon}
      <div
        className={`print-only-sheet bg-white text-slate-900 rounded-xl overflow-hidden ${
          isBordered ? 'border-2 border-slate-900 shadow-none' : 'border border-slate-200 shadow-xs'
        } ${isCompact || paperSize === 'a5' ? 'p-5 text-[11px] max-w-lg mx-auto' : 'p-6 sm:p-8 text-xs'}`}
      >
      {/* Top Banner / Header */}
      <div
        className={`flex flex-wrap items-start justify-between gap-4 pb-5 ${
          isObsidian
            ? '-mx-6 -mt-6 sm:-mx-8 sm:-mt-8 mb-5 bg-slate-950 text-white px-6 py-5 sm:px-8'
            : isClassic
              ? 'border-b-2 border-slate-900'
              : isMinimal
                ? 'border-b border-slate-200'
                : 'border-b-2'
        }`}
        style={!isClassic && !isMinimal && !isObsidian ? { borderColor: effectiveBrand } : undefined}
      >
        <div className="flex items-start gap-3">
          {org.logoUrl && (
            <img
              src={org.logoUrl}
              alt={org.name}
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-lg object-contain border border-slate-200 bg-white p-0.5"
            />
          )}
          <div>
            <div className={`font-display text-lg font-bold ${isObsidian ? 'text-white' : 'text-slate-900'}`}>
              {org.legalName || org.name}
            </div>
            <div className={`mt-0.5 text-[11px] max-w-xs ${isObsidian ? 'text-slate-300' : 'text-slate-600'}`}>
              {org.address}, {org.city} - {org.pincode}
            </div>
            <div className={`mt-1 font-mono text-[11px] ${isObsidian ? 'text-slate-200' : 'text-slate-700'}`}>
              GSTIN: <span className="font-semibold">{org.gstin}</span> · PAN: {org.pan || org.gstin.slice(2, 12)}
            </div>
            <div className={`text-[11px] ${isObsidian ? 'text-slate-400' : 'text-slate-500'}`}>
              {org.phone} · {org.email}
            </div>
          </div>
        </div>

        <div className="text-right">
          <div
            className="font-display text-xl font-bold tracking-tight uppercase"
            style={{ color: isObsidian ? '#818cf8' : isClassic || isMinimal ? '#0f172a' : effectiveBrand }}
          >
            {calc.documentTitle}
          </div>
          <div className={`mt-1 font-mono text-sm font-semibold ${isObsidian ? 'text-white' : 'text-slate-900'}`}>
            #{doc.invoiceNumber || 'DRAFT'}
          </div>
          <div className={`mt-1 text-[11px] font-mono ${isObsidian ? 'text-slate-300' : 'text-slate-500'}`}>
            Date: {doc.issueDate} · Due: {doc.dueDate}
          </div>
          {doc.isRcm && (
            <div className={`mt-1 text-[11px] font-semibold ${isObsidian ? 'text-rose-300' : 'text-red-700'}`}>
              Reverse Charge Applicable (RCM)
            </div>
          )}
        </div>
      </div>

      {/* IRN / E-Way Bill Banner if Generated */}
      {doc.eInvoice?.irn && doc.eInvoice.status === 'generated' && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[10px]">
          <div className="min-w-0">
            <div className="font-semibold text-slate-800">e-Invoice IRN Verified (NIC IRP)</div>
            <div className="font-mono text-slate-600 truncate">IRN: {doc.eInvoice.irn}</div>
            <div className="font-mono text-slate-500">Ack No: {doc.eInvoice.ackNo}</div>
          </div>
          <QrCodeCanvas value={doc.eInvoice.signedQr || doc.eInvoice.irn} size={52} alt="IRN QR" />
        </div>
      )}

      {/* Bill To & Place of Supply */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Bill To</div>
          <div className="mt-1 font-semibold text-slate-900">{party?.companyName || party?.name || 'Select Customer'}</div>
          {party?.billingAddress && <div className="mt-0.5 text-[11px] text-slate-600">{party.billingAddress}</div>}
          <div className="mt-1 font-mono text-[11px] text-slate-700">
            GSTIN: {party?.gstin || 'Unregistered / Consumer'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Supply &amp; Tax Metadata</div>
          <div className="mt-1 text-[11px] text-slate-700">
            Place of Supply: <span className="font-semibold">{posState ? `${posState.code} - ${posState.name}` : doc.placeOfSupplyCode}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-700">
            Tax Mode: <span className="font-mono uppercase">{calc.taxMode.replace('_', ' + ')}</span> · Pricing: <span className="capitalize">{doc.pricingMode}</span>
          </div>
          {doc.eWayBill?.ewbNo && doc.eWayBill.status !== 'cancelled' && (
            <div className="mt-0.5 font-mono text-[11px] text-slate-600">
              E-Way Bill: {doc.eWayBill.ewbNo} · Veh: {doc.eWayBill.vehicleNo}
              {doc.eWayBill.distanceKm ? ` · ${doc.eWayBill.distanceKm} km` : ''}
              {doc.eWayBill.validUpto ? ` · Valid upto ${doc.eWayBill.validUpto}` : ''}
            </div>
          )}
          {doc.customFields && doc.customFields.length > 0 && (
            <div className="mt-1 text-[11px] text-slate-600">
              {doc.customFields.map((cf, i) => `${cf.label}: ${cf.value}`).join(' · ')}
            </div>
          )}
        </div>
      </div>

      {/* Line Items Table */}
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr
              className="border-y text-[11px] font-semibold"
              style={{
                backgroundColor: isMinimal ? '#ffffff' : `${effectiveBrand}12`,
                borderColor: isClassic ? '#0f172a' : '#e2e8f0',
                color: isMinimal ? '#475569' : effectiveBrand,
              }}
            >
              <th className="py-2 px-2">#</th>
              <th className="py-2 px-2">Item &amp; Description</th>
              <th className="py-2 px-2">HSN/SAC</th>
              <th className="py-2 px-2 text-right">Qty</th>
              <th className="py-2 px-2 text-right">Rate</th>
              <th className="py-2 px-2 text-right">Taxable</th>
              {!isCompact && <th className="py-2 px-2 text-right">GST %</th>}
              <th className="py-2 px-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {calc.items.map((item, idx) => (
              <tr key={idx}>
                <td className="py-2 px-2 font-mono text-slate-400">{idx + 1}</td>
                <td className="py-2 px-2">
                  <div className="font-medium text-slate-900">{item.name || 'Item'}</div>
                  {item.description && <div className="text-[10px] text-slate-500">{item.description}</div>}
                </td>
                <td className="py-2 px-2 font-mono text-slate-600">{item.hsnSac}</td>
                <td className="py-2 px-2 text-right font-mono">{item.quantity} {item.unit}</td>
                <td className="py-2 px-2 text-right font-mono">{formatINR(item.unitPrice, doc.currency)}</td>
                <td className="py-2 px-2 text-right font-mono">{formatINR(item.taxableValue, doc.currency)}</td>
                {!isCompact && (
                  <td className="py-2 px-2 text-right font-mono">
                    {item.effectiveGstRate}%{item.effectiveCessRate > 0 ? `+${item.effectiveCessRate}%` : ''}
                  </td>
                )}
                <td className="py-2 px-2 text-right font-mono font-semibold text-slate-900">
                  {formatINR(item.lineTotal, doc.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* HSN Tax Summary for Detailed / Classic Templates */}
      {(isDetailed || isClassic) && calc.hsnSummary.length > 0 && (
        <div className="mt-4 rounded-lg border border-slate-200 p-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            HSN / SAC Tax Breakup
          </div>
          <table className="w-full text-[10px] font-mono">
            <thead>
              <tr className="text-slate-500 border-b border-slate-200">
                <th className="py-1 text-left">HSN/SAC</th>
                <th className="py-1 text-right">Taxable</th>
                <th className="py-1 text-right">CGST</th>
                <th className="py-1 text-right">SGST/UT</th>
                <th className="py-1 text-right">IGST</th>
                <th className="py-1 text-right">Total Tax</th>
              </tr>
            </thead>
            <tbody>
              {calc.hsnSummary.map((h, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0">
                  <td className="py-1">{h.hsnSac}</td>
                  <td className="py-1 text-right">{formatINR(h.taxableValue, doc.currency)}</td>
                  <td className="py-1 text-right">{formatINR(h.cgstAmount, doc.currency)}</td>
                  <td className="py-1 text-right">{formatINR(h.sgstAmount + h.utgstAmount, doc.currency)}</td>
                  <td className="py-1 text-right">{formatINR(h.igstAmount, doc.currency)}</td>
                  <td className="py-1 text-right font-semibold">{formatINR(h.totalTax, doc.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Totals & UPI QR Footer */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start border-t border-slate-200 pt-4">
        <div className="sm:col-span-7 space-y-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Amount in Words</div>
            <div className="mt-0.5 text-[11px] font-medium text-slate-800">{calc.amountInWords}</div>
          </div>

          <div className="flex items-center gap-3">
            <QrCodeCanvas
              value={upiUri}
              size={86}
              darkColor={qrStyle.fgColor}
              lightColor={qrStyle.bgColor}
              margin={qrStyle.margin}
              errorCorrectionLevel={qrStyle.errorCorrection}
              alt="UPI Payment QR"
            />
            <div className="text-[11px] text-slate-600 space-y-0.5">
              <div className="font-semibold text-slate-900">{qrStyle.caption}</div>
              {qrStyle.showVpa && <div className="font-mono text-[10px]">UPI ID: {org.upiVpa}</div>}
              {qrStyle.showAmount && payableAmount > 0 && (
                <div className="font-mono text-[10px] text-slate-700">
                  Amount: {formatINR(payableAmount, doc.currency)}
                </div>
              )}
              {qrStyle.showBankDetails && (
                <>
                  <div>Bank: {org.bankDetails?.bankName || '—'} · A/C: <span className="font-mono">{org.bankDetails?.accountNo || '—'}</span></div>
                  <div>IFSC: <span className="font-mono">{org.bankDetails?.ifsc || '—'}</span></div>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="sm:col-span-5 space-y-1.5 font-mono text-[11px]">
          <div className="flex justify-between text-slate-600">
            <span className="font-sans">Taxable Subtotal</span>
            <span>{formatINR(calc.taxableSubtotal, doc.currency)}</span>
          </div>
          {calc.billDiscountTotal > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span className="font-sans">Bill Discount</span>
              <span>-{formatINR(calc.billDiscountTotal, doc.currency)}</span>
            </div>
          )}
          {calc.shippingCharges > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">Shipping</span>
              <span>{formatINR(calc.shippingCharges, doc.currency)}</span>
            </div>
          )}
          {calc.cgstTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">CGST</span>
              <span>{formatINR(calc.cgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.sgstTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">SGST</span>
              <span>{formatINR(calc.sgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.utgstTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">UTGST</span>
              <span>{formatINR(calc.utgstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.igstTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">IGST</span>
              <span>{formatINR(calc.igstTotal, doc.currency)}</span>
            </div>
          )}
          {calc.cessTotal > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">GST Cess</span>
              <span>{formatINR(calc.cessTotal, doc.currency)}</span>
            </div>
          )}
          {calc.tdsAmount > 0 && (
            <div className="flex justify-between text-amber-700">
              <span className="font-sans">Less TDS</span>
              <span>-{formatINR(calc.tdsAmount, doc.currency)}</span>
            </div>
          )}
          {calc.tcsAmount > 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">Add TCS</span>
              <span>+{formatINR(calc.tcsAmount, doc.currency)}</span>
            </div>
          )}
          {calc.adjustment !== 0 && (
            <div className="flex justify-between text-slate-600">
              <span className="font-sans">Adjustment</span>
              <span>{formatINR(calc.adjustment, doc.currency)}</span>
            </div>
          )}
          <div
            className="flex justify-between border-t-2 pt-2 text-sm font-bold text-slate-900"
            style={{ borderColor: isClassic || isMinimal ? '#0f172a' : effectiveBrand }}
          >
            <span className="font-display">Grand Total</span>
            <span>{formatINR(calc.grandTotal, doc.currency)}</span>
          </div>
          {calc.taxPayableUnderRcm > 0 && (
            <div className="text-[10px] font-sans text-red-700 text-right">
              Tax payable by recipient (RCM): {formatINR(calc.taxPayableUnderRcm, doc.currency)}
            </div>
          )}
        </div>
      </div>

      {/* Notes, Terms & Signature */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-12 gap-4 border-t border-slate-100 pt-4 text-[10px] text-slate-500">
        <div className="sm:col-span-8 space-y-1">
          {doc.notes && (
            <div>
              <span className="font-semibold text-slate-700">Notes: </span>
              {doc.notes}
            </div>
          )}
          {doc.terms && (
            <div>
              <span className="font-semibold text-slate-700">Terms &amp; Conditions: </span>
              {doc.terms}
            </div>
          )}
        </div>
        <div className="sm:col-span-4 text-right">
          <div className="h-10" />
          <div className="border-t border-slate-300 pt-1 font-semibold text-slate-800">
            For {org.name}
          </div>
          <div>{org.signatureName || 'Authorised Signatory'}</div>
        </div>
      </div>
    </div>
    </div>
  );
};
