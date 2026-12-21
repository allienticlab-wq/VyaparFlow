export interface IndianState {
  code: string;
  name: string;
  shortCode: string;
  isUTNoLegislature?: boolean;
}

export const INDIAN_STATES: IndianState[] = [
  { code: '01', name: 'Jammu & Kashmir', shortCode: 'JK' },
  { code: '02', name: 'Himachal Pradesh', shortCode: 'HP' },
  { code: '03', name: 'Punjab', shortCode: 'PB' },
  { code: '04', name: 'Chandigarh', shortCode: 'CH', isUTNoLegislature: true },
  { code: '05', name: 'Uttarakhand', shortCode: 'UK' },
  { code: '06', name: 'Haryana', shortCode: 'HR' },
  { code: '07', name: 'Delhi', shortCode: 'DL' },
  { code: '08', name: 'Rajasthan', shortCode: 'RJ' },
  { code: '09', name: 'Uttar Pradesh', shortCode: 'UP' },
  { code: '10', name: 'Bihar', shortCode: 'BR' },
  { code: '11', name: 'Sikkim', shortCode: 'SK' },
  { code: '12', name: 'Arunachal Pradesh', shortCode: 'AR' },
  { code: '13', name: 'Nagaland', shortCode: 'NL' },
  { code: '14', name: 'Manipur', shortCode: 'MN' },
  { code: '15', name: 'Mizoram', shortCode: 'MZ' },
  { code: '16', name: 'Tripura', shortCode: 'TR' },
  { code: '17', name: 'Meghalaya', shortCode: 'ML' },
  { code: '18', name: 'Assam', shortCode: 'AS' },
  { code: '19', name: 'West Bengal', shortCode: 'WB' },
  { code: '20', name: 'Jharkhand', shortCode: 'JH' },
  { code: '21', name: 'Odisha', shortCode: 'OD' },
  { code: '22', name: 'Chhattisgarh', shortCode: 'CG' },
  { code: '23', name: 'Madhya Pradesh', shortCode: 'MP' },
  { code: '24', name: 'Gujarat', shortCode: 'GJ' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu', shortCode: 'DN', isUTNoLegislature: true },
  { code: '27', name: 'Maharashtra', shortCode: 'MH' },
  { code: '29', name: 'Karnataka', shortCode: 'KA' },
  { code: '30', name: 'Goa', shortCode: 'GA' },
  { code: '31', name: 'Lakshadweep', shortCode: 'LD', isUTNoLegislature: true },
  { code: '32', name: 'Kerala', shortCode: 'KL' },
  { code: '33', name: 'Tamil Nadu', shortCode: 'TN' },
  { code: '34', name: 'Puducherry', shortCode: 'PY' },
  { code: '35', name: 'Andaman & Nicobar Islands', shortCode: 'AN', isUTNoLegislature: true },
  { code: '36', name: 'Telangana', shortCode: 'TS' },
  { code: '37', name: 'Andhra Pradesh', shortCode: 'AP' },
  { code: '38', name: 'Ladakh', shortCode: 'LA', isUTNoLegislature: true },
  { code: '96', name: 'Foreign Country', shortCode: 'EX' },
  { code: '97', name: 'Other Territory', shortCode: 'OT', isUTNoLegislature: true },
];

export const GST_SLABS = [0, 0.25, 3, 5, 12, 18, 28] as const;

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

export function getStateByCode(code?: string | null): IndianState | undefined {
  if (!code) return undefined;
  return INDIAN_STATES.find((s) => s.code === code.trim().padStart(2, '0'));
}

export function computeGSTINChecksum(first14: string): string {
  const input = first14.toUpperCase();
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = GSTIN_CHARSET.indexOf(input[i]);
    if (codePoint === -1) return '';
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }
  const checkCodePoint = (36 - (sum % 36)) % 36;
  return GSTIN_CHARSET[checkCodePoint];
}

export interface GSTINValidationResult {
  valid: boolean;
  normalized: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  error?: string;
}

export function validateGSTIN(rawGstin: string): GSTINValidationResult {
  const normalized = (rawGstin || '').trim().toUpperCase();
  if (!normalized) {
    return { valid: false, normalized, error: 'GSTIN is required' };
  }
  if (normalized.length !== 15) {
    return { valid: false, normalized, error: 'GSTIN must be exactly 15 characters' };
  }
  if (!GSTIN_REGEX.test(normalized)) {
    return { valid: false, normalized, error: 'Invalid GSTIN format (e.g. 29AABCK1234F1Z5)' };
  }
  const stateCode = normalized.slice(0, 2);
  const state = getStateByCode(stateCode);
  if (!state) {
    return { valid: false, normalized, error: `Unknown GST state code: ${stateCode}` };
  }
  const expectedChecksum = computeGSTINChecksum(normalized.slice(0, 14));
  if (normalized[14] !== expectedChecksum) {
    return {
      valid: false,
      normalized,
      stateCode,
      stateName: state.name,
      pan: normalized.slice(2, 12),
      error: `Checksum mismatch (expected ${expectedChecksum}, got ${normalized[14]})`,
    };
  }
  return {
    valid: true,
    normalized,
    stateCode,
    stateName: state.name,
    pan: normalized.slice(2, 12),
  };
}

export function validatePAN(rawPan: string): boolean {
  return PAN_REGEX.test((rawPan || '').trim().toUpperCase());
}

export type SupplyType =
  | 'regular'
  | 'sez_with_lut'
  | 'sez_without_lut'
  | 'export_with_lut'
  | 'export_without_lut'
  | 'deemed_export'
  | 'composition'
  | 'nil_rated'
  | 'exempt'
  | 'non_gst';

export type TaxMode = 'cgst_sgst' | 'cgst_utgst' | 'igst' | 'none';

export interface TaxModeResolution {
  taxMode: TaxMode;
  isInterState: boolean;
  isZeroTaxSupply: boolean;
  documentTitle: 'Tax Invoice' | 'Bill of Supply' | 'Export Invoice';
}

export function resolveTaxMode(params: {
  supplierStateCode: string;
  placeOfSupplyCode: string;
  supplyType?: SupplyType;
  isComposition?: boolean;
}): TaxModeResolution {
  const supplyType = params.supplyType ?? 'regular';
  if (params.isComposition || supplyType === 'composition') {
    return {
      taxMode: 'none',
      isInterState: false,
      isZeroTaxSupply: true,
      documentTitle: 'Bill of Supply',
    };
  }
  if (supplyType === 'nil_rated' || supplyType === 'exempt' || supplyType === 'non_gst') {
    return {
      taxMode: 'none',
      isInterState: false,
      isZeroTaxSupply: true,
      documentTitle: 'Bill of Supply',
    };
  }
  if (supplyType === 'sez_with_lut' || supplyType === 'export_with_lut') {
    return {
      taxMode: 'none',
      isInterState: true,
      isZeroTaxSupply: true,
      documentTitle: supplyType.startsWith('export') ? 'Export Invoice' : 'Tax Invoice',
    };
  }
  if (supplyType === 'sez_without_lut' || supplyType === 'export_without_lut' || supplyType === 'deemed_export') {
    return {
      taxMode: 'igst',
      isInterState: true,
      isZeroTaxSupply: false,
      documentTitle: supplyType.startsWith('export') ? 'Export Invoice' : 'Tax Invoice',
    };
  }

  const sup = params.supplierStateCode.trim().padStart(2, '0');
  const pos = params.placeOfSupplyCode.trim().padStart(2, '0');
  if (sup !== pos) {
    return {
      taxMode: 'igst',
      isInterState: true,
      isZeroTaxSupply: false,
      documentTitle: 'Tax Invoice',
    };
  }

  const state = getStateByCode(pos);
  if (state?.isUTNoLegislature) {
    return {
      taxMode: 'cgst_utgst',
      isInterState: false,
      isZeroTaxSupply: false,
      documentTitle: 'Tax Invoice',
    };
  }

  return {
    taxMode: 'cgst_sgst',
    isInterState: false,
    isZeroTaxSupply: false,
    documentTitle: 'Tax Invoice',
  };
}

export type TaxTreatment = 'taxable' | 'nil_rated' | 'exempt' | 'non_gst';

export interface InvoiceLineInput {
  itemId?: number | null;
  name: string;
  description?: string;
  hsnSac: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
  gstRate: number;
  cessRate?: number;
  taxTreatment?: TaxTreatment;
}

export interface InvoiceCalculationInput {
  supplierStateCode: string;
  placeOfSupplyCode: string;
  supplyType?: SupplyType;
  isComposition?: boolean;
  pricingMode?: 'exclusive' | 'inclusive';
  isRcm?: boolean;
  billDiscountType?: 'percent' | 'amount';
  billDiscountValue?: number;
  shippingCharges?: number;
  shippingGstRate?: number;
  adjustment?: number;
  tdsRate?: number;
  tcsRate?: number;
  items: InvoiceLineInput[];
}

export interface CalculatedLineItem extends InvoiceLineInput {
  grossAmount: number;
  itemDiscountAmount: number;
  billDiscountShare: number;
  taxableValue: number;
  effectiveGstRate: number;
  effectiveCessRate: number;
  cgstAmount: number;
  sgstAmount: number;
  utgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  totalTax: number;
  lineTotal: number;
}

export interface HsnSummaryRow {
  hsnSac: string;
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  utgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  totalTax: number;
}

export interface InvoiceCalculationResult {
  taxMode: TaxMode;
  isInterState: boolean;
  isZeroTaxSupply: boolean;
  documentTitle: 'Tax Invoice' | 'Bill of Supply' | 'Export Invoice';
  isRcm: boolean;
  pricingMode: 'exclusive' | 'inclusive';
  items: CalculatedLineItem[];
  grossSubtotal: number;
  itemDiscountTotal: number;
  billDiscountTotal: number;
  taxableSubtotal: number;
  shippingCharges: number;
  shippingTax: number;
  cgstTotal: number;
  sgstTotal: number;
  utgstTotal: number;
  igstTotal: number;
  cessTotal: number;
  totalTax: number;
  taxPayableUnderRcm: number;
  tdsAmount: number;
  tcsAmount: number;
  adjustment: number;
  grandTotal: number;
  amountInWords: string;
  hsnSummary: HsnSummaryRow[];
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateInvoiceTotals(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const resolution = resolveTaxMode({
    supplierStateCode: input.supplierStateCode,
    placeOfSupplyCode: input.placeOfSupplyCode,
    supplyType: input.supplyType,
    isComposition: input.isComposition,
  });

  const pricingMode = input.pricingMode ?? 'exclusive';
  const isRcm = Boolean(input.isRcm);

  // Step 1: Compute base amounts & item-level discounts
  const preliminary = input.items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    const gross = round2(qty * unitPrice);
    const dVal = Math.max(0, Number(item.discountValue) || 0);
    const itemDiscount =
      item.discountType === 'amount'
        ? Math.min(gross, round2(dVal))
        : round2((gross * Math.min(100, dVal)) / 100);
    const afterItemDiscount = round2(gross - itemDiscount);

    const lineZero =
      resolution.isZeroTaxSupply ||
      item.taxTreatment === 'nil_rated' ||
      item.taxTreatment === 'exempt' ||
      item.taxTreatment === 'non_gst';

    const effectiveGstRate = lineZero ? 0 : Math.max(0, Number(item.gstRate) || 0);
    const effectiveCessRate = lineZero ? 0 : Math.max(0, Number(item.cessRate) || 0);

    const baseTaxable =
      pricingMode === 'inclusive' && (effectiveGstRate + effectiveCessRate) > 0
        ? round2(afterItemDiscount / (1 + (effectiveGstRate + effectiveCessRate) / 100))
        : afterItemDiscount;

    return {
      item,
      gross,
      itemDiscount,
      baseTaxable,
      effectiveGstRate,
      effectiveCessRate,
    };
  });

  const totalBaseTaxable = round2(preliminary.reduce((s, r) => s + r.baseTaxable, 0));
  const rawBillDisc = Math.max(0, Number(input.billDiscountValue) || 0);
  const billDiscountTotal =
    totalBaseTaxable <= 0
      ? 0
      : input.billDiscountType === 'amount'
        ? Math.min(totalBaseTaxable, round2(rawBillDisc))
        : round2((totalBaseTaxable * Math.min(100, rawBillDisc)) / 100);

  // Step 2: Distribute bill-level discount proportionally & calculate taxes
  let allocatedBillDiscount = 0;
  const calculatedItems: CalculatedLineItem[] = preliminary.map((row, idx) => {
    const isLast = idx === preliminary.length - 1;
    const share =
      totalBaseTaxable <= 0
        ? 0
        : isLast
          ? round2(billDiscountTotal - allocatedBillDiscount)
          : round2((row.baseTaxable / totalBaseTaxable) * billDiscountTotal);
    allocatedBillDiscount = round2(allocatedBillDiscount + share);

    const taxableValue = Math.max(0, round2(row.baseTaxable - share));
    const gstAmount = round2((taxableValue * row.effectiveGstRate) / 100);
    const cessAmount = round2((taxableValue * row.effectiveCessRate) / 100);

    let cgstAmount = 0;
    let sgstAmount = 0;
    let utgstAmount = 0;
    let igstAmount = 0;

    if (resolution.taxMode === 'igst') {
      igstAmount = gstAmount;
    } else if (resolution.taxMode === 'cgst_sgst') {
      cgstAmount = round2(gstAmount / 2);
      sgstAmount = round2(gstAmount - cgstAmount);
    } else if (resolution.taxMode === 'cgst_utgst') {
      cgstAmount = round2(gstAmount / 2);
      utgstAmount = round2(gstAmount - cgstAmount);
    }

    const totalTax = round2(cgstAmount + sgstAmount + utgstAmount + igstAmount + cessAmount);
    const lineTotal = round2(taxableValue + (isRcm ? 0 : totalTax));

    return {
      ...row.item,
      grossAmount: row.gross,
      itemDiscountAmount: row.itemDiscount,
      billDiscountShare: share,
      taxableValue,
      effectiveGstRate: row.effectiveGstRate,
      effectiveCessRate: row.effectiveCessRate,
      cgstAmount,
      sgstAmount,
      utgstAmount,
      igstAmount,
      cessAmount,
      totalTax,
      lineTotal,
    };
  });

  const grossSubtotal = round2(calculatedItems.reduce((s, r) => s + r.grossAmount, 0));
  const itemDiscountTotal = round2(calculatedItems.reduce((s, r) => s + r.itemDiscountAmount, 0));
  const taxableSubtotal = round2(calculatedItems.reduce((s, r) => s + r.taxableValue, 0));

  const shippingCharges = Math.max(0, round2(Number(input.shippingCharges) || 0));
  const maxRate = calculatedItems.reduce((m, i) => Math.max(m, i.effectiveGstRate), 0);
  const shipRate = resolution.isZeroTaxSupply
    ? 0
    : input.shippingGstRate !== undefined
      ? Math.max(0, Number(input.shippingGstRate) || 0)
      : maxRate;
  const shippingTax = round2((shippingCharges * shipRate) / 100);

  let shipCgst = 0;
  let shipSgst = 0;
  let shipUtgst = 0;
  let shipIgst = 0;
  if (shippingTax > 0) {
    if (resolution.taxMode === 'igst') shipIgst = shippingTax;
    else if (resolution.taxMode === 'cgst_sgst') {
      shipCgst = round2(shippingTax / 2);
      shipSgst = round2(shippingTax - shipCgst);
    } else if (resolution.taxMode === 'cgst_utgst') {
      shipCgst = round2(shippingTax / 2);
      shipUtgst = round2(shippingTax - shipCgst);
    }
  }

  const cgstTotal = round2(calculatedItems.reduce((s, r) => s + r.cgstAmount, 0) + shipCgst);
  const sgstTotal = round2(calculatedItems.reduce((s, r) => s + r.sgstAmount, 0) + shipSgst);
  const utgstTotal = round2(calculatedItems.reduce((s, r) => s + r.utgstAmount, 0) + shipUtgst);
  const igstTotal = round2(calculatedItems.reduce((s, r) => s + r.igstAmount, 0) + shipIgst);
  const cessTotal = round2(calculatedItems.reduce((s, r) => s + r.cessAmount, 0));
  const totalTax = round2(cgstTotal + sgstTotal + utgstTotal + igstTotal + cessTotal);

  const taxPayableUnderRcm = isRcm ? totalTax : 0;
  const taxAddedToTotal = isRcm ? 0 : totalTax;

  const baseBeforeTdsTcs = round2(taxableSubtotal + shippingCharges + taxAddedToTotal);
  const tdsRate = Math.max(0, Number(input.tdsRate) || 0);
  const tcsRate = Math.max(0, Number(input.tcsRate) || 0);
  const tdsAmount = round2(((taxableSubtotal + shippingCharges) * tdsRate) / 100);
  const tcsAmount = round2((baseBeforeTdsTcs * tcsRate) / 100);

  const adjustment = round2(Number(input.adjustment) || 0);
  const grandTotal = Math.max(0, round2(baseBeforeTdsTcs - tdsAmount + tcsAmount + adjustment));

  // HSN summary
  const hsnMap = new Map<string, HsnSummaryRow>();
  for (const item of calculatedItems) {
    const key = `${item.hsnSac || '9999'}|${item.effectiveGstRate}`;
    const existing = hsnMap.get(key) ?? {
      hsnSac: item.hsnSac || '9999',
      taxableValue: 0,
      gstRate: item.effectiveGstRate,
      cgstAmount: 0,
      sgstAmount: 0,
      utgstAmount: 0,
      igstAmount: 0,
      cessAmount: 0,
      totalTax: 0,
    };
    existing.taxableValue = round2(existing.taxableValue + item.taxableValue);
    existing.cgstAmount = round2(existing.cgstAmount + item.cgstAmount);
    existing.sgstAmount = round2(existing.sgstAmount + item.sgstAmount);
    existing.utgstAmount = round2(existing.utgstAmount + item.utgstAmount);
    existing.igstAmount = round2(existing.igstAmount + item.igstAmount);
    existing.cessAmount = round2(existing.cessAmount + item.cessAmount);
    existing.totalTax = round2(existing.totalTax + item.totalTax);
    hsnMap.set(key, existing);
  }

  return {
    taxMode: resolution.taxMode,
    isInterState: resolution.isInterState,
    isZeroTaxSupply: resolution.isZeroTaxSupply,
    documentTitle: resolution.documentTitle,
    isRcm,
    pricingMode,
    items: calculatedItems,
    grossSubtotal,
    itemDiscountTotal,
    billDiscountTotal,
    taxableSubtotal,
    shippingCharges,
    shippingTax,
    cgstTotal,
    sgstTotal,
    utgstTotal,
    igstTotal,
    cessTotal,
    totalTax,
    taxPayableUnderRcm,
    tdsAmount,
    tcsAmount,
    adjustment,
    grandTotal,
    amountInWords: amountInWordsINR(grandTotal),
    hsnSummary: Array.from(hsnMap.values()),
  };
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const hundred = Math.floor((num % 1000) / 100);
  const remainder = num % 100;

  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (remainder > 0) {
    if (parts.length > 0) parts.push(`and ${twoDigitWords(remainder)}`);
    else parts.push(twoDigitWords(remainder));
  }
  return parts.join(' ').trim();
}

export function amountInWordsINR(amount: number): string {
  const safe = Math.max(0, round2(amount));
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const rupeeText = `Rupees ${integerToIndianWords(rupees)}`;
  if (paise === 0) return `${rupeeText} Only`;
  return `${rupeeText} and ${twoDigitWords(paise)} Paise Only`;
}

export function getIndianFinancialYear(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

export function formatInvoiceSeriesNumber(prefix: string, fy: string, seq: number): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9/-]/g, '').toUpperCase() || 'INV';
  const shortFy = fy.replace(/^20/, '').replace('-', '');
  const seqStr = String(seq).padStart(4, '0');
  const candidate = `${cleanPrefix}/${shortFy}/${seqStr}`;
  return candidate.length <= 16 ? candidate : candidate.slice(0, 16);
}

export function formatINR(amount: number, currency = 'INR'): string {
  if (currency === 'INR') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(amount) || 0);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
}

export function buildUpiUri(params: {
  vpa: string;
  payeeName: string;
  amount: number;
  invoiceNumber: string;
  includeAmount?: boolean;
  note?: string;
}): string {
  const search = new URLSearchParams({
    pa: (params.vpa || '').trim(),
    pn: (params.payeeName || '').trim(),
    cu: 'INR',
    tn: (params.note || `Payment for ${params.invoiceNumber}`).trim(),
  });
  if (params.includeAmount !== false && params.amount > 0) {
    search.set('am', round2(params.amount).toFixed(2));
  }
  return `upi://pay?${search.toString()}`;
}
