import { useEffect, useState } from 'react';

export type BrandFontId =
  | 'sans-modern'
  | 'sans-clean'
  | 'serif-editorial'
  | 'serif-classic'
  | 'condensed-bold'
  | 'mono-ledger'
  | 'custom';

export type PdfFontFamily = 'helvetica' | 'times' | 'courier';

export type ThermalHeaderStyle = 'standard' | 'compact' | 'ultra-compact';

export type ThermalPaperWidth = '80mm' | '58mm';

export interface BrandFontPreset {
  id: Exclude<BrandFontId, 'custom'>;
  name: string;
  category: string;
  description: string;
  headingFont: string;
  bodyFont: string;
  pdfFont: PdfFontFamily;
  pdfHeadingScale: number;
  sampleHeading: string;
}

export const BRAND_FONT_PRESETS: BrandFontPreset[] = [
  {
    id: 'sans-modern',
    name: 'Plus Jakarta Sans',
    category: 'Geometric Sans',
    description: 'Crisp contemporary invoice headings with clean readability.',
    headingFont: "'Plus Jakarta Sans', system-ui, sans-serif",
    bodyFont: "'DM Sans', system-ui, sans-serif",
    pdfFont: 'helvetica',
    pdfHeadingScale: 1,
    sampleHeading: 'TAX INVOICE',
  },
  {
    id: 'sans-clean',
    name: 'DM Sans',
    category: 'Corporate Sans',
    description: 'Neutral balanced proportions for B2B & consulting bills.',
    headingFont: "'DM Sans', system-ui, sans-serif",
    bodyFont: "'DM Sans', system-ui, sans-serif",
    pdfFont: 'helvetica',
    pdfHeadingScale: 0.98,
    sampleHeading: 'TAX INVOICE',
  },
  {
    id: 'serif-editorial',
    name: 'Playfair Display',
    category: 'Editorial Serif',
    description: 'High-contrast serif headings for luxury, studio & boutique brands.',
    headingFont: "'Playfair Display', Georgia, serif",
    bodyFont: "'Source Serif 4', Georgia, serif",
    pdfFont: 'times',
    pdfHeadingScale: 1.06,
    sampleHeading: 'Tax Invoice',
  },
  {
    id: 'serif-classic',
    name: 'Source Serif 4',
    category: 'Classic Ledger',
    description: 'Authoritative serif pairing suited for legal & CA firms.',
    headingFont: "'Source Serif 4', Georgia, serif",
    bodyFont: "'Source Serif 4', Georgia, serif",
    pdfFont: 'times',
    pdfHeadingScale: 1.02,
    sampleHeading: 'TAX INVOICE',
  },
  {
    id: 'condensed-bold',
    name: 'Barlow Condensed',
    category: 'Bold Retail',
    description: 'Tight display headers that fit long trade names cleanly.',
    headingFont: "'Barlow Condensed', system-ui, sans-serif",
    bodyFont: "'DM Sans', system-ui, sans-serif",
    pdfFont: 'helvetica',
    pdfHeadingScale: 1.08,
    sampleHeading: 'TAX INVOICE',
  },
  {
    id: 'mono-ledger',
    name: 'JetBrains Mono',
    category: 'Ledger Mono',
    description: 'Fixed-width accounting style ideal for POS & technical bills.',
    headingFont: "'JetBrains Mono', ui-monospace, monospace",
    bodyFont: "'JetBrains Mono', ui-monospace, monospace",
    pdfFont: 'courier',
    pdfHeadingScale: 0.92,
    sampleHeading: 'TAX INVOICE',
  },
];

export const THERMAL_HEADER_STYLES: Array<{
  id: ThermalHeaderStyle;
  name: string;
  description: string;
}> = [
  {
    id: 'standard',
    name: 'Standard Full',
    description: 'Centered store name, optional logo, GSTIN, full address & contact.',
  },
  {
    id: 'compact',
    name: 'Compact 2-Line',
    description: 'Tight name + GSTIN with merged city/phone line to save paper roll.',
  },
  {
    id: 'ultra-compact',
    name: 'Ultra-Compact Strip',
    description: 'Single-band header with inline name & GSTIN for high-volume counters.',
  },
];

export interface InvoiceStyle {
  brandFont: BrandFontId;
  customFontName: string;
  customFontFallback: PdfFontFamily;
  thermalHeader: ThermalHeaderStyle;
  thermalWidth: ThermalPaperWidth;
  thermalShowLogo: boolean;
  thermalShowAddress: boolean;
  thermalShowContact: boolean;
  thermalTagline: string;
}

export const DEFAULT_INVOICE_STYLE: InvoiceStyle = {
  brandFont: 'sans-modern',
  customFontName: '',
  customFontFallback: 'helvetica',
  thermalHeader: 'compact',
  thermalWidth: '80mm',
  thermalShowLogo: false,
  thermalShowAddress: true,
  thermalShowContact: true,
  thermalTagline: '',
};

const SAFE_FONT_NAME_RE = /^[a-zA-Z0-9 ]{2,40}$/;
const SYNC_EVENT = 'vyaparflow:invoice-style-updated';

export function sanitizeCustomFontName(raw: string): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return SAFE_FONT_NAME_RE.test(cleaned) ? cleaned : '';
}

export function getBrandFontPreset(fontId?: BrandFontId): BrandFontPreset {
  return BRAND_FONT_PRESETS.find((p) => p.id === fontId) ?? BRAND_FONT_PRESETS[0]!;
}

export function resolveHeadingFontCss(style: InvoiceStyle): string {
  if (style.brandFont === 'custom') {
    const safe = sanitizeCustomFontName(style.customFontName);
    if (safe) {
      const fb = style.customFontFallback === 'times' ? 'Georgia, serif' : style.customFontFallback === 'courier' ? 'ui-monospace, monospace' : 'system-ui, sans-serif';
      return `'${safe}', ${fb}`;
    }
  }
  return getBrandFontPreset(style.brandFont).headingFont;
}

export function resolveBodyFontCss(style: InvoiceStyle): string {
  if (style.brandFont === 'custom') {
    const safe = sanitizeCustomFontName(style.customFontName);
    if (safe) {
      const fb = style.customFontFallback === 'times' ? 'Georgia, serif' : style.customFontFallback === 'courier' ? 'ui-monospace, monospace' : 'system-ui, sans-serif';
      return `'${safe}', ${fb}`;
    }
  }
  return getBrandFontPreset(style.brandFont).bodyFont;
}

export function resolvePdfFont(style?: Partial<InvoiceStyle>): { font: PdfFontFamily; headingScale: number } {
  if (!style?.brandFont) return { font: 'helvetica', headingScale: 1 };
  if (style.brandFont === 'custom') {
    const fb: PdfFontFamily =
      style.customFontFallback === 'times' || style.customFontFallback === 'courier'
        ? style.customFontFallback
        : 'helvetica';
    return { font: fb, headingScale: fb === 'courier' ? 0.92 : fb === 'times' ? 1.04 : 1 };
  }
  const preset = getBrandFontPreset(style.brandFont);
  return { font: preset.pdfFont, headingScale: preset.pdfHeadingScale };
}

export function getFontShortLabel(style: InvoiceStyle): string {
  if (style.brandFont === 'custom') {
    const safe = sanitizeCustomFontName(style.customFontName);
    if (safe) return safe;
  }
  return getBrandFontPreset(style.brandFont).name.split(' ')[0] ?? 'Sans';
}

export function injectCustomGoogleFont(fontName: string): void {
  if (typeof document === 'undefined') return;
  const safe = sanitizeCustomFontName(fontName);
  if (!safe) return;
  const linkId = `vf-custom-font-${safe.toLowerCase().replace(/\s+/g, '-')}`;
  if (document.getElementById(linkId)) return;
  const familyParam = encodeURIComponent(safe).replace(/%20/g, '+');
  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${familyParam}:wght@400;500;600;700&display=swap`;
  document.head.appendChild(link);
}

function storageKey(orgId: number): string {
  return `vyaparflow_invoice_style_${orgId}`;
}

export function normalizeInvoiceStyle(raw?: Partial<InvoiceStyle> | null): InvoiceStyle {
  if (!raw) return DEFAULT_INVOICE_STYLE;
  const validFonts: BrandFontId[] = [
    'sans-modern',
    'sans-clean',
    'serif-editorial',
    'serif-classic',
    'condensed-bold',
    'mono-ledger',
    'custom',
  ];
  const brandFont: BrandFontId = validFonts.includes(raw.brandFont as BrandFontId)
    ? (raw.brandFont as BrandFontId)
    : DEFAULT_INVOICE_STYLE.brandFont;
  const customFontFallback: PdfFontFamily =
    raw.customFontFallback === 'times' || raw.customFontFallback === 'courier'
      ? raw.customFontFallback
      : 'helvetica';
  const thermalHeader: ThermalHeaderStyle =
    raw.thermalHeader === 'standard' || raw.thermalHeader === 'compact' || raw.thermalHeader === 'ultra-compact'
      ? raw.thermalHeader
      : DEFAULT_INVOICE_STYLE.thermalHeader;
  const thermalWidth: ThermalPaperWidth = raw.thermalWidth === '58mm' ? '58mm' : '80mm';
  return {
    brandFont,
    customFontName: sanitizeCustomFontName(raw.customFontName || ''),
    customFontFallback,
    thermalHeader,
    thermalWidth,
    thermalShowLogo: Boolean(raw.thermalShowLogo),
    thermalShowAddress: raw.thermalShowAddress !== false,
    thermalShowContact: raw.thermalShowContact !== false,
    thermalTagline: typeof raw.thermalTagline === 'string' ? raw.thermalTagline.trim().slice(0, 72) : '',
  };
}

export function loadInvoiceStyle(orgId: number): InvoiceStyle {
  if (typeof window === 'undefined') return DEFAULT_INVOICE_STYLE;
  try {
    const raw = window.localStorage.getItem(storageKey(orgId));
    if (!raw) return DEFAULT_INVOICE_STYLE;
    return normalizeInvoiceStyle(JSON.parse(raw) as Partial<InvoiceStyle>);
  } catch {
    return DEFAULT_INVOICE_STYLE;
  }
}

export function saveInvoiceStyle(orgId: number, style: InvoiceStyle): InvoiceStyle {
  const safe = normalizeInvoiceStyle(style);
  if (safe.brandFont === 'custom' && safe.customFontName) {
    injectCustomGoogleFont(safe.customFontName);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(orgId), JSON.stringify(safe));
      window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { orgId, style: safe } }));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }
  return safe;
}

export function useInvoiceStyle(orgId: number): InvoiceStyle {
  const [style, setStyle] = useState<InvoiceStyle>(() => loadInvoiceStyle(orgId));

  useEffect(() => {
    const loaded = loadInvoiceStyle(orgId);
    if (loaded.brandFont === 'custom' && loaded.customFontName) {
      injectCustomGoogleFont(loaded.customFontName);
    }
    setStyle(loaded);
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ orgId: number; style: InvoiceStyle }>).detail;
      if (detail && detail.orgId === orgId) {
        if (detail.style.brandFont === 'custom' && detail.style.customFontName) {
          injectCustomGoogleFont(detail.style.customFontName);
        }
        setStyle(detail.style);
      }
    };
    window.addEventListener(SYNC_EVENT, onUpdate);
    return () => window.removeEventListener(SYNC_EVENT, onUpdate);
  }, [orgId]);

  return style;
}
