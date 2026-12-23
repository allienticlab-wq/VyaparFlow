import { Check, Palette, Printer, ReceiptText, Save, Sparkles, Type } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { INVOICE_COPY_LABELS, type CopyLabelId, type PaperSize } from '../lib/invoice-pdf.ts';
import {
  BRAND_FONT_PRESETS,
  injectCustomGoogleFont,
  sanitizeCustomFontName,
  saveInvoiceStyle,
  THERMAL_HEADER_STYLES,
  type BrandFontId,
  type InvoiceStyle,
  type PdfFontFamily,
} from '../lib/invoice-style.ts';
import type { Organization } from '../types/app.ts';
import { INVOICE_TEMPLATES } from './InvoicePreviewTemplates.tsx';
import { Button, Input, Modal, Select } from './ui/primitives.tsx';

type TemplateCategory = 'all' | 'modern' | 'gst' | 'minimal' | 'retail';
type GalleryTab = 'templates' | 'fonts' | 'thermal';

const TEMPLATE_META: Record<
  string,
  { category: Exclude<TemplateCategory, 'all'>; defaultColor: string; layout: 'banner' | 'boxed' | 'clean' | 'thermal'; desc: string }
> = {
  'modern-blue-banner': { category: 'modern', defaultColor: '#1a56db', layout: 'banner', desc: 'Full-width header banner & soft info cards' },
  'gst-boxed-hsn': { category: 'gst', defaultColor: '#1e3a8a', layout: 'boxed', desc: 'Strict bordered grid with HSN tax summary' },
  'consulting-clean-pro': { category: 'minimal', defaultColor: '#0f172a', layout: 'clean', desc: 'Airy editorial layout for agencies & services' },
  'retail-minimal-clean': { category: 'retail', defaultColor: '#334155', layout: 'clean', desc: 'Crisp minimalist layout for D2C & retail' },
  'indigo-executive': { category: 'modern', defaultColor: '#4f46e5', layout: 'banner', desc: 'Executive indigo band with UPI QR footer' },
  'classic-gst': { category: 'gst', defaultColor: '#1e293b', layout: 'boxed', desc: 'Traditional Indian GST ledger table' },
  'modern-minimal': { category: 'minimal', defaultColor: '#475569', layout: 'clean', desc: 'Clean lines & subtle muted accents' },
  'compact-retail': { category: 'retail', defaultColor: '#0284c7', layout: 'clean', desc: 'Sized cleanly for A5 half-page prints' },
  'detailed-export': { category: 'gst', defaultColor: '#0f766e', layout: 'boxed', desc: 'Full HSN, LUT & multi-currency breakdown' },
  'emerald-ledger': { category: 'modern', defaultColor: '#047857', layout: 'banner', desc: 'Fresh emerald band for trading firms' },
  'obsidian-pro': { category: 'modern', defaultColor: '#0f172a', layout: 'banner', desc: 'High-contrast dark header pro theme' },
  'saffron-retail': { category: 'retail', defaultColor: '#c2410c', layout: 'banner', desc: 'Warm saffron accent for retail bills' },
  'corporate-bordered': { category: 'gst', defaultColor: '#1e293b', layout: 'boxed', desc: 'Enterprise audit-ready full-border sheet' },
  'thermal-80mm': { category: 'retail', defaultColor: '#0f172a', layout: 'thermal', desc: 'Compact 80mm / 58mm POS counter receipt' },
};

const ACCENT_SWATCHES = [
  { hex: '#1a56db', name: 'Royal Blue' },
  { hex: '#4f46e5', name: 'Indigo' },
  { hex: '#047857', name: 'Emerald' },
  { hex: '#0f766e', name: 'Teal' },
  { hex: '#0f172a', name: 'Obsidian' },
  { hex: '#c2410c', name: 'Saffron' },
  { hex: '#be123c', name: 'Crimson' },
  { hex: '#7c3aed', name: 'Violet' },
];

const TemplateMiniThumb: React.FC<{ layout: 'banner' | 'boxed' | 'clean' | 'thermal'; color: string }> = ({
  layout,
  color,
}) => {
  if (layout === 'thermal') {
    return (
      <div className="mx-auto h-20 w-12 rounded border border-dashed border-slate-300 bg-white p-1.5 shadow-2xs flex flex-col gap-1">
        <div className="h-1.5 w-8 mx-auto rounded-xs bg-slate-800" />
        <div className="h-0.5 w-full border-t border-dashed border-slate-300" />
        <div className="space-y-1 flex-1">
          <div className="h-1 w-full rounded-xs bg-slate-200" />
          <div className="h-1 w-4/5 rounded-xs bg-slate-200" />
          <div className="h-1 w-full rounded-xs bg-slate-200" />
        </div>
        <div className="h-4 w-4 mx-auto rounded-xs border border-slate-300 bg-slate-100" />
      </div>
    );
  }
  return (
    <div className="h-20 w-full rounded-md border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col">
      {layout === 'banner' ? (
        <div className="h-5 w-full px-2 flex items-center justify-between" style={{ backgroundColor: color }}>
          <div className="h-1.5 w-10 rounded-xs bg-white/90" />
          <div className="h-1 w-5 rounded-xs bg-white/60" />
        </div>
      ) : layout === 'boxed' ? (
        <div className="px-2 pt-1.5 pb-1 border-b-2 flex items-center justify-between" style={{ borderColor: color }}>
          <div className="h-1.5 w-9 rounded-xs bg-slate-800" />
          <div className="h-1.5 w-6 rounded-xs" style={{ backgroundColor: color }} />
        </div>
      ) : (
        <div className="pt-0">
          <div className="h-1 w-full" style={{ backgroundColor: color }} />
          <div className="px-2 pt-1.5 pb-1 flex items-center justify-between">
            <div className="h-1.5 w-10 rounded-xs bg-slate-900" />
            <div className="h-1 w-5 rounded-xs" style={{ backgroundColor: color }} />
          </div>
        </div>
      )}
      <div className="flex-1 p-1.5 space-y-1">
        <div className="grid grid-cols-3 gap-1">
          <div className={`h-3 rounded-xs ${layout === 'boxed' ? 'border border-slate-300' : 'bg-slate-100'}`} />
          <div className={`h-3 rounded-xs ${layout === 'boxed' ? 'border border-slate-300' : 'bg-slate-100'}`} />
          <div className={`h-3 rounded-xs ${layout === 'boxed' ? 'border border-slate-300' : 'bg-slate-100'}`} />
        </div>
        <div className="h-1.5 w-full rounded-xs opacity-85" style={{ backgroundColor: color }} />
        <div className="space-y-0.5">
          <div className="h-1 w-full bg-slate-100 rounded-xs" />
          <div className="h-1 w-full bg-slate-200/70 rounded-xs" />
        </div>
      </div>
      <div className="px-1.5 pb-1 flex items-center justify-between">
        <div className="h-2.5 w-2.5 rounded-xs border border-slate-300 bg-slate-100" />
        <div className="h-1.5 w-8 rounded-xs" style={{ backgroundColor: color }} />
      </div>
    </div>
  );
};

export const TemplateGalleryModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: number;
  org?: Pick<Organization, 'name' | 'legalName' | 'gstin' | 'address' | 'city' | 'pincode' | 'phone' | 'email' | 'logoUrl' | 'showPlatformBranding'>;
  selectedTemplateId: string;
  accentColor: string;
  copyLabel: CopyLabelId;
  paperSize: PaperSize;
  invoiceStyle: InvoiceStyle;
  onSelectTemplate: (templateId: string) => void;
  onChangeAccentColor: (hex: string) => void;
  onChangeCopyLabel: (copy: CopyLabelId) => void;
  onChangePaperSize: (size: PaperSize) => void;
  onChangeInvoiceStyle: (next: InvoiceStyle) => void;
  onSavedOrgDefault?: () => void;
  onRequestUpgrade?: () => void;
  disabledFeatures?: {
    customFonts?: { disabled: boolean; globalOff?: boolean };
    thermalHeaders?: { disabled: boolean; globalOff?: boolean };
  };
}> = ({
  open,
  onOpenChange,
  orgId,
  org,
  selectedTemplateId,
  accentColor,
  copyLabel,
  paperSize,
  invoiceStyle,
  onSelectTemplate,
  onChangeAccentColor,
  onChangeCopyLabel,
  onChangePaperSize,
  onChangeInvoiceStyle,
  onSavedOrgDefault,
  onRequestUpgrade,
  disabledFeatures,
}) => {
  const [activeTab, setActiveTab] = useState<GalleryTab>('templates');
  const [category, setCategory] = useState<TemplateCategory>('all');
  const [savingDefault, setSavingDefault] = useState(false);
  const [customFontDraft, setCustomFontDraft] = useState(invoiceStyle.customFontName);

  useEffect(() => {
    setCustomFontDraft(invoiceStyle.customFontName);
  }, [invoiceStyle.customFontName, open]);

  const items = useMemo(
    () =>
      INVOICE_TEMPLATES.filter((t) => {
        if (category === 'all') return true;
        return (TEMPLATE_META[t.id]?.category || 'modern') === category;
      }),
    [category],
  );

  const previewOrg = {
    name: org?.name || 'Apex Supplies',
    legalName: org?.legalName || org?.name || 'Apex Supplies Pvt Ltd',
    gstin: org?.gstin || '29ABCDE1234F1Z5',
    address: org?.address || '42 MG Road, Indiranagar',
    city: org?.city || 'Bengaluru',
    pincode: org?.pincode || '560038',
    phone: org?.phone || '+91 98450 12345',
    email: org?.email || 'billing@apexsupplies.in',
    logoUrl: org?.logoUrl || '',
  };

  const applyCustomFont = () => {
    const safe = sanitizeCustomFontName(customFontDraft);
    if (!safe) {
      toast.error('Enter a valid Google Font name (letters, numbers & spaces only, e.g. Fraunces or Lora).');
      return;
    }
    injectCustomGoogleFont(safe);
    onChangeInvoiceStyle({
      ...invoiceStyle,
      brandFont: 'custom',
      customFontName: safe,
    });
    toast.success(`Loaded "${safe}" for invoice preview & print.`);
  };

  const handleSaveOrgDefault = async () => {
    setSavingDefault(true);
    try {
      saveInvoiceStyle(orgId, invoiceStyle);
      const resp = await authFetch('/api/organization', {
        method: 'PUT',
        orgId,
        body: JSON.stringify({
          invoiceTemplate: selectedTemplateId,
          brandColor: accentColor,
        }),
      });
      if (!resp.ok) throw new Error('Could not save default template');
      toast.success('Saved template, accent color, brand font & thermal header as default.');
      onSavedOrgDefault?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save default');
    } finally {
      setSavingDefault(false);
    }
  };

  const updateStyleLive = (patch: Partial<InvoiceStyle>) => {
    const next = { ...invoiceStyle, ...patch };
    onChangeInvoiceStyle(next);
    saveInvoiceStyle(orgId, next);
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Invoice Templates & Print Setup"
      description="Customize layout templates, accent colors, brand fonts, and compact thermal receipt headers."
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Top Modal Navigation */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800 w-fit">
          {(
            [
              { id: 'templates', label: 'Layouts & Paper', icon: Palette },
              { id: 'fonts', label: 'Brand Fonts', icon: Type },
              { id: 'thermal', label: 'Thermal Header', icon: ReceiptText },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Templates, Accent Color, Copy Label, Paper Size */}
        {activeTab === 'templates' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="md:col-span-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Palette className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Accent Color</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ACCENT_SWATCHES.map((s) => {
                    const active = accentColor.toLowerCase() === s.hex.toLowerCase();
                    return (
                      <button
                        key={s.hex}
                        type="button"
                        title={s.name}
                        onClick={() => onChangeAccentColor(s.hex)}
                        className={`h-6 w-6 rounded-full border-2 transition-transform cursor-pointer flex items-center justify-center ${
                          active ? 'border-slate-900 scale-110 dark:border-white' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: s.hex }}
                      >
                        {active && <Check className="h-3 w-3 text-white" />}
                      </button>
                    );
                  })}
                  <input
                    type="color"
                    aria-label="Custom accent color"
                    value={accentColor}
                    onChange={(e) => onChangeAccentColor(e.target.value)}
                    className="h-6 w-7 cursor-pointer rounded border border-slate-300 bg-white p-0 dark:border-slate-700"
                  />
                </div>
              </div>

              <div className="md:col-span-4 space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">GST Copy Label</div>
                <select
                  aria-label="GST Copy Label"
                  value={copyLabel}
                  onChange={(e) => onChangeCopyLabel(e.target.value as CopyLabelId)}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {INVOICE_COPY_LABELS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Printer className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>Paper Size</span>
                </div>
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
                  {(
                    [
                      { id: 'a4', label: 'A4' },
                      { id: 'a5', label: 'A5' },
                      { id: 'thermal80', label: '80mm' },
                      { id: 'thermal58', label: '58mm' },
                    ] as const
                  ).map((ps) => (
                    <button
                      key={ps.id}
                      type="button"
                      onClick={() => {
                        onChangePaperSize(ps.id);
                        if (ps.id === 'thermal58' || ps.id === 'thermal80') {
                          updateStyleLive({ thermalWidth: ps.id === 'thermal58' ? '58mm' : '80mm' });
                        }
                      }}
                      className={`rounded-md py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                        paperSize === ps.id
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                      }`}
                    >
                      {ps.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All (14)' },
                  { id: 'modern', label: 'Modern' },
                  { id: 'gst', label: 'GST & Audit' },
                  { id: 'minimal', label: 'Minimal' },
                  { id: 'retail', label: 'Retail & POS' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    category === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[340px] overflow-y-auto pr-1">
              {items.map((tpl) => {
                const meta = TEMPLATE_META[tpl.id] || {
                  category: 'modern',
                  defaultColor: '#4f46e5',
                  layout: 'banner',
                  desc: '',
                };
                const isActive = selectedTemplateId === tpl.id;
                const thumbColor = isActive ? accentColor : meta.defaultColor;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      onSelectTemplate(tpl.id);
                      if (tpl.id === 'thermal-80mm') {
                        onChangePaperSize(invoiceStyle.thermalWidth === '58mm' ? 'thermal58' : 'thermal80');
                      } else if (tpl.id === 'compact-retail') {
                        onChangePaperSize('a5');
                      } else if (paperSize === 'thermal80' || paperSize === 'thermal58') {
                        onChangePaperSize('a4');
                      }
                    }}
                    className={`group rounded-xl border p-2.5 text-left transition-all cursor-pointer space-y-2 ${
                      isActive
                        ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-500/20 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                    }`}
                  >
                    <TemplateMiniThumb layout={meta.layout} color={thumbColor} />
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">
                          {tpl.name}
                        </span>
                        {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />}
                      </div>
                      <p className="text-[10px] leading-tight text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                        {meta.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: Brand Fonts */}
        {activeTab === 'fonts' && disabledFeatures?.customFonts?.disabled ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center dark:border-slate-800 dark:bg-slate-900/60">
            <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {disabledFeatures.customFonts.globalOff
                ? 'Custom Brand Fonts Disabled by Administrator'
                : 'Upgrade to Unlock Custom Brand Fonts'}
            </h4>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {disabledFeatures.customFonts.globalOff
                ? 'Your platform administrator has temporarily turned off custom font loading.'
                : 'Custom PDF & invoice typography is not included in your current plan.'}
            </p>
            {!disabledFeatures.customFonts.globalOff && onRequestUpgrade && (
              <div className="mt-3">
                <Button size="sm" onClick={onRequestUpgrade}>View Plans &amp; Upgrade</Button>
              </div>
            )}
          </div>
        ) : activeTab === 'fonts' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {BRAND_FONT_PRESETS.map((preset) => {
                const active = invoiceStyle.brandFont === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateStyleLive({ brandFont: preset.id as BrandFontId })}
                    className={`rounded-xl border p-4 text-left transition-colors cursor-pointer space-y-2 ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/50 dark:border-indigo-400 dark:bg-indigo-950/30'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {preset.category} · PDF {preset.pdfFont}
                      </span>
                      {active && <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />}
                    </div>
                    <div
                      className="text-lg font-bold text-slate-900 dark:text-white leading-tight truncate"
                      style={{ fontFamily: preset.headingFont }}
                    >
                      {previewOrg.name}
                    </div>
                    <div
                      className="flex items-baseline justify-between text-xs text-slate-600 dark:text-slate-300"
                      style={{ fontFamily: preset.bodyFont }}
                    >
                      <span>{preset.sampleHeading}</span>
                      <span className="tabular-nums font-semibold">₹42,480.00</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Optional Custom Brand Google Font */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Custom Brand Font (Google Fonts)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Use any Google Font family for live preview &amp; browser print (e.g. Fraunces, Lora, Outfit, Merriweather, Oswald), paired with a vector PDF fallback.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <Input
                    value={customFontDraft}
                    onChange={(e) => setCustomFontDraft(e.target.value)}
                    placeholder="e.g. Fraunces or Outfit"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="sm:col-span-4">
                  <Select
                    value={invoiceStyle.customFontFallback}
                    onChange={(e) =>
                      updateStyleLive({
                        customFontFallback: e.target.value as PdfFontFamily,
                      })
                    }
                    className="h-9 text-xs"
                    aria-label="Vector PDF fallback font"
                  >
                    <option value="helvetica">Vector PDF: Sans (Helvetica)</option>
                    <option value="times">Vector PDF: Serif (Times)</option>
                    <option value="courier">Vector PDF: Mono (Courier)</option>
                  </Select>
                </div>
                <div className="sm:col-span-3">
                  <Button type="button" size="sm" onClick={applyCustomFont} className="w-full h-9">
                    Apply Font
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: Compact Thermal Header */}
        {activeTab === 'thermal' && disabledFeatures?.thermalHeaders?.disabled ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center dark:border-slate-800 dark:bg-slate-900/60">
            <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {disabledFeatures.thermalHeaders.globalOff
                ? 'Thermal Receipt Headers Disabled by Administrator'
                : 'Upgrade to Unlock Thermal Receipt Headers'}
            </h4>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {disabledFeatures.thermalHeaders.globalOff
                ? 'Your platform administrator has temporarily turned off compact thermal receipt headers.'
                : 'Compact 80mm / 58mm thermal header customization is not included in your current plan.'}
            </p>
            {!disabledFeatures.thermalHeaders.globalOff && onRequestUpgrade && (
              <div className="mt-3">
                <Button size="sm" onClick={onRequestUpgrade}>View Plans &amp; Upgrade</Button>
              </div>
            )}
          </div>
        ) : activeTab === 'thermal' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <div className="md:col-span-7 space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Header Density</div>
                <div className="space-y-2">
                  {THERMAL_HEADER_STYLES.map((st) => {
                    const active = invoiceStyle.thermalHeader === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => updateStyleLive({ thermalHeader: st.id })}
                        className={`w-full rounded-xl border p-3 text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/50 dark:border-indigo-400 dark:bg-indigo-950/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">{st.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{st.description}</div>
                        </div>
                        {active && <Check className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Roll Width</label>
                  <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                    {(['80mm', '58mm'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => {
                          updateStyleLive({ thermalWidth: w });
                          if (paperSize === 'thermal80' || paperSize === 'thermal58') {
                            onChangePaperSize(w === '58mm' ? 'thermal58' : 'thermal80');
                          }
                        }}
                        className={`rounded-md py-1.5 text-xs font-semibold cursor-pointer ${
                          invoiceStyle.thermalWidth === w
                            ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {w} Roll
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Header Tagline (Optional)</label>
                  <Input
                    value={invoiceStyle.thermalTagline}
                    maxLength={72}
                    onChange={(e) => updateStyleLive({ thermalTagline: e.target.value })}
                    placeholder="e.g. Fresh Daily · Open 9–9"
                    className="mt-1 h-9 text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-700 dark:text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invoiceStyle.thermalShowLogo}
                    onChange={(e) => updateStyleLive({ thermalShowLogo: e.target.checked })}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  <span>Show Logo</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invoiceStyle.thermalShowAddress}
                    onChange={(e) => updateStyleLive({ thermalShowAddress: e.target.checked })}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  <span>Show Address</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invoiceStyle.thermalShowContact}
                    onChange={(e) => updateStyleLive({ thermalShowContact: e.target.checked })}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  <span>Show Phone / Email</span>
                </label>
              </div>
            </div>

            {/* Live Thermal Header Preview */}
            <div className="md:col-span-5 flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-100/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
                {invoiceStyle.thermalWidth} Receipt Header Preview
              </div>
              <div
                className={`bg-white text-slate-900 rounded-lg border border-dashed border-slate-300 p-3 shadow-xs transition-all ${
                  invoiceStyle.thermalWidth === '58mm' ? 'w-[205px] text-[10px]' : 'w-[265px] text-[11px]'
                }`}
              >
                {invoiceStyle.thermalHeader === 'ultra-compact' ? (
                  <div className="border-b border-dashed border-slate-400 pb-1.5">
                    <div className="flex items-baseline justify-between gap-2 bg-slate-100 px-1.5 py-1 rounded-xs">
                      <span className="font-bold truncate">{previewOrg.name}</span>
                      <span className="font-mono text-[8.5px] text-slate-600 shrink-0">
                        {invoiceStyle.thermalWidth === '58mm' ? previewOrg.gstin : `GSTIN ${previewOrg.gstin}`}
                      </span>
                    </div>
                    {invoiceStyle.thermalTagline && (
                      <div className="mt-0.5 text-center text-[9px] text-slate-500 truncate">{invoiceStyle.thermalTagline}</div>
                    )}
                    {(invoiceStyle.thermalShowAddress || invoiceStyle.thermalShowContact) && (
                      <div className="mt-0.5 text-center text-[8.5px] text-slate-500 truncate">
                        {[
                          invoiceStyle.thermalShowAddress ? `${previewOrg.city}-${previewOrg.pincode}` : '',
                          invoiceStyle.thermalShowContact ? `Ph:${previewOrg.phone}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                ) : invoiceStyle.thermalHeader === 'compact' ? (
                  <div className="text-center border-b border-dashed border-slate-400 pb-1.5 space-y-0.5">
                    {invoiceStyle.thermalShowLogo && previewOrg.logoUrl && (
                      <img src={previewOrg.logoUrl} alt="" className="h-7 w-7 mx-auto object-contain mb-0.5" />
                    )}
                    <div className="font-bold text-xs">{previewOrg.name}</div>
                    {invoiceStyle.thermalTagline && (
                      <div className="text-[9px] font-medium" style={{ color: accentColor }}>{invoiceStyle.thermalTagline}</div>
                    )}
                    <div className="text-[8.5px] text-slate-600">
                      {[`GSTIN: ${previewOrg.gstin}`, invoiceStyle.thermalShowContact ? `Ph: ${previewOrg.phone}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {invoiceStyle.thermalShowAddress && (
                      <div className="text-[8.5px] text-slate-500">{previewOrg.city} - {previewOrg.pincode}</div>
                    )}
                  </div>
                ) : (
                  <div className="text-center border-b border-dashed border-slate-400 pb-2 space-y-0.5">
                    {invoiceStyle.thermalShowLogo && previewOrg.logoUrl && (
                      <img src={previewOrg.logoUrl} alt="" className="h-9 w-9 mx-auto object-contain mb-1" />
                    )}
                    <div className="font-bold uppercase tracking-wide">{previewOrg.legalName}</div>
                    {invoiceStyle.thermalTagline && (
                      <div className="text-[9px] font-medium" style={{ color: accentColor }}>{invoiceStyle.thermalTagline}</div>
                    )}
                    {invoiceStyle.thermalShowAddress && (
                      <div className="text-[9px] text-slate-600">{previewOrg.address}, {previewOrg.city} - {previewOrg.pincode}</div>
                    )}
                    <div className="text-[9px] font-mono font-semibold">GSTIN: {previewOrg.gstin}</div>
                    {invoiceStyle.thermalShowContact && (
                      <div className="text-[8.5px] text-slate-500">Ph: {previewOrg.phone} · {previewOrg.email}</div>
                    )}
                  </div>
                )}
                <div className="pt-2 space-y-1 font-mono text-[9px] text-slate-400 tabular-nums">
                  <div className="flex justify-between"><span>INV #VF-1042</span><span>22 Dec 2026</span></div>
                  <div className="flex justify-between text-slate-700"><span>Sample Item × 1</span><span>₹499.00</span></div>
                  <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-dashed border-slate-300"><span>TOTAL</span><span>₹588.82</span></div>
                  {org?.showPlatformBranding && (
                    <div className="pt-1 mt-1 border-t border-dashed border-slate-200 text-center font-sans text-[8px] text-slate-500">
                      Powered by <span className="font-semibold text-slate-700">VyaparFlow</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Plan Branding Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          {org?.showPlatformBranding ? (
            <>
              <span className="min-w-0 flex-1">
                <strong className="font-semibold text-slate-800 dark:text-slate-100">Powered by VyaparFlow</strong>{' '}
                footer is shown on invoices, PDFs &amp; thermal receipts on your current plan.
              </span>
              {onRequestUpgrade && (
                <Button size="sm" onClick={onRequestUpgrade} className="h-7 shrink-0 text-[11px]">
                  <Sparkles className="h-3 w-3" />
                  <span>Remove Branding</span>
                </Button>
              )}
            </>
          ) : (
            <span>
              White-label active — <strong className="font-semibold text-slate-800 dark:text-slate-100">VyaparFlow branding</strong> is hidden on your invoices, PDFs &amp; shared links.
            </span>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Button size="sm" variant="outline" onClick={handleSaveOrgDefault} disabled={savingDefault}>
            <Save className="h-3.5 w-3.5" />
            <span>{savingDefault ? 'Saving...' : 'Set as Org Default'}</span>
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            Apply &amp; Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
