import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import {
  amountInWordsINR,
  buildUpiUri,
  calculateInvoiceTotals,
  getStateByCode,
  type SupplyType,
} from '../shared/gst.ts';
import type { PreviewDocumentData } from '../components/InvoicePreviewTemplates.tsx';
import type { InvoiceRecord, Organization, Party } from '../types/app.ts';
import {
  loadInvoiceStyle,
  normalizeInvoiceStyle,
  resolvePdfFont,
  type InvoiceStyle,
  type ThermalHeaderStyle,
} from './invoice-style.ts';

export type PaperSize = 'a4' | 'a5' | 'thermal80' | 'thermal58';

export const INVOICE_COPY_LABELS = [
  { id: 'none', label: 'No Copy Label' },
  { id: 'original', label: 'ORIGINAL FOR RECIPIENT' },
  { id: 'duplicate', label: 'DUPLICATE FOR TRANSPORTER' },
  { id: 'triplicate', label: 'TRIPLICATE FOR SUPPLIER' },
] as const;

export type CopyLabelId = (typeof INVOICE_COPY_LABELS)[number]['id'];

export function getCopyLabelText(copyLabelId?: string): string {
  if (!copyLabelId || copyLabelId === 'none') return '';
  const hit = INVOICE_COPY_LABELS.find((c) => c.id === copyLabelId);
  return hit ? hit.label : copyLabelId;
}

export interface InvoicePdfOptions {
  paperSize?: PaperSize;
  accentColor?: string;
  copyLabel?: string;
  showQrAmount?: boolean;
  invoiceStyle?: Partial<InvoiceStyle>;
  showPlatformBranding?: boolean;
}

type RGB = [number, number, number];

function hexToRgb(hex: string | undefined, fallback: RGB = [26, 86, 219]): RGB {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixWithWhite(rgb: RGB, ratio: number): RGB {
  return [
    Math.round(rgb[0] + (255 - rgb[0]) * ratio),
    Math.round(rgb[1] + (255 - rgb[1]) * ratio),
    Math.round(rgb[2] + (255 - rgb[2]) * ratio),
  ];
}

function getTemplateDefaultHex(templateId: string, orgBrand?: string): string {
  switch (templateId) {
    case 'modern-blue-banner':
      return '#1a56db';
    case 'gst-boxed-hsn':
      return '#1e3a8a';
    case 'consulting-clean-pro':
      return '#0f172a';
    case 'retail-minimal-clean':
      return '#334155';
    case 'emerald-ledger':
      return '#047857';
    case 'obsidian-pro':
      return '#0f172a';
    case 'saffron-retail':
      return '#c2410c';
    case 'corporate-bordered':
      return '#1e293b';
    default:
      return orgBrand || '#4f46e5';
  }
}

function fmtMoney(amount: number, currency = 'INR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  const prefix = currency === 'INR' ? 'Rs. ' : `${currency} `;
  return `${safe < 0 ? '-' : ''}${prefix}${formatted}`;
}

function fmtDate(iso?: string): string {
  if (!iso) return '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(parts[1]) - 1;
  if (idx < 0 || idx > 11) return iso;
  return `${parts[2]} ${months[idx]} ${parts[0]}`;
}

function safeFileSegment(value: string): string {
  return (value || 'invoice').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'invoice';
}

function isSafeLogoUrl(url?: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed) || /^https?:\/\//i.test(trimmed);
}

async function loadLogoDataUrl(
  url?: string,
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!url || !isSafeLogoUrl(url)) return null;
  if (typeof window === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return resolve(null);
        const scale = Math.min(1, 240 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };
    img.src = url;
  });
}

async function makeQrPngDataUrl(text: string, sizePx = 220): Promise<string | null> {
  try {
    return await QRCode.toDataURL(text, {
      width: sizePx,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    return null;
  }
}

export function invoiceRecordToPreviewDoc(inv: InvoiceRecord): PreviewDocumentData {
  return {
    invoiceNumber: inv.invoiceNumber,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    currency: inv.currency || 'INR',
    placeOfSupplyCode: inv.placeOfSupplyCode,
    supplyType: inv.supplyType,
    pricingMode: inv.pricingMode,
    isRcm: inv.isRcm,
    isComposition: inv.isComposition,
    billDiscountType: inv.billDiscountType,
    billDiscountValue: inv.billDiscountValue,
    shippingCharges: inv.shippingCharges,
    shippingGstRate: inv.shippingGstRate || 18,
    adjustment: inv.adjustment,
    tdsRate: inv.tdsRate,
    tcsRate: inv.tcsRate,
    notes: inv.notes || '',
    terms: inv.terms || '',
    templateId: inv.templateId || 'modern-blue-banner',
    balanceDue: inv.balanceDue,
    customFields: inv.customFields || [],
    eInvoice: inv.eInvoice || null,
    eWayBill: inv.eWayBill || null,
    items: (inv.items || []).map((l) => ({
      name: l.name,
      description: l.description || '',
      hsnSac: l.hsnSac || '',
      quantity: l.quantity,
      unit: l.unit || 'PCS',
      unitPrice: l.unitPrice,
      discountType: l.discountType || 'percent',
      discountValue: l.discountValue || 0,
      gstRate: l.gstRate,
      cessRate: l.cessRate || 0,
      taxTreatment: l.taxTreatment || 'taxable',
    })),
  };
}

export async function generateInvoicePdfDoc(
  org: Organization,
  party: Party | undefined,
  data: PreviewDocumentData,
  options: InvoicePdfOptions = {},
): Promise<jsPDF> {
  const resolvedStyle = normalizeInvoiceStyle({
    ...loadInvoiceStyle(org.id),
    ...(options.invoiceStyle ?? {}),
  });
  const { font: pdfFont, headingScale } = resolvePdfFont(resolvedStyle);
  const thermalHeader: ThermalHeaderStyle = resolvedStyle.thermalHeader;
  const paperSize: PaperSize =
    options.paperSize ||
    (data.templateId === 'thermal-80mm'
      ? resolvedStyle.thermalWidth === '58mm'
        ? 'thermal58'
        : 'thermal80'
      : data.templateId === 'compact-retail'
        ? 'a5'
        : 'a4');
  const accentHex = options.accentColor || getTemplateDefaultHex(data.templateId, org.brandColor);
  const accent = hexToRgb(accentHex);
  const accentLight = mixWithWhite(accent, 0.92);
  const copyText = getCopyLabelText(options.copyLabel);
  const showBranding = options.showPlatformBranding ?? Boolean(org.showPlatformBranding);

  const calc = calculateInvoiceTotals({
    supplierStateCode: org.stateCode || '29',
    placeOfSupplyCode: data.placeOfSupplyCode || org.stateCode || '29',
    supplyType: (data.supplyType as SupplyType) || 'regular',
    isComposition: data.isComposition || org.isComposition,
    pricingMode: data.pricingMode,
    isRcm: data.isRcm,
    billDiscountType: data.billDiscountType,
    billDiscountValue: data.billDiscountValue,
    shippingCharges: data.shippingCharges,
    shippingGstRate: data.shippingGstRate,
    adjustment: data.adjustment,
    tdsRate: data.tdsRate,
    tcsRate: data.tcsRate,
    items: data.items,
  });

  const payableAmount = data.balanceDue !== undefined && data.balanceDue > 0 ? data.balanceDue : calc.grandTotal;
  const amountPaid =
    data.balanceDue !== undefined ? Math.max(0, Math.round((calc.grandTotal - data.balanceDue) * 100) / 100) : 0;
  const orgState = getStateByCode(org.stateCode);
  const posState = getStateByCode(data.placeOfSupplyCode);
  const posLabel = posState ? `${posState.code}-${posState.name}` : data.placeOfSupplyCode;

  const upiUri = org.upiVpa
    ? buildUpiUri({
        vpa: org.upiVpa,
        payeeName: org.upiPayeeName || org.name,
        amount: payableAmount,
        invoiceNumber: data.invoiceNumber || 'INV',
        includeAmount: options.showQrAmount !== false,
      })
    : '';

  const [logoImg, qrDataUrl] = await Promise.all([
    loadLogoDataUrl(org.logoUrl),
    upiUri ? makeQrPngDataUrl(upiUri) : Promise.resolve(null),
  ]);

  // Thermal 80mm / 58mm compact vector receipt
  if (paperSize === 'thermal80' || paperSize === 'thermal58') {
    const is58 = paperSize === 'thermal58';
    const rollW = is58 ? 58 : 80;
    const mx = is58 ? 3 : 5;
    const cw = rollW - mx * 2;
    const cx = rollW / 2;
    const headerPad = thermalHeader === 'ultra-compact' ? 4 : thermalHeader === 'compact' ? 5.5 : 7;
    const estHeight = Math.max(
      125,
      (thermalHeader === 'ultra-compact' ? 92 : thermalHeader === 'compact' ? 105 : 128) +
        calc.items.length * (is58 ? 10 : 11) +
        (qrDataUrl ? (is58 ? 28 : 34) : 0) +
        (resolvedStyle.thermalShowLogo && logoImg ? 14 : 0) +
        (showBranding ? 7 : 0),
    );
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [rollW, estHeight], compress: true });
    let y = headerPad;

    // Optional Logo
    if (resolvedStyle.thermalShowLogo && logoImg && thermalHeader !== 'ultra-compact') {
      const box = is58 ? 8 : 11;
      const ratio = Math.min(box / logoImg.width, box / logoImg.height);
      const lw = logoImg.width * ratio;
      const lh = logoImg.height * ratio;
      pdf.addImage(logoImg.dataUrl, 'PNG', cx - lw / 2, y - 2, lw, lh);
      y += lh + 2.2;
    }

    if (thermalHeader === 'ultra-compact') {
      // Single tight strip with name + GSTIN + optional tagline
      pdf.setFillColor(241, 245, 249);
      pdf.rect(mx, y - 2.6, cw, resolvedStyle.thermalTagline ? 8.8 : 5.8, 'F');
      pdf.setFont(pdfFont, 'bold');
      pdf.setFontSize((is58 ? 7.6 : 8.8) * headingScale);
      pdf.setTextColor(15, 23, 42);
      pdf.text((org.name || 'Business').slice(0, is58 ? 20 : 28), mx + 1.4, y + 1.3);
      if (org.gstin) {
        pdf.setFont(pdfFont, 'normal');
        pdf.setFontSize(is58 ? 5.2 : 6.1);
        pdf.setTextColor(51, 65, 85);
        pdf.text(is58 ? org.gstin : `GSTIN ${org.gstin}`, rollW - mx - 1.4, y + 1.3, { align: 'right' });
      }
      if (resolvedStyle.thermalTagline) {
        pdf.setFont(pdfFont, 'normal');
        pdf.setFontSize(is58 ? 5.4 : 6);
        pdf.setTextColor(100, 116, 139);
        pdf.text(resolvedStyle.thermalTagline, mx + 1.4, y + 4.8);
        y += 8.2;
      } else {
        y += 5.2;
      }
      if (resolvedStyle.thermalShowAddress || resolvedStyle.thermalShowContact) {
        const inlineParts = [
          resolvedStyle.thermalShowAddress ? [org.city, org.pincode].filter(Boolean).join('-') : '',
          resolvedStyle.thermalShowContact && org.phone ? `Ph:${org.phone}` : '',
        ].filter(Boolean);
        if (inlineParts.length) {
          pdf.setFont(pdfFont, 'normal');
          pdf.setFontSize(is58 ? 5.2 : 6);
          pdf.setTextColor(71, 85, 105);
          pdf.text(inlineParts.join(' · '), cx, y, { align: 'center' });
          y += 2.8;
        }
      }
    } else if (thermalHeader === 'compact') {
      // Compact 2-line centered header saving ~30% roll paper
      pdf.setFont(pdfFont, 'bold');
      pdf.setFontSize((is58 ? 9 : 10.5) * headingScale);
      pdf.setTextColor(15, 23, 42);
      pdf.text(org.name || 'Business', cx, y, { align: 'center' });
      y += is58 ? 3.2 : 3.6;
      if (resolvedStyle.thermalTagline) {
        pdf.setFont(pdfFont, 'normal');
        pdf.setFontSize(is58 ? 5.5 : 6.2);
        pdf.setTextColor(...accent);
        pdf.text(resolvedStyle.thermalTagline, cx, y, { align: 'center' });
        y += 2.9;
      }
      pdf.setFont(pdfFont, 'normal');
      pdf.setFontSize(is58 ? 5.5 : 6.4);
      pdf.setTextColor(71, 85, 105);
      const compactMeta = [
        org.gstin ? `GSTIN: ${org.gstin}` : '',
        resolvedStyle.thermalShowContact && org.phone ? `Ph: ${org.phone}` : '',
      ].filter(Boolean);
      if (compactMeta.length) {
        pdf.text(compactMeta.join(' · '), cx, y, { align: 'center' });
        y += 3;
      }
      if (resolvedStyle.thermalShowAddress && (org.city || org.address)) {
        const shortAddr = [org.city, org.pincode].filter(Boolean).join(' - ') || org.address;
        pdf.text(shortAddr, cx, y, { align: 'center' });
        y += 2.9;
      }
    } else {
      // Standard Full thermal header
      pdf.setFont(pdfFont, 'bold');
      pdf.setFontSize((is58 ? 9.5 : 11.5) * headingScale);
      pdf.setTextColor(15, 23, 42);
      pdf.text(org.legalName || org.name || 'Business', cx, y, { align: 'center' });
      y += 3.8;
      if (resolvedStyle.thermalTagline) {
        pdf.setFont(pdfFont, 'normal');
        pdf.setFontSize(is58 ? 5.8 : 6.5);
        pdf.setTextColor(...accent);
        pdf.text(resolvedStyle.thermalTagline, cx, y, { align: 'center' });
        y += 3.2;
      }
      pdf.setFont(pdfFont, 'normal');
      pdf.setFontSize(is58 ? 5.8 : 7);
      pdf.setTextColor(71, 85, 105);
      if (org.gstin) {
        pdf.text(`GSTIN: ${org.gstin}`, cx, y, { align: 'center' });
        y += 3.3;
      }
      if (resolvedStyle.thermalShowAddress && (org.address || org.city)) {
        const addrLine = [org.address, org.city, org.pincode].filter(Boolean).join(', ');
        const wrapped = pdf.splitTextToSize(addrLine, cw);
        pdf.text(wrapped, cx, y, { align: 'center' });
        y += wrapped.length * 3;
      }
      if (resolvedStyle.thermalShowContact && (org.phone || org.email)) {
        const contactLine = [org.phone ? `Ph: ${org.phone}` : '', org.email || ''].filter(Boolean).join(' · ');
        pdf.text(contactLine, cx, y, { align: 'center' });
        y += 3.4;
      }
    }

    pdf.setDrawColor(148, 163, 184);
    pdf.setLineDashPattern([1, 1], 0);
    pdf.line(mx, y, rollW - mx, y);
    y += thermalHeader === 'ultra-compact' ? 3 : 3.8;
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize((is58 ? 6.8 : 8) * (pdfFont === 'courier' ? 0.94 : 1));
    pdf.setTextColor(15, 23, 42);
    pdf.text(calc.documentTitle, cx, y, { align: 'center' });
    y += 3.6;
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(is58 ? 5.8 : 6.9);
    pdf.text(`Inv: ${data.invoiceNumber || 'DRAFT'}`, mx, y);
    pdf.text(fmtDate(data.issueDate), rollW - mx, y, { align: 'right' });
    y += 3.2;
    if (party) {
      pdf.text(`To: ${(party.companyName || party.name).slice(0, is58 ? 24 : 36)}`, mx, y);
      y += 3.2;
    }
    pdf.line(mx, y, rollW - mx, y);
    y += 2.6;

    autoTable(pdf, {
      startY: y,
      margin: { left: mx, right: mx },
      theme: 'plain',
      styles: { font: pdfFont, fontSize: is58 ? 5.6 : 6.5, cellPadding: is58 ? 0.8 : 1.1, textColor: [15, 23, 42] },
      headStyles: { fontStyle: 'bold', fillColor: [241, 245, 249], textColor: [15, 23, 42] },
      head: [['Item', 'Qty', 'Amt']],
      body: calc.items.map((it) => [
        `${it.name}\n@${it.gstRate}%`,
        `${it.quantity}`,
        fmtMoney(it.lineTotal, data.currency).replace('Rs. ', ''),
      ]),
      columnStyles: is58
        ? { 0: { cellWidth: 28 }, 1: { cellWidth: 9, halign: 'right' }, 2: { cellWidth: 15, halign: 'right' } }
        : { 0: { cellWidth: 39 }, 1: { cellWidth: 11, halign: 'right' }, 2: { cellWidth: 20, halign: 'right' } },
    });

    y = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 18;
    y += 2;
    pdf.line(mx, y, rollW - mx, y);
    y += 3.6;
    pdf.setFontSize(is58 ? 6 : 7);
    pdf.text('Taxable', mx, y);
    pdf.text(fmtMoney(calc.taxableSubtotal, data.currency), rollW - mx, y, { align: 'right' });
    y += 3.2;
    if (calc.taxMode === 'igst') {
      pdf.text('IGST', mx, y);
      pdf.text(fmtMoney(calc.igstTotal, data.currency), rollW - mx, y, { align: 'right' });
      y += 3.2;
    } else if (calc.totalTax > 0) {
      pdf.text('CGST + SGST/UTGST', mx, y);
      pdf.text(fmtMoney(calc.cgstTotal + calc.sgstTotal + calc.utgstTotal, data.currency), rollW - mx, y, { align: 'right' });
      y += 3.2;
    }
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize(is58 ? 8 : 9.4);
    pdf.text('TOTAL', mx, y + 1);
    pdf.text(fmtMoney(calc.grandTotal, data.currency), rollW - mx, y + 1, { align: 'right' });
    y += 5.5;

    if (qrDataUrl) {
      const qSize = is58 ? 19 : 24;
      pdf.addImage(qrDataUrl, 'PNG', cx - qSize / 2, y, qSize, qSize);
      y += qSize + 2.2;
      pdf.setFont(pdfFont, 'normal');
      pdf.setFontSize(is58 ? 5.6 : 6.4);
      pdf.text(`Scan to Pay: ${org.upiVpa}`, cx, y, { align: 'center' });
      y += 3.5;
    }
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(is58 ? 5.6 : 6.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text('Thank you for your business!', cx, y, { align: 'center' });
    if (showBranding) {
      y += is58 ? 3.2 : 3.8;
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.15);
      pdf.setLineDashPattern([0.8, 0.8], 0);
      pdf.line(mx + 4, y - 1.6, rollW - mx - 4, y - 1.6);
      pdf.setLineDashPattern([], 0);
      pdf.setFont(pdfFont, 'bold');
      pdf.setFontSize(is58 ? 5.1 : 5.8);
      pdf.setTextColor(100, 116, 139);
      pdf.text('Powered by VyaparFlow', cx, y + 1.2, { align: 'center' });
    }
    pdf.setLineDashPattern([], 0);
    return pdf;
  }

  // Standard A4 (210x297) or A5 (148x210) crisp vector invoice
  const isA5 = paperSize === 'a5';
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isA5 ? 'a5' : 'a4',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = isA5 ? 8 : 12;
  const contentW = pageW - margin * 2;
  const s = isA5 ? 0.78 : 1; // typography scaling factor for A5
  const darkBanner =
    data.templateId === 'modern-blue-banner' ||
    data.templateId === 'indigo-executive' ||
    data.templateId === 'emerald-ledger' ||
    data.templateId === 'obsidian-pro' ||
    data.templateId === 'saffron-retail';
  const boxedLayout = data.templateId === 'gst-boxed-hsn' || data.templateId === 'corporate-bordered';

  let y = margin;

  // ---------- HEADER ----------
  if (darkBanner) {
    const headerH = isA5 ? 20 : 25;
    pdf.setFillColor(...accent);
    pdf.rect(0, 0, pageW, headerH, 'F');
    let titleX = margin;
    if (logoImg) {
      const box = isA5 ? 12 : 15;
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(margin, (headerH - box) / 2, box, box, 1.5, 1.5, 'F');
      const ratio = Math.min((box - 2) / logoImg.width, (box - 2) / logoImg.height);
      const lw = logoImg.width * ratio;
      const lh = logoImg.height * ratio;
      pdf.addImage(logoImg.dataUrl, 'PNG', margin + (box - lw) / 2, (headerH - lh) / 2, lw, lh);
      titleX = margin + box + 4;
    }

    pdf.setTextColor(255, 255, 255);
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize((isA5 ? 13 : 16.5) * headingScale);
    pdf.text(org.name || 'VyaparFlow Business', titleX, headerH / 2 - 1);
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(isA5 ? 7 : 8.2);
    pdf.text(
      `${calc.documentTitle}${data.isRcm ? ' · REVERSE CHARGE (RCM)' : ''}`,
      titleX,
      headerH / 2 + 4.5,
    );

    // Right side Invoice # / Copy label
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize(isA5 ? 8.5 : 10);
    pdf.text(`#${data.invoiceNumber || 'DRAFT'}`, pageW - margin, headerH / 2 - 1, { align: 'right' });
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(isA5 ? 6.2 : 7);
    if (copyText) {
      pdf.text(copyText, pageW - margin, headerH / 2 + 4.2, { align: 'right' });
    } else {
      pdf.text(`Issued ${fmtDate(data.issueDate)}`, pageW - margin, headerH / 2 + 4.2, { align: 'right' });
    }
    y = headerH + (isA5 ? 4 : 6);
  } else {
    // Clean / Boxed executive header
    if (boxedLayout) {
      pdf.setDrawColor(...accent);
      pdf.setLineWidth(0.5);
      pdf.line(margin, y, pageW - margin, y);
      y += 4;
    } else {
      pdf.setFillColor(...accent);
      pdf.rect(margin, y, contentW, 1.4, 'F');
      y += 5;
    }
    let titleX = margin;
    if (logoImg) {
      const box = isA5 ? 11 : 14;
      const ratio = Math.min(box / logoImg.width, box / logoImg.height);
      const lw = logoImg.width * ratio;
      const lh = logoImg.height * ratio;
      pdf.addImage(logoImg.dataUrl, 'PNG', margin, y, lw, lh);
      titleX = margin + lw + 3.5;
    }
    pdf.setTextColor(15, 23, 42);
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize((isA5 ? 12.5 : 15.5) * headingScale);
    pdf.text(org.name || 'VyaparFlow Business', titleX, y + 5);
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(isA5 ? 6.8 : 7.8);
    pdf.setTextColor(71, 85, 105);
    const subParts = [org.gstin ? `GSTIN: ${org.gstin}` : '', org.phone ? `Ph: ${org.phone}` : ''].filter(Boolean);
    if (subParts.length) {
      pdf.text(subParts.join('  |  '), titleX, y + 9.5);
    }

    pdf.setTextColor(...accent);
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize(isA5 ? 10 : 12.5);
    pdf.text(calc.documentTitle, pageW - margin, y + 5, { align: 'right' });
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(isA5 ? 6.2 : 7);
    pdf.setTextColor(100, 116, 139);
    if (copyText) {
      pdf.text(copyText, pageW - margin, y + 9.2, { align: 'right' });
    }
    if (data.isRcm) {
      pdf.setTextColor(180, 83, 9);
      pdf.text('TAX PAYABLE UNDER REVERSE CHARGE (RCM)', pageW - margin, y + (copyText ? 12.8 : 9.2), {
        align: 'right',
      });
    }
    y += isA5 ? 13 : 16;
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.3);
    pdf.line(margin, y, pageW - margin, y);
    y += 4;
  }

  // ---------- SELLER / BUYER / META CARDS ----------
  const metaRows: Array<[string, string]> = [
    ['Invoice #', data.invoiceNumber || 'DRAFT'],
    ['Invoice Date', fmtDate(data.issueDate)],
    ['Due Date', fmtDate(data.dueDate)],
    ['Place of Supply', posLabel],
  ];
  if (data.customFields?.length) {
    for (const cf of data.customFields.slice(0, 3)) {
      if (cf.label && cf.value) metaRows.push([cf.label, cf.value]);
    }
  }

  const colGap = 4;
  const colW = (contentW - colGap * 2) / 3;
  const sellerLines = [
    org.legalName || org.name,
    [org.address, org.city, orgState?.name, org.pincode].filter(Boolean).join(', '),
    org.gstin ? `GSTIN: ${org.gstin}` : 'Unregistered Supplier',
    org.phone ? `Phone: ${org.phone}` : '',
    org.email ? `Email: ${org.email}` : '',
  ].filter(Boolean);

  const buyerLines = party
    ? [
        party.companyName || party.name,
        party.billingAddress || '',
        [party.stateCode ? `${party.stateCode}-${getStateByCode(party.stateCode)?.name || ''}` : '']
          .filter(Boolean)
          .join(''),
        party.gstin ? `GSTIN: ${party.gstin}` : 'Consumer / Unregistered (B2C)',
        party.phone ? `Phone: ${party.phone}` : '',
      ].filter(Boolean)
    : ['Walk-in / Cash Customer', 'Place of Supply: ' + posLabel];

  const cardTextSize = 7.4 * s;
  pdf.setFontSize(cardTextSize);
  const sellerWrapped = sellerLines.flatMap((line, i) =>
    pdf.splitTextToSize(line, colW - 6).map((txt: string) => ({ txt, bold: i === 0 })),
  );
  const buyerWrapped = buyerLines.flatMap((line, i) =>
    pdf.splitTextToSize(line, colW - 6).map((txt: string) => ({ txt, bold: i === 0 })),
  );
  const lineH = 3.8 * s;
  const blockH = Math.max(
    isA5 ? 20 : 25,
    8 + Math.max(sellerWrapped.length, buyerWrapped.length, metaRows.length) * lineH,
  );

  // Draw 3 crisp tinted/bordered boxes
  for (let i = 0; i < 3; i++) {
    const bx = margin + i * (colW + colGap);
    if (boxedLayout) {
      pdf.setDrawColor(203, 213, 225);
      pdf.setFillColor(255, 255, 255);
      pdf.rect(bx, y, colW, blockH, 'FD');
    } else {
      pdf.setFillColor(i === 2 ? accentLight[0] : 248, i === 2 ? accentLight[1] : 250, i === 2 ? accentLight[2] : 252);
      pdf.roundedRect(bx, y, colW, blockH, 1.8, 1.8, 'F');
    }
  }

  // Labels
  pdf.setFont(pdfFont, 'bold');
  pdf.setFontSize(6.6 * s);
  pdf.setTextColor(...accent);
  pdf.text('FROM (SUPPLIER)', margin + 3, y + 4.3);
  pdf.text('BILL TO (RECIPIENT)', margin + colW + colGap + 3, y + 4.3);
  pdf.text('INVOICE DETAILS', margin + (colW + colGap) * 2 + 3, y + 4.3);

  // Seller content
  let sy = y + 8;
  pdf.setFontSize(cardTextSize);
  for (const row of sellerWrapped) {
    pdf.setFont(pdfFont, row.bold ? 'bold' : 'normal');
    pdf.setTextColor(row.bold ? 15 : 71, row.bold ? 23 : 85, row.bold ? 42 : 105);
    pdf.text(row.txt, margin + 3, sy);
    sy += lineH;
  }

  // Buyer content
  let by = y + 8;
  for (const row of buyerWrapped) {
    pdf.setFont(pdfFont, row.bold ? 'bold' : 'normal');
    pdf.setTextColor(row.bold ? 15 : 71, row.bold ? 23 : 85, row.bold ? 42 : 105);
    pdf.text(row.txt, margin + colW + colGap + 3, by);
    by += lineH;
  }

  // Meta content
  let my = y + 8;
  const metaX = margin + (colW + colGap) * 2 + 3;
  const metaValX = margin + (colW + colGap) * 2 + colW - 3;
  pdf.setFontSize(7.1 * s);
  for (const [k, v] of metaRows) {
    pdf.setFont(pdfFont, 'normal');
    pdf.setTextColor(100, 116, 139);
    pdf.text(k, metaX, my);
    pdf.setFont(pdfFont, 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(v, metaValX, my, { align: 'right' });
    my += lineH;
  }

  y += blockH + (isA5 ? 3.5 : 5);

  // Optional IRN / E-Way Bill Compliance Strip
  const hasIrn = Boolean(data.eInvoice?.irn);
  const hasEwb = Boolean(data.eWayBill?.ewbNo && data.eWayBill.status !== 'cancelled');
  if (hasIrn || hasEwb) {
    pdf.setFillColor(...accentLight);
    pdf.roundedRect(margin, y, contentW, hasIrn && hasEwb ? 11 : 7, 1.5, 1.5, 'F');
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize(6.6 * s);
    pdf.setTextColor(...accent);
    let cy = y + 4.5;
    if (hasEwb && data.eWayBill) {
      pdf.text(
        `NIC E-Way Bill: ${data.eWayBill.ewbNo}  |  Vehicle: ${data.eWayBill.vehicleNo || '-'}  |  Dist: ${data.eWayBill.distanceKm || '-'} km  |  Valid: ${data.eWayBill.validUpto || '-'}`,
        margin + 3,
        cy,
      );
      cy += 4.3;
    }
    if (hasIrn && data.eInvoice) {
      pdf.text(
        `IRN: ${data.eInvoice.irn}  |  Ack: ${data.eInvoice.ackNo || '-'}`,
        margin + 3,
        cy,
      );
    }
    y += (hasIrn && hasEwb ? 11 : 7) + 4;
  }

  // ---------- LINE ITEMS TABLE ----------
  const showIgst = calc.taxMode === 'igst';
  const isUt = calc.taxMode === 'cgst_utgst';
  const taxHeads = showIgst
    ? ['IGST']
    : calc.taxMode === 'none'
      ? []
      : ['CGST', isUt ? 'UTGST' : 'SGST'];

  const headRow = [
    '#',
    'Item & Description',
    'HSN/SAC',
    'Qty',
    'Rate',
    'Taxable',
    ...taxHeads,
    'Amount',
  ];

  const bodyRows = calc.items.map((item, idx) => {
    const desc = [item.name, item.description ? item.description : ''].filter(Boolean).join('\n');
    const discNote =
      item.itemDiscountAmount > 0 ? `\nDisc: -${fmtMoney(item.itemDiscountAmount, data.currency)}` : '';
    const taxCols = showIgst
      ? [`${fmtMoney(item.igstAmount, data.currency).replace('Rs. ', '')}\n(${item.gstRate}%)`]
      : calc.taxMode === 'none'
        ? []
        : [
            `${fmtMoney(item.cgstAmount, data.currency).replace('Rs. ', '')}\n(${item.gstRate / 2}%)`,
            `${fmtMoney(isUt ? item.utgstAmount : item.sgstAmount, data.currency).replace('Rs. ', '')}\n(${item.gstRate / 2}%)`,
          ];
    return [
      String(idx + 1),
      desc + discNote,
      item.hsnSac || '-',
      `${item.quantity} ${item.unit || ''}`.trim(),
      fmtMoney(item.unitPrice, data.currency).replace('Rs. ', ''),
      fmtMoney(item.taxableValue, data.currency).replace('Rs. ', ''),
      ...taxCols,
      fmtMoney(item.lineTotal, data.currency).replace('Rs. ', ''),
    ];
  });

  const itemColStyles: Record<number, { halign?: 'left' | 'right' | 'center'; cellWidth?: number }> = {
    0: { halign: 'center', cellWidth: isA5 ? 6 : 8 },
    1: { halign: 'left' },
    2: { halign: 'center', cellWidth: isA5 ? 13 : 17 },
    3: { halign: 'right', cellWidth: isA5 ? 12 : 16 },
    4: { halign: 'right', cellWidth: isA5 ? 15 : 20 },
    5: { halign: 'right', cellWidth: isA5 ? 16 : 21 },
  };
  const nextCol = 6;
  for (let i = 0; i < taxHeads.length; i++) {
    itemColStyles[nextCol + i] = { halign: 'right', cellWidth: isA5 ? 14 : 18 };
  }
  itemColStyles[nextCol + taxHeads.length] = { halign: 'right', cellWidth: isA5 ? 18 : 23 };

  autoTable(pdf, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [headRow],
    body: bodyRows,
    theme: boxedLayout ? 'grid' : 'striped',
    styles: {
      font: pdfFont,
      fontSize: 7.4 * s,
      cellPadding: isA5 ? 1.8 : 2.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'top',
    },
    headStyles: {
      fillColor: accent,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7 * s,
      halign: 'left',
    },
    alternateRowStyles: boxedLayout ? undefined : { fillColor: [248, 250, 252] },
    columnStyles: itemColStyles,
  });

  y = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 30;
  y += isA5 ? 3.5 : 5;

  // ---------- TOTALS + AMOUNT IN WORDS ----------
  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - (isA5 ? 12 : 16)) {
      pdf.addPage();
      y = margin;
    }
  };
  ensureSpace(isA5 ? 46 : 56);

  const summaryW = isA5 ? 60 : 76;
  const wordsW = contentW - summaryW - 6;

  // Left: Amount in words & HSN Breakdown mini-table
  pdf.setFillColor(248, 250, 252);
  pdf.roundedRect(margin, y, wordsW, isA5 ? 14 : 16, 1.5, 1.5, 'F');
  pdf.setFont(pdfFont, 'bold');
  pdf.setFontSize(6.5 * s);
  pdf.setTextColor(...accent);
  pdf.text('TOTAL IN WORDS', margin + 3, y + 4.3);
  pdf.setFont(pdfFont, 'bold');
  pdf.setFontSize(7.6 * s);
  pdf.setTextColor(15, 23, 42);
  const wordsStr = pdf.splitTextToSize(
    data.currency === 'INR'
      ? amountInWordsINR(calc.grandTotal)
      : `${data.currency} ${fmtMoney(calc.grandTotal, data.currency)}`,
    wordsW - 6,
  );
  pdf.text(wordsStr, margin + 3, y + 8.8);

  // Right: Totals summary table
  const summaryRows: Array<[string, string, boolean?]> = [
    ['Taxable Value', fmtMoney(calc.taxableSubtotal, data.currency)],
  ];
  if (calc.billDiscountTotal > 0) {
    summaryRows.push(['Bill Discount', `-${fmtMoney(calc.billDiscountTotal, data.currency)}`]);
  }
  if (calc.shippingCharges > 0) {
    summaryRows.push(['Shipping / Freight', fmtMoney(calc.shippingCharges, data.currency)]);
  }
  if (calc.taxMode === 'igst') {
    summaryRows.push(['IGST', fmtMoney(calc.igstTotal, data.currency)]);
  } else if (calc.taxMode !== 'none') {
    summaryRows.push(['CGST', fmtMoney(calc.cgstTotal, data.currency)]);
    summaryRows.push([isUt ? 'UTGST' : 'SGST', fmtMoney(isUt ? calc.utgstTotal : calc.sgstTotal, data.currency)]);
  }
  if (calc.cessTotal > 0) summaryRows.push(['Cess', fmtMoney(calc.cessTotal, data.currency)]);
  if (calc.adjustment !== 0) summaryRows.push(['Adjustment / Round Off', fmtMoney(calc.adjustment, data.currency)]);
  if (calc.tdsAmount > 0) summaryRows.push([`TDS (${data.tdsRate}%)`, `-${fmtMoney(calc.tdsAmount, data.currency)}`]);
  if (calc.tcsAmount > 0) summaryRows.push([`TCS (${data.tcsRate}%)`, fmtMoney(calc.tcsAmount, data.currency)]);
  summaryRows.push(['GRAND TOTAL', fmtMoney(calc.grandTotal, data.currency), true]);
  if (amountPaid > 0) {
    summaryRows.push(['Amount Paid', `-${fmtMoney(amountPaid, data.currency)}`]);
    summaryRows.push(['Balance Due', fmtMoney(payableAmount, data.currency), true]);
  }

  const sx = pageW - margin - summaryW;
  let ty = y;
  for (const [label, value, strong] of summaryRows) {
    if (strong) {
      pdf.setFillColor(...accent);
      pdf.roundedRect(sx, ty - 0.5, summaryW, isA5 ? 6 : 7, 1, 1, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFont(pdfFont, 'bold');
      pdf.setFontSize(8.2 * s);
      pdf.text(label, sx + 3, ty + (isA5 ? 3.5 : 4.2));
      pdf.text(value, sx + summaryW - 3, ty + (isA5 ? 3.5 : 4.2), { align: 'right' });
      ty += isA5 ? 7 : 8.2;
    } else {
      pdf.setTextColor(71, 85, 105);
      pdf.setFont(pdfFont, 'normal');
      pdf.setFontSize(7.4 * s);
      pdf.text(label, sx + 3, ty + 3);
      pdf.setTextColor(15, 23, 42);
      pdf.setFont(pdfFont, 'bold');
      pdf.text(value, sx + summaryW - 3, ty + 3, { align: 'right' });
      ty += isA5 ? 4.4 : 5.1;
    }
  }

  // HSN Summary underneath Words (only if there is HSN data)
  let hsnBottom = y + (isA5 ? 16 : 19);
  if (calc.hsnSummary.length > 0 && calc.taxMode !== 'none') {
    autoTable(pdf, {
      startY: hsnBottom,
      margin: { left: margin, right: pageW - margin - wordsW },
      theme: 'grid',
      styles: { font: pdfFont, fontSize: 6.3 * s, cellPadding: 1.4, lineColor: [226, 232, 240], lineWidth: 0.15 },
      headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
      head: [
        showIgst
          ? ['HSN/SAC', 'Taxable', 'IGST Rate', 'IGST']
          : ['HSN/SAC', 'Taxable', 'CGST', isUt ? 'UTGST' : 'SGST'],
      ],
      body: calc.hsnSummary.map((h) =>
        showIgst
          ? [
              h.hsnSac || '-',
              fmtMoney(h.taxableValue, data.currency).replace('Rs. ', ''),
              `${h.gstRate}%`,
              fmtMoney(h.igstAmount, data.currency).replace('Rs. ', ''),
            ]
          : [
              h.hsnSac || '-',
              fmtMoney(h.taxableValue, data.currency).replace('Rs. ', ''),
              fmtMoney(h.cgstAmount, data.currency).replace('Rs. ', ''),
              fmtMoney(isUt ? h.utgstAmount : h.sgstAmount, data.currency).replace('Rs. ', ''),
            ],
      ),
    });
    hsnBottom = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? hsnBottom + 14;
  }

  y = Math.max(ty, hsnBottom) + (isA5 ? 4 : 6);

  // ---------- BANK, UPI QR, NOTES & SIGNATURE ----------
  ensureSpace(isA5 ? 36 : 42);
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.3);
  pdf.line(margin, y, pageW - margin, y);
  y += 4;

  const sigW = isA5 ? 40 : 50;
  const qrSize = isA5 ? 18 : 23;
  const bankW = contentW - sigW - (qrDataUrl ? qrSize + 8 : 4);

  // UPI QR Box
  let bankX = margin;
  if (qrDataUrl) {
    pdf.addImage(qrDataUrl, 'PNG', margin, y, qrSize, qrSize);
    pdf.setFont(pdfFont, 'bold');
    pdf.setFontSize(5.8 * s);
    pdf.setTextColor(...accent);
    pdf.text('SCAN & PAY UPI', margin + qrSize / 2, y + qrSize + 2.8, { align: 'center' });
    bankX = margin + qrSize + 4;
  }

  // Bank Details
  pdf.setFont(pdfFont, 'bold');
  pdf.setFontSize(7 * s);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Bank & Payment Details', bankX, y + 3);
  pdf.setFont(pdfFont, 'normal');
  pdf.setFontSize(6.9 * s);
  pdf.setTextColor(71, 85, 105);
  const bankLines = [
    org.bankDetails?.bankName ? `Bank: ${org.bankDetails.bankName}` : '',
    org.bankDetails?.accountNo ? `A/C: ${org.bankDetails.accountNo}` : '',
    org.bankDetails?.ifsc ? `IFSC: ${org.bankDetails.ifsc}` : '',
    org.bankDetails?.branch ? `Branch: ${org.bankDetails.branch}` : '',
    org.upiVpa ? `UPI ID: ${org.upiVpa}` : '',
  ].filter(Boolean);
  let bly = y + 7;
  for (const bl of bankLines) {
    pdf.text(pdf.splitTextToSize(bl, bankW), bankX, bly);
    bly += 3.5 * s;
  }
  if (data.notes || data.terms) {
    bly += 1.5;
    if (data.notes) {
      pdf.setFont(pdfFont, 'bold');
      pdf.text('Notes:', bankX, bly);
      bly += 3.2 * s;
      pdf.setFont(pdfFont, 'normal');
      const nw = pdf.splitTextToSize(data.notes, bankW);
      pdf.text(nw.slice(0, 3), bankX, bly);
      bly += Math.min(nw.length, 3) * 3.1 * s;
    }
    if (data.terms) {
      pdf.setFont(pdfFont, 'bold');
      pdf.text('Terms:', bankX, bly);
      bly += 3.2 * s;
      pdf.setFont(pdfFont, 'normal');
      const tw = pdf.splitTextToSize(data.terms, bankW);
      pdf.text(tw.slice(0, 3), bankX, bly);
    }
  }

  // Authorised Signatory Box
  const sigX = pageW - margin - sigW;
  pdf.setFont(pdfFont, 'bold');
  pdf.setFontSize(6.8 * s);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`For ${org.legalName || org.name}`, sigX + sigW, y + 3, { align: 'right' });
  pdf.setDrawColor(148, 163, 184);
  pdf.line(sigX + 6, y + (isA5 ? 19 : 23), sigX + sigW, y + (isA5 ? 19 : 23));
  pdf.setFont(pdfFont, 'normal');
  pdf.setFontSize(6.5 * s);
  pdf.setTextColor(71, 85, 105);
  pdf.text(org.signatureName || 'Authorised Signatory', sigX + sigW, y + (isA5 ? 22.5 : 26.8), {
    align: 'right',
  });
  pdf.setFontSize(5.8 * s);
  pdf.setTextColor(148, 163, 184);
  pdf.text('Computer generated GST invoice', sigX + sigW, y + (isA5 ? 25.5 : 30.2), { align: 'right' });

  // ---------- FOOTER & PAGE NUMBERS ----------
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(6.2);
    pdf.setTextColor(148, 163, 184);
    pdf.text(
      `${org.name}  |  Invoice ${data.invoiceNumber || 'DRAFT'}${copyText ? `  |  ${copyText}` : ''}`,
      margin,
      pageH - 5.5,
    );
    if (showBranding) {
      pdf.setFont(pdfFont, 'bold');
      pdf.setFontSize(isA5 ? 5.6 : 6.2);
      pdf.setTextColor(100, 116, 139);
      pdf.text(isA5 ? 'Powered by VyaparFlow' : 'Powered by VyaparFlow GST', pageW / 2, pageH - 5.5, {
        align: 'center',
      });
      pdf.setFont(pdfFont, 'normal');
      pdf.setFontSize(6.2);
      pdf.setTextColor(148, 163, 184);
    }
    pdf.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 5.5, { align: 'right' });
  }

  return pdf;
}

export async function downloadInvoicePdf(
  org: Organization,
  party: Party | undefined,
  data: PreviewDocumentData,
  options: InvoicePdfOptions = {},
): Promise<string> {
  const pdf = await generateInvoicePdfDoc(org, party, data, options);
  const suffix =
    options.paperSize === 'a5'
      ? '_A5'
      : options.paperSize === 'thermal80'
        ? '_80mm'
        : options.paperSize === 'thermal58'
          ? '_58mm'
          : '';
  const filename = `${safeFileSegment(org.name)}_${safeFileSegment(data.invoiceNumber || 'DRAFT')}${suffix}.pdf`;
  pdf.save(filename);
  return filename;
}
