import React from 'react';
import {
  buildUpiUri,
  calculateInvoiceTotals,
  formatINR,
  getStateByCode,
  type SupplyType,
} from '../shared/gst.ts';
import { useUpiQrStyle } from '../lib/upi-qr-style.ts';
import type { Organization, Party } from '../types/app.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';

export const INVOICE_TEMPLATES = [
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
  eWayBill?: { ewbNo?: string; vehicleNo?: string; transporterName?: string; validUpto?: string } | null;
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

export const InvoicePreviewSheet: React.FC<{
  org: Organization;
  party?: Party;
  doc: PreviewDocumentData;
}> = ({ org, party, doc }) => {
  const brandColor = org.brandColor || '#4f46e5';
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
  const payableAmount = doc.balanceDue !== undefined && doc.balanceDue > 0 ? doc.balanceDue : calc.grandTotal;
  const upiUri = buildUpiUri({
    vpa: org.upiVpa || 'business@okicici',
    payeeName: org.upiPayeeName || org.name,
    amount: payableAmount,
    invoiceNumber: doc.invoiceNumber || 'INV',
    includeAmount: qrStyle.showAmount,
  });

  const isClassic = doc.templateId === 'classic-gst' || doc.templateId === 'corporate-bordered';
  const isMinimal = doc.templateId === 'modern-minimal';
  const isCompact = doc.templateId === 'compact-retail';
  const isDetailed = doc.templateId === 'detailed-export' || doc.templateId === 'corporate-bordered';
  const isObsidian = doc.templateId === 'obsidian-pro';
  const isEmerald = doc.templateId === 'emerald-ledger';
  const isSaffron = doc.templateId === 'saffron-retail';
  const isBordered = doc.templateId === 'corporate-bordered';
  const isThermal = doc.templateId === 'thermal-80mm';

  const effectiveBrand = isEmerald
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
    <div
      className={`print-only-sheet bg-white text-slate-900 rounded-xl overflow-hidden ${
        isBordered ? 'border-2 border-slate-900 shadow-none' : 'border border-slate-200 shadow-xs'
      } ${isCompact ? 'p-5 text-[11px] max-w-lg mx-auto' : 'p-6 sm:p-8 text-xs'}`}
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
          {doc.eWayBill?.ewbNo && (
            <div className="mt-0.5 font-mono text-[11px] text-slate-600">
              E-Way Bill: {doc.eWayBill.ewbNo} · Veh: {doc.eWayBill.vehicleNo}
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
  );
};
