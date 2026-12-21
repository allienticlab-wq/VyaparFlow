import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Palette,
  QrCode,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import {
  computeContrastRatio,
  DEFAULT_UPI_QR_STYLE,
  isInvertedQr,
  isValidHexColor,
  loadUpiQrStyle,
  saveUpiQrStyle,
  UPI_QR_PRESETS,
  validateUpiVpa,
  type QrErrorCorrection,
  type UpiQrStyle,
} from '../lib/upi-qr-style.ts';
import { buildUpiUri, formatINR } from '../shared/gst.ts';
import type { Organization } from '../types/app.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, CHECKBOX_CLASS, Input, Modal, Select } from './ui/primitives.tsx';

export const UpiQrCustomizerModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  org: Organization;
  previewInvoiceNumber?: string;
  previewAmount?: number;
  currency?: string;
  onSaved?: () => void;
}> = ({
  open,
  onOpenChange,
  org,
  previewInvoiceNumber = 'INV/2627/0042',
  previewAmount = 11800,
  currency = 'INR',
  onSaved,
}) => {
  const [tab, setTab] = useState<'style' | 'details'>('style');
  const [style, setStyle] = useState<UpiQrStyle>(() => loadUpiQrStyle(org.id));
  const [upiVpa, setUpiVpa] = useState(org.upiVpa || '');
  const [upiPayeeName, setUpiPayeeName] = useState(org.upiPayeeName || org.name);
  const [bankName, setBankName] = useState(org.bankDetails?.bankName || '');
  const [accountNo, setAccountNo] = useState(org.bankDetails?.accountNo || '');
  const [ifsc, setIfsc] = useState(org.bankDetails?.ifsc || '');
  const [branch, setBranch] = useState(org.bankDetails?.branch || '');
  const [sampleAmount, setSampleAmount] = useState(previewAmount > 0 ? previewAmount : 11800);
  const [sampleNote, setSampleNote] = useState(`Payment for ${previewInvoiceNumber}`);
  const [qrPngUrl, setQrPngUrl] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStyle(loadUpiQrStyle(org.id));
    setUpiVpa(org.upiVpa || '');
    setUpiPayeeName(org.upiPayeeName || org.name);
    setBankName(org.bankDetails?.bankName || '');
    setAccountNo(org.bankDetails?.accountNo || '');
    setIfsc(org.bankDetails?.ifsc || '');
    setBranch(org.bankDetails?.branch || '');
    setSampleAmount(previewAmount > 0 ? previewAmount : 11800);
    setSampleNote(`Payment for ${previewInvoiceNumber}`);
  }, [open, org, previewInvoiceNumber, previewAmount]);

  const vpaCheck = validateUpiVpa(upiVpa);
  const safeFg = isValidHexColor(style.fgColor) ? style.fgColor : '#0f172a';
  const safeBg = isValidHexColor(style.bgColor) ? style.bgColor : '#ffffff';
  const contrast = computeContrastRatio(safeFg, safeBg);
  const inverted = isInvertedQr(safeFg, safeBg);

  const previewUri = buildUpiUri({
    vpa: upiVpa.trim() || 'business@okicici',
    payeeName: upiPayeeName.trim() || org.name,
    amount: sampleAmount,
    invoiceNumber: previewInvoiceNumber,
    includeAmount: style.showAmount,
    note: sampleNote,
  });

  const paymentDetailsChanged =
    upiVpa.trim() !== (org.upiVpa || '') ||
    upiPayeeName.trim() !== (org.upiPayeeName || '') ||
    bankName.trim() !== (org.bankDetails?.bankName || '') ||
    accountNo.trim() !== (org.bankDetails?.accountNo || '') ||
    ifsc.trim().toUpperCase() !== (org.bankDetails?.ifsc || '') ||
    branch.trim() !== (org.bankDetails?.branch || '');

  const handleReset = () => {
    setStyle(DEFAULT_UPI_QR_STYLE);
    toast.success('Reset QR color scheme to Classic Obsidian defaults');
  };

  const handleDownloadPng = () => {
    if (!qrPngUrl) return;
    const a = document.createElement('a');
    a.href = qrPngUrl;
    a.download = `upi-qr-${(org.slug || 'invoice').replace(/[^a-z0-9-_]/gi, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success('Downloaded high-resolution UPI QR PNG');
  };

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(previewUri);
      setCopiedUri(true);
      toast.success('UPI payment URI copied');
      setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      toast.error('Clipboard access unavailable');
    }
  };

  const handleSave = async () => {
    if (!vpaCheck.valid) {
      setTab('details');
      toast.error(vpaCheck.error || 'Please enter a valid UPI ID');
      return;
    }

    setSaving(true);
    try {
      saveUpiQrStyle(org.id, style);

      if (paymentDetailsChanged) {
        const resp = await authFetch('/api/organization', {
          method: 'PUT',
          orgId: org.id,
          body: JSON.stringify({
            upiVpa: upiVpa.trim(),
            upiPayeeName: upiPayeeName.trim() || org.name,
            bankDetails: {
              bankName: bankName.trim(),
              accountNo: accountNo.trim(),
              ifsc: ifsc.trim().toUpperCase(),
              branch: branch.trim(),
            },
          }),
        });
        if (!resp.ok) {
          const data = await resp.json().catch(() => ({}));
          throw new Error(data.error || 'Failed to save payment details');
        }
        onSaved?.();
      }

      toast.success('UPI QR style & payment details applied to all invoices');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Customize UPI QR & Payment Details"
      description="Preview color schemes, contrast scannability, and invoice payment details live across A4 and thermal templates."
      maxWidth="max-w-4xl"
    >
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Controls */}
        <div className="lg:col-span-7 space-y-4">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('style')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                tab === 'style'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Palette className="h-3.5 w-3.5" />
              <span>Color Scheme</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('details')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                tab === 'details'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Payment Details</span>
            </button>
          </div>

          {tab === 'style' ? (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                  Curated Color Schemes
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {UPI_QR_PRESETS.map((preset) => {
                    const active =
                      style.presetId === preset.id &&
                      safeFg.toLowerCase() === preset.fgColor.toLowerCase() &&
                      safeBg.toLowerCase() === preset.bgColor.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setStyle((prev) => ({
                            ...prev,
                            presetId: preset.id,
                            fgColor: preset.fgColor,
                            bgColor: preset.bgColor,
                          }))
                        }
                        className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-950/40'
                            : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: preset.bgColor, borderColor: preset.fgColor }}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2"
                        >
                          <span
                            style={{ backgroundColor: preset.fgColor }}
                            className="h-3 w-3 rounded-[2px]"
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {preset.name}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Color Pickers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    QR Module (Foreground)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="QR foreground color"
                      value={safeFg}
                      onChange={(e) => setStyle((s) => ({ ...s, presetId: 'custom', fgColor: e.target.value }))}
                      className="h-10 w-12 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                    />
                    <Input
                      value={style.fgColor}
                      onChange={(e) => setStyle((s) => ({ ...s, presetId: 'custom', fgColor: e.target.value }))}
                      className="font-mono text-xs"
                      placeholder="#0f172a"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Quiet Zone (Background)
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="QR background color"
                      value={safeBg}
                      onChange={(e) => setStyle((s) => ({ ...s, presetId: 'custom', bgColor: e.target.value }))}
                      className="h-10 w-12 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                    />
                    <Input
                      value={style.bgColor}
                      onChange={(e) => setStyle((s) => ({ ...s, presetId: 'custom', bgColor: e.target.value }))}
                      className="font-mono text-xs"
                      placeholder="#ffffff"
                    />
                  </div>
                </div>
              </div>

              {/* Live Contrast / Scannability Banner */}
              <div
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                  contrast >= 4.5 && !inverted
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : contrast >= 3.5
                      ? 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
                      : 'border-red-200 bg-red-50/70 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200'
                }`}
              >
                {contrast >= 4.5 && !inverted ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  <div className="font-semibold">
                    Contrast Ratio: <span className="font-mono">{contrast}:1</span>{' '}
                    {contrast >= 7
                      ? '— Excellent for thermal & A4 print'
                      : contrast >= 4.5
                        ? '— Good scannability'
                        : '— Low contrast warning'}
                  </div>
                  {inverted && (
                    <div className="mt-0.5 text-[11px] opacity-90">
                      Inverted light-on-dark QR codes scan well on screens but may fail on older camera apps or printed paper.
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Quiet Margin</label>
                  <Select
                    value={style.margin}
                    onChange={(e) => setStyle((s) => ({ ...s, margin: Number(e.target.value) }))}
                    className="mt-1 h-9 text-xs"
                  >
                    <option value={1}>Compact (1)</option>
                    <option value={2}>Balanced (2)</option>
                    <option value={3}>Wide (3)</option>
                  </Select>
                </div>
                <div className="sm:col-span-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Error Correction</label>
                  <Select
                    value={style.errorCorrection}
                    onChange={(e) => setStyle((s) => ({ ...s, errorCorrection: e.target.value as QrErrorCorrection }))}
                    className="mt-1 h-9 text-xs"
                  >
                    <option value="M">Medium (15%)</option>
                    <option value="Q">Quartile (25%)</option>
                    <option value="H">High (30%)</option>
                  </Select>
                </div>
                <div className="sm:col-span-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Caption</label>
                  <Input
                    value={style.caption}
                    onChange={(e) => setStyle((s) => ({ ...s, caption: e.target.value }))}
                    maxLength={60}
                    className="mt-1 h-9 text-xs"
                    placeholder="Scan & Pay via UPI"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={style.showAmount}
                    onChange={(e) => setStyle((s) => ({ ...s, showAmount: e.target.checked }))}
                  />
                  <span>Pre-fill amount</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={style.showVpa}
                    onChange={(e) => setStyle((s) => ({ ...s, showVpa: e.target.checked }))}
                  />
                  <span>Show UPI ID</span>
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={style.showBankDetails}
                    onChange={(e) => setStyle((s) => ({ ...s, showBankDetails: e.target.checked }))}
                  />
                  <span>Show bank info</span>
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">UPI ID (VPA)</label>
                  <Input
                    value={upiVpa}
                    onChange={(e) => setUpiVpa(e.target.value)}
                    className="mt-1 font-mono text-xs"
                    placeholder="business@okicici"
                  />
                  {!vpaCheck.valid && (
                    <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{vpaCheck.error}</p>
                  )}
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Payee Display Name</label>
                  <Input
                    value={upiPayeeName}
                    onChange={(e) => setUpiPayeeName(e.target.value)}
                    className="mt-1 text-xs"
                    placeholder={org.name}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Preview Amount ({currency})
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    value={sampleAmount}
                    onChange={(e) => setSampleAmount(Number(e.target.value) || 0)}
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Preview Transaction Note
                  </label>
                  <Input
                    value={sampleNote}
                    onChange={(e) => setSampleNote(e.target.value)}
                    className="mt-1 text-xs"
                    placeholder="Payment for Invoice"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Invoice Bank Details (Saved to Organization)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Bank Name</label>
                    <Input
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="mt-1 text-xs"
                      placeholder="HDFC Bank"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Account Number</label>
                    <Input
                      value={accountNo}
                      onChange={(e) => setAccountNo(e.target.value)}
                      className="mt-1 font-mono text-xs"
                      placeholder="50200012345678"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">IFSC Code</label>
                    <Input
                      value={ifsc}
                      onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                      className="mt-1 font-mono text-xs"
                      placeholder="HDFC0001234"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Branch</label>
                    <Input
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      className="mt-1 text-xs"
                      placeholder="MG Road, Bengaluru"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Print-Paper Preview */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                <QrCode className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                Live Invoice Footer Preview
              </span>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {previewInvoiceNumber}
              </span>
            </div>

            {/* Paper preview stays light to accurately represent printed A4/thermal output */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xs space-y-3">
              <div className="flex flex-col items-center text-center">
                <QrCodeCanvas
                  value={previewUri}
                  size={180}
                  darkColor={safeFg}
                  lightColor={safeBg}
                  margin={style.margin}
                  errorCorrectionLevel={style.errorCorrection}
                  onDataUrl={setQrPngUrl}
                  alt="Live Customized UPI QR Preview"
                />
                <div className="mt-2.5 text-xs font-bold text-slate-900">
                  {style.caption || 'Scan & Pay via UPI'}
                </div>
                {style.showAmount && sampleAmount > 0 && (
                  <div className="mt-0.5 font-mono text-sm font-bold text-indigo-700 tabular-nums">
                    {formatINR(sampleAmount, currency)}
                  </div>
                )}
                {style.showVpa && (
                  <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                    {upiVpa || 'business@okicici'}
                  </div>
                )}
                <div className="mt-1.5 text-[10px] text-slate-400">
                  GPay · PhonePe · Paytm · BHIM · Any UPI App
                </div>
              </div>

              {style.showBankDetails && (
                <div className="border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 space-y-0.5">
                  <div>
                    <span className="text-slate-400">Payee:</span>{' '}
                    <span className="font-medium text-slate-800">{upiPayeeName || org.name}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Bank:</span>{' '}
                    <span>{bankName || '—'}</span>
                    {accountNo && (
                      <>
                        {' · '}A/C <span className="font-mono text-slate-800">{accountNo}</span>
                      </>
                    )}
                  </div>
                  {(ifsc || branch) && (
                    <div>
                      <span className="text-slate-400">IFSC:</span>{' '}
                      <span className="font-mono text-slate-800">{ifsc || '—'}</span>
                      {branch && <span className="text-slate-500"> · {branch}</span>}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] font-mono text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              <span className="truncate flex-1">{previewUri}</span>
              <button
                type="button"
                onClick={handleCopyUri}
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Copy UPI URI"
              >
                {copiedUri ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button size="sm" variant="outline" onClick={handleDownloadPng} disabled={!qrPngUrl}>
                <Download className="h-3.5 w-3.5" />
                <span>Download PNG</span>
              </Button>
              <Button size="sm" variant="outline" onClick={handleReset}>
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save & Apply'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
