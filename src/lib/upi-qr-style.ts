import { useEffect, useState } from 'react';

export type QrErrorCorrection = 'M' | 'Q' | 'H';

export interface UpiQrStyle {
  presetId: string;
  fgColor: string;
  bgColor: string;
  margin: number;
  errorCorrection: QrErrorCorrection;
  caption: string;
  showAmount: boolean;
  showVpa: boolean;
  showBankDetails: boolean;
}

export interface UpiQrPreset {
  id: string;
  name: string;
  fgColor: string;
  bgColor: string;
  description: string;
}

export const UPI_QR_PRESETS: UpiQrPreset[] = [
  { id: 'obsidian', name: 'Classic Obsidian', fgColor: '#0f172a', bgColor: '#ffffff', description: 'Maximum print & scanner clarity' },
  { id: 'indigo', name: 'Brand Indigo', fgColor: '#3730a3', bgColor: '#f5f3ff', description: 'Matches Indigo Executive template' },
  { id: 'emerald', name: 'Emerald Pay', fgColor: '#065f46', bgColor: '#ecfdf5', description: 'Crisp fintech & trade ledger tone' },
  { id: 'royal', name: 'Royal Navy', fgColor: '#1e3a8a', bgColor: '#eff6ff', description: 'Corporate banking aesthetic' },
  { id: 'saffron', name: 'Saffron Gold', fgColor: '#92400e', bgColor: '#fffbeb', description: 'Warm retail & merchant receipt style' },
  { id: 'crimson', name: 'Crimson Seal', fgColor: '#9f1239', bgColor: '#fff1f2', description: 'Distinctive editorial accent' },
  { id: 'midnight', name: 'Midnight Dark', fgColor: '#f8fafc', bgColor: '#0f172a', description: 'Best for digital-only invoices' },
];

export const DEFAULT_UPI_QR_STYLE: UpiQrStyle = {
  presetId: 'obsidian',
  fgColor: '#0f172a',
  bgColor: '#ffffff',
  margin: 1,
  errorCorrection: 'M',
  caption: 'Scan & Pay via UPI',
  showAmount: true,
  showVpa: true,
  showBankDetails: true,
};

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const SYNC_EVENT = 'vyaparflow:upi-qr-style-updated';

export function isValidHexColor(color: string): boolean {
  return HEX_COLOR_REGEX.test((color || '').trim());
}

export function validateUpiVpa(vpa: string): { valid: boolean; error?: string } {
  const trimmed = (vpa || '').trim();
  if (!trimmed) return { valid: false, error: 'UPI ID is required (e.g. business@okicici).' };
  if (!UPI_VPA_REGEX.test(trimmed)) {
    return { valid: false, error: 'Enter a valid UPI ID format like name@okicici or merchant@upi.' };
  }
  return { valid: true };
}

function hexToRelativeLuminance(hex: string): number {
  const clean = isValidHexColor(hex) ? hex.slice(1) : '000000';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexToRelativeLuminance(fgHex);
  const l2 = hexToRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 10) / 10;
}

export function isInvertedQr(fgHex: string, bgHex: string): boolean {
  return hexToRelativeLuminance(fgHex) > hexToRelativeLuminance(bgHex);
}

function storageKey(orgId: number): string {
  return `vyaparflow_upi_qr_style_${orgId}`;
}

export function loadUpiQrStyle(orgId: number): UpiQrStyle {
  if (typeof window === 'undefined') return DEFAULT_UPI_QR_STYLE;
  try {
    const raw = window.localStorage.getItem(storageKey(orgId));
    if (!raw) return DEFAULT_UPI_QR_STYLE;
    const parsed = JSON.parse(raw) as Partial<UpiQrStyle>;
    return {
      presetId: typeof parsed.presetId === 'string' ? parsed.presetId : DEFAULT_UPI_QR_STYLE.presetId,
      fgColor: isValidHexColor(parsed.fgColor || '') ? parsed.fgColor! : DEFAULT_UPI_QR_STYLE.fgColor,
      bgColor: isValidHexColor(parsed.bgColor || '') ? parsed.bgColor! : DEFAULT_UPI_QR_STYLE.bgColor,
      margin: typeof parsed.margin === 'number' && parsed.margin >= 0 && parsed.margin <= 4 ? parsed.margin : DEFAULT_UPI_QR_STYLE.margin,
      errorCorrection: parsed.errorCorrection === 'Q' || parsed.errorCorrection === 'H' ? parsed.errorCorrection : 'M',
      caption: typeof parsed.caption === 'string' && parsed.caption.trim() ? parsed.caption.trim().slice(0, 60) : DEFAULT_UPI_QR_STYLE.caption,
      showAmount: parsed.showAmount !== false,
      showVpa: parsed.showVpa !== false,
      showBankDetails: parsed.showBankDetails !== false,
    };
  } catch {
    return DEFAULT_UPI_QR_STYLE;
  }
}

export function saveUpiQrStyle(orgId: number, style: UpiQrStyle): void {
  if (typeof window === 'undefined') return;
  const safeStyle: UpiQrStyle = {
    ...style,
    fgColor: isValidHexColor(style.fgColor) ? style.fgColor : DEFAULT_UPI_QR_STYLE.fgColor,
    bgColor: isValidHexColor(style.bgColor) ? style.bgColor : DEFAULT_UPI_QR_STYLE.bgColor,
    caption: style.caption.trim().slice(0, 60) || DEFAULT_UPI_QR_STYLE.caption,
  };
  try {
    window.localStorage.setItem(storageKey(orgId), JSON.stringify(safeStyle));
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { orgId, style: safeStyle } }));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function useUpiQrStyle(orgId: number): UpiQrStyle {
  const [style, setStyle] = useState<UpiQrStyle>(() => loadUpiQrStyle(orgId));

  useEffect(() => {
    setStyle(loadUpiQrStyle(orgId));
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ orgId: number; style: UpiQrStyle }>).detail;
      if (detail && detail.orgId === orgId) {
        setStyle(detail.style);
      }
    };
    window.addEventListener(SYNC_EVENT, onUpdate);
    return () => window.removeEventListener(SYNC_EVENT, onUpdate);
  }, [orgId]);

  return style;
}
