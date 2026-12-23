import {
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  FileDown,
  FileText,
  Landmark,
  Lock,
  QrCode,
  Receipt,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { buildUpiUri, formatINR } from '../shared/gst.ts';
import type { InvoiceRecord, Organization, WorkspaceData } from '../types/app.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, Input, Modal, Select, StatusLabel } from './ui/primitives.tsx';

type CheckoutMethod = 'upi' | 'bank_transfer' | 'gateway';

export interface PortalCheckoutResult {
  payment: WorkspaceData['payments'][0];
  invoiceNumber: string;
}

export const PortalCheckoutModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  org: Organization;
  unpaidInvoices: InvoiceRecord[];
  initialInvoiceId?: number | null;
  onSubmitDirectPayment: (
    inv: InvoiceRecord,
    mode: 'upi' | 'bank_transfer',
    gatewayRef: string,
  ) => Promise<WorkspaceData['payments'][0] | null>;
  onLaunchGateway: (inv: InvoiceRecord, provider: 'payu' | 'zoho_payments' | 'payglocal') => Promise<void>;
  onOpenInvoicePreview: (inv: InvoiceRecord) => void;
  onViewReceipt: (payment: WorkspaceData['payments'][0]) => void;
  onDownloadLedgerPdf: () => Promise<void>;
  busyInvoiceId: number | null;
  exportingLedgerPdf: boolean;
}> = ({
  open,
  onOpenChange,
  org,
  unpaidInvoices,
  initialInvoiceId,
  onSubmitDirectPayment,
  onLaunchGateway,
  onOpenInvoicePreview,
  onViewReceipt,
  onDownloadLedgerPdf,
  busyInvoiceId,
  exportingLedgerPdf,
}) => {
  const hasUpi = Boolean(org.upiVpa?.trim());
  const hasBank = Boolean(org.bankDetails?.accountNo?.trim());
  const hasGateway = Boolean(org.allowGatewayPayments);

  const defaultMethod: CheckoutMethod = useMemo(() => {
    if (hasUpi) return 'upi';
    if (hasBank) return 'bank_transfer';
    if (hasGateway) return 'gateway';
    return 'upi';
  }, [hasUpi, hasBank, hasGateway]);

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number>(0);
  const [method, setMethod] = useState<CheckoutMethod>(defaultMethod);
  const [utrRef, setUtrRef] = useState('');
  const [confirmed, setConfirmed] = useState<PortalCheckoutResult | null>(null);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;
    setConfirmed(null);
    setUtrRef('');
    setMethod(defaultMethod);
    const chosen =
      unpaidInvoices.find((i) => i.id === initialInvoiceId) ?? unpaidInvoices[0];
    setSelectedInvoiceId(chosen?.id ?? 0);
  }, [open, initialInvoiceId, unpaidInvoices, defaultMethod]);

  const activeInvoice =
    unpaidInvoices.find((i) => i.id === selectedInvoiceId) ?? unpaidInvoices[0] ?? null;

  const isBusy = Boolean(activeInvoice && busyInvoiceId === activeInvoice.id);
  const todayStr = new Date().toISOString().slice(0, 10);
  const isOverdue = Boolean(
    activeInvoice && (activeInvoice.status === 'overdue' || activeInvoice.dueDate < todayStr),
  );

  const upiUri =
    activeInvoice && hasUpi
      ? buildUpiUri({
          vpa: org.upiVpa,
          payeeName: org.upiPayeeName || org.name,
          amount: activeInvoice.balanceDue,
          invoiceNumber: activeInvoice.invoiceNumber,
        })
      : '';

  const copyValue = (val: string, label: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    toast.success(`${label} copied`);
  };

  const handleDirectConfirm = async (mode: 'upi' | 'bank_transfer') => {
    if (!activeInvoice) return;
    const payment = await onSubmitDirectPayment(activeInvoice, mode, utrRef.trim());
    if (payment) {
      setConfirmed({ payment, invoiceNumber: activeInvoice.invoiceNumber });
    }
  };

  const availableMethods: Array<{
    id: CheckoutMethod;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    ...(hasUpi || (!hasBank && !hasGateway)
      ? [{ id: 'upi' as const, label: 'UPI Instant', icon: QrCode }]
      : []),
    ...(hasBank ? [{ id: 'bank_transfer' as const, label: 'Bank Transfer', icon: Landmark }] : []),
    ...(hasGateway ? [{ id: 'gateway' as const, label: 'Card / NetBank', icon: CreditCard }] : []),
  ];

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={confirmed ? 'Payment Confirmed' : 'Streamlined Payment Checkout'}
      description={
        confirmed
          ? `Your payment for ${confirmed.invoiceNumber} has been recorded and your ledger is updated.`
          : `Complete payment directly to ${org.name}. Receipts and account ledger update instantly.`
      }
      maxWidth="max-w-3xl"
    >
      {confirmed ? (
        <div className="space-y-5 py-2">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-900">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
              {formatINR(confirmed.payment.amount)}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Settled against <strong className="text-slate-800 dark:text-slate-200">{confirmed.invoiceNumber}</strong>
              {' · '}
              <span className="uppercase">{confirmed.payment.mode.replace('_', ' ')}</span>
            </p>
          </div>

          <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Receipt Number</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {confirmed.payment.paymentNumber}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Payment Date</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                {confirmed.payment.paymentDate}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Reference / UTR</span>
              <span className="font-mono text-slate-900 dark:text-white">
                {confirmed.payment.reference || '—'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              disabled={exportingLedgerPdf}
              onClick={() => void onDownloadLedgerPdf()}
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>{exportingLedgerPdf ? 'Generating...' : 'Download Updated Ledger'}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onViewReceipt(confirmed.payment);
              }}
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>View Receipt</span>
            </Button>
            <Button size="sm" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </div>
      ) : !activeInvoice ? (
        <div className="py-8 text-center space-y-2">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            All invoices are settled.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            You have no pending balance due right now.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* LEFT: Payment Method & Action */}
          <div className="md:col-span-7 space-y-4">
            {unpaidInvoices.length > 1 && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Select Invoice to Pay ({unpaidInvoices.length} unpaid)
                </label>
                <Select
                  value={String(activeInvoice.id)}
                  onChange={(e) => {
                    setSelectedInvoiceId(Number(e.target.value));
                    setUtrRef('');
                  }}
                  className="text-xs font-mono"
                >
                  {unpaidInvoices.map((inv) => (
                    <option key={inv.id} value={String(inv.id)}>
                      {inv.invoiceNumber} — Due {formatINR(inv.balanceDue, inv.currency)} ({inv.dueDate})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {/* Payment Method Tabs */}
            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {availableMethods.map((m) => {
                const Icon = m.icon;
                const active = method === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* UPI INSTANT PANEL */}
            {method === 'upi' && (
              <div className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                {hasUpi ? (
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-2.5">
                      <QrCodeCanvas value={upiUri} size={126} alt="Scan to pay via UPI" />
                    </div>
                    <div className="flex-1 space-y-2.5 text-xs w-full">
                      <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Smartphone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Scan QR or pay via any UPI app</span>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 dark:bg-slate-800/70">
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">UPI ID (VPA)</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-white truncate">
                            {org.upiVpa}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue(org.upiVpa, 'UPI ID')}
                          className="rounded p-1.5 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer shrink-0"
                          title="Copy UPI ID"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={upiUri}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Open UPI App</span>
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            copyValue(activeInvoice.balanceDue.toFixed(2), 'Exact amount')
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy {formatINR(activeInvoice.balanceDue, activeInvoice.currency)}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    The seller has not configured a UPI ID yet. You can still record a direct UPI confirmation with your transaction reference below.
                  </p>
                )}

                <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    UPI Transaction ID / UTR (optional)
                  </label>
                  <Input
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="e.g. 412345678901"
                    maxLength={64}
                    className="font-mono text-xs"
                  />
                  <Button
                    className="w-full"
                    disabled={isBusy}
                    onClick={() => void handleDirectConfirm('upi')}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {isBusy
                        ? 'Recording Payment...'
                        : `I've Paid ${formatINR(activeInvoice.balanceDue, activeInvoice.currency)} — Confirm`}
                    </span>
                  </Button>
                </div>
              </div>
            )}

            {/* BANK TRANSFER PANEL */}
            {method === 'bank_transfer' && (
              <div className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70 sm:col-span-2">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Bank &amp; Branch</div>
                    <div className="font-medium text-slate-900 dark:text-white mt-0.5">
                      {org.bankDetails?.bankName || '—'}
                      {org.bankDetails?.branch ? ` · ${org.bankDetails.branch}` : ''}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 dark:bg-slate-800/70">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Account Number</div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                        {org.bankDetails?.accountNo || '—'}
                      </div>
                    </div>
                    {org.bankDetails?.accountNo && (
                      <button
                        type="button"
                        onClick={() => copyValue(org.bankDetails.accountNo, 'Account number')}
                        className="rounded p-1.5 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer shrink-0"
                        title="Copy Account Number"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="rounded-lg bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 dark:bg-slate-800/70">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">IFSC Code</div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                        {org.bankDetails?.ifsc || '—'}
                      </div>
                    </div>
                    {org.bankDetails?.ifsc && (
                      <button
                        type="button"
                        onClick={() => copyValue(org.bankDetails.ifsc, 'IFSC code')}
                        className="rounded p-1.5 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer shrink-0"
                        title="Copy IFSC Code"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    NEFT / RTGS / IMPS Reference Number (optional)
                  </label>
                  <Input
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="e.g. HDFC25123456789"
                    maxLength={64}
                    className="font-mono text-xs"
                  />
                  <Button
                    className="w-full"
                    disabled={isBusy}
                    onClick={() => void handleDirectConfirm('bank_transfer')}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {isBusy
                        ? 'Recording Transfer...'
                        : `Confirm Bank Transfer of ${formatINR(activeInvoice.balanceDue, activeInvoice.currency)}`}
                    </span>
                  </Button>
                </div>
              </div>
            )}

            {/* ONLINE GATEWAY PANEL */}
            {method === 'gateway' && hasGateway && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Pay instantly using Credit/Debit Cards, NetBanking, Wallets, or UPI through a secure payment gateway.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Button
                    disabled={isBusy}
                    onClick={() => void onLaunchGateway(activeInvoice, 'payu')}
                    className="w-full"
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>PayU India</span>
                  </Button>
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => void onLaunchGateway(activeInvoice, 'zoho_payments')}
                    className="w-full"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Zoho Payments</span>
                  </Button>
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => void onLaunchGateway(activeInvoice, 'payglocal')}
                    className="w-full"
                  >
                    <CreditCard className="h-4 w-4" />
                    <span>PayGlocal</span>
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Compact Order / Invoice Summary */}
          <div className="md:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Invoice Summary
                  </div>
                  <div className="font-mono text-sm font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                    {activeInvoice.invoiceNumber}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {org.name}
                    {org.gstin ? ` · ${org.gstin}` : ''}
                  </div>
                </div>
                <StatusLabel status={activeInvoice.status} />
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Issue Date</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {activeInvoice.issueDate}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Due Date</span>
                  <span
                    className={`font-mono tabular-nums ${
                      isOverdue
                        ? 'font-semibold text-amber-600 dark:text-amber-400'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {activeInvoice.dueDate}
                    {isOverdue ? ' (Overdue)' : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Invoice Total</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatINR(activeInvoice.grandTotal, activeInvoice.currency)}
                  </span>
                </div>
                {activeInvoice.amountPaid > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Already Paid</span>
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      -{formatINR(activeInvoice.amountPaid, activeInvoice.currency)}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Amount Payable
                </span>
                <span className="font-mono tabular-nums text-xl font-bold text-indigo-600 dark:text-indigo-400">
                  {formatINR(activeInvoice.balanceDue, activeInvoice.currency)}
                </span>
              </div>

              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => {
                  onOpenChange(false);
                  onOpenInvoicePreview(activeInvoice);
                }}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Inspect Full GST Invoice</span>
              </Button>

              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                <Lock className="h-3 w-3 shrink-0" />
                <span>Instant receipt &amp; real-time ledger reconciliation.</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
