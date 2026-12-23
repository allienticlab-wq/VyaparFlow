import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  KeyRound,
  Landmark,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { downloadPartyLedgerPdf } from '../lib/ledger-pdf.ts';
import {
  formatLedgerTimestamp,
  getLedgerPresetRange,
  triggerPartyLedgerCsvDownload,
  type LedgerPeriodPreset,
} from '../lib/portal-ledger.ts';
import { amountInWordsINR, buildUpiUri, formatINR } from '../shared/gst.ts';
import { buildPartyLedgerStatement } from '../shared/party-ledger.ts';
import type { InvoiceRecord, Organization, Party, WorkspaceData } from '../types/app.ts';
import { InvoicePreviewSheet } from './InvoicePreviewTemplates.tsx';
import { PaymentSdkCheckoutModal, type PaymentSdkSession } from './PaymentSdkCheckoutModal.tsx';
import { PortalCheckoutModal } from './PortalCheckoutModal.tsx';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, Card, Input, Modal, Select, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

const SellerBankUpiCard: React.FC<{
  org: Organization;
  amount: number;
  invoiceNumber: string;
}> = ({ org, amount, invoiceNumber }) => {
  const hasBank = Boolean(org.bankDetails?.accountNo);
  const hasUpi = Boolean(org.upiVpa);
  if (!hasBank && !hasUpi) return null;

  const upiUri = hasUpi
    ? buildUpiUri({
        vpa: org.upiVpa,
        payeeName: org.upiPayeeName || org.name,
        amount,
        invoiceNumber,
      })
    : '';

  return (
    <Card className="p-4 sm:p-5 no-print">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className={hasUpi ? 'md:col-span-8 space-y-2.5' : 'md:col-span-12 space-y-2.5'}>
          <div className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-white">
            <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>Direct Bank Transfer &amp; UPI Payment Details</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {hasBank && (
              <>
                <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
                  <div className="text-slate-500 dark:text-slate-400">Bank &amp; Branch</div>
                  <div className="font-medium text-slate-900 dark:text-white mt-0.5">
                    {org.bankDetails.bankName || '—'}
                    {org.bankDetails.branch ? ` · ${org.bankDetails.branch}` : ''}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Account Number</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {org.bankDetails.accountNo}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(org.bankDetails.accountNo);
                      toast.success('Account number copied');
                    }}
                    className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer"
                    title="Copy Account Number"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
                {org.bankDetails.ifsc && (
                  <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">IFSC Code</div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                        {org.bankDetails.ifsc}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(org.bankDetails.ifsc);
                        toast.success('IFSC code copied');
                      }}
                      className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer"
                      title="Copy IFSC Code"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </>
            )}
            {hasUpi && (
              <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">UPI ID (VPA)</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">{org.upiVpa}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(org.upiVpa);
                    toast.success('UPI ID copied');
                  }}
                  className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer"
                  title="Copy UPI ID"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
        {hasUpi && (
          <div className="md:col-span-4 flex flex-col items-center justify-center text-center border-t md:border-t-0 md:border-l border-slate-100 pt-4 md:pt-0 md:pl-4 dark:border-slate-800 space-y-2">
            <QrCodeCanvas value={upiUri} size={118} alt="Scan to pay via UPI" />
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <QrCode className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="font-mono tabular-nums">Scan to pay {formatINR(amount)}</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <a
                href={upiUri}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span>Pay via UPI App</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(amount.toFixed(2));
                  toast.success(`Copied amount ${formatINR(amount)}`);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                title="Copy exact invoice amount"
              >
                <Copy className="h-3 w-3" />
                <span>Amount</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};

export const StoreManagerView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const storeUrl = `${window.location.origin}/?store=${workspace.organization.slug}`;

  const convertOrder = async (orderId: number) => {
    const resp = await authFetch(`/api/store-orders/${orderId}/convert`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Failed to convert order');
      return;
    }
    const inv = await resp.json();
    toast.success(`Converted to Invoice ${inv.invoiceNumber}`);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold">Public Online Storefront Link</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Share this catalog link with buyers so they can browse GST-ready prices and place orders directly.
          </p>
          <div className="mt-2 font-mono text-xs text-indigo-600 dark:text-indigo-400 break-all">{storeUrl}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard.writeText(storeUrl);
              toast.success('Storefront URL copied');
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy Link</span>
          </Button>
          <a
            href={`/?store=${workspace.organization.slug}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Storefront</span>
          </a>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3 font-display text-sm font-semibold dark:border-slate-800">
          Incoming Store Orders
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Order #</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Buyer</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Items</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {workspace.storeOrders.map((o) => (
                <tr key={o.id} className={TABLE_ROW}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">{o.orderNumber}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{o.customerName}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{o.customerPhone} · {o.customerGstin || 'B2C'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    {o.items.map((i) => `${i.name} (x${i.qty})`).join(', ')}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap"><StatusLabel status={o.status} /></td>
                  <td className="px-4 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap">{formatINR(o.totalAmount)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {o.status !== 'invoiced' && (
                      <Button size="sm" variant="outline" onClick={() => convertOrder(o.id)}>
                        Convert to GST Invoice
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {workspace.storeOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No incoming storefront orders yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const PublicSharePage: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<{ organization: Organization; party: Party; invoice: InvoiceRecord } | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [sdkModalOpen, setSdkModalOpen] = useState(false);
  const [sdkSession, setSdkSession] = useState<PaymentSdkSession | null>(null);

  const loadDoc = async (code?: string) => {
    setError('');
    const qs = code ? `?passcode=${encodeURIComponent(code)}` : '';
    const resp = await fetch(`/api/public/share/${encodeURIComponent(token)}${qs}`);
    if (resp.status === 401) {
      setRequiresPasscode(true);
      if (code) setError('Incorrect passcode.');
      return;
    }
    if (!resp.ok) {
      const d = await resp.json();
      setError(d.error || 'Link unavailable');
      return;
    }
    const payload = await resp.json();
    setRequiresPasscode(false);
    setData(payload);
  };

  useEffect(() => {
    loadDoc();
  }, [token]);

  const handlePayOnline = async (mode: 'upi' | 'bank_transfer' | 'payu' | 'zoho_payments' | 'payglocal') => {
    setPaying(true);
    try {
      if (mode === 'payu' || mode === 'zoho_payments' || mode === 'payglocal') {
        const resp = await fetch(`/api/public/share/${encodeURIComponent(token)}/sdk/initiate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: mode, passcode: passcode || undefined }),
        });
        const sessionData = await resp.json();
        if (!resp.ok) throw new Error(sessionData.error || 'Failed to start checkout');
        setSdkSession(sessionData as PaymentSdkSession);
        setSdkModalOpen(true);
        return;
      }

      const resp = await fetch(`/api/public/share/${encodeURIComponent(token)}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, passcode: passcode || undefined }),
      });
      if (!resp.ok) throw new Error('Payment failed');
      toast.success('Payment verified and invoice marked Paid!');
      await loadDoc(passcode || undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment error');
    } finally {
      setPaying(false);
    }
  };

  if (requiresPasscode) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <Card className="w-full max-w-sm p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-lg font-bold">
            <Lock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <span>Protected Invoice</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Enter the passcode provided by the sender to view this document.</p>
          {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}
          <Input type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Passcode" />
          <Button className="w-full" onClick={() => loadDoc(passcode)}>Unlock Document</Button>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <Card className="max-w-md p-6 text-center">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Link Unavailable</h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{error}</p>
        </Card>
      </div>
    );
  }

  if (!data) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">Loading document...</div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 dark:bg-slate-950">
      <div className="mx-auto max-w-4xl space-y-4">
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3 no-print">
          <div>
            <div className="font-display text-base font-bold text-slate-900 dark:text-white">
              {data.organization.name} — {data.invoice.invoiceNumber}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Status: <span className="font-semibold uppercase">{data.invoice.status}</span> · Balance Due:{' '}
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">{formatINR(data.invoice.balanceDue)}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              <span>Print / PDF</span>
            </Button>
            {data.invoice.balanceDue > 0 ? (
              <>
                {Boolean(data.organization.allowGatewayPayments) && (
                  <>
                    <Button size="sm" disabled={paying} onClick={() => handlePayOnline('payu')}>
                      Pay {formatINR(data.invoice.balanceDue)} via PayU
                    </Button>
                    <Button size="sm" variant="outline" disabled={paying} onClick={() => handlePayOnline('zoho_payments')}>
                      Zoho Payments
                    </Button>
                    <Button size="sm" variant="outline" disabled={paying} onClick={() => handlePayOnline('payglocal')}>
                      PayGlocal
                    </Button>
                  </>
                )}
                <Button size="sm" variant={data.organization.allowGatewayPayments ? 'outline' : 'primary'} disabled={paying} onClick={() => handlePayOnline('upi')}>
                  Confirm UPI Payment
                </Button>
                <Button size="sm" variant="outline" disabled={paying} onClick={() => handlePayOnline('bank_transfer')}>
                  Bank Transfer Paid
                </Button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>Paid in Full</span>
              </span>
            )}
          </div>
        </Card>

        {data.invoice.balanceDue > 0 && (
          <SellerBankUpiCard
            org={data.organization}
            amount={data.invoice.balanceDue}
            invoiceNumber={data.invoice.invoiceNumber}
          />
        )}

        <InvoicePreviewSheet
          org={data.organization}
          party={data.party}
          doc={{
            invoiceNumber: data.invoice.invoiceNumber,
            issueDate: data.invoice.issueDate,
            dueDate: data.invoice.dueDate,
            currency: data.invoice.currency,
            placeOfSupplyCode: data.invoice.placeOfSupplyCode,
            supplyType: data.invoice.supplyType,
            pricingMode: data.invoice.pricingMode,
            isRcm: data.invoice.isRcm,
            isComposition: data.invoice.isComposition,
            billDiscountType: data.invoice.billDiscountType,
            billDiscountValue: data.invoice.billDiscountValue,
            shippingCharges: data.invoice.shippingCharges,
            shippingGstRate: data.invoice.shippingGstRate,
            adjustment: data.invoice.adjustment,
            tdsRate: data.invoice.tdsRate,
            tcsRate: data.invoice.tcsRate,
            notes: data.invoice.notes,
            terms: data.invoice.terms,
            templateId: data.invoice.templateId,
            balanceDue: data.invoice.balanceDue,
            eInvoice: data.invoice.eInvoice,
            eWayBill: data.invoice.eWayBill,
            items: data.invoice.items,
          }}
        />

        {data.organization.showPlatformBranding && (
          <div className="pt-2 text-center text-[11px] text-slate-400 dark:text-slate-500 no-print">
            Invoicing &amp; payments powered by{' '}
            <a
              href="/?utm_source=shared_invoice"
              className="font-semibold text-slate-600 hover:text-indigo-600 hover:underline dark:text-slate-300 dark:hover:text-indigo-400"
            >
              VyaparFlow
            </a>
          </div>
        )}
      </div>

      <PaymentSdkCheckoutModal
        open={sdkModalOpen}
        onOpenChange={setSdkModalOpen}
        session={sdkSession}
        invoiceId={data.invoice.id}
        publicShareToken={token}
        publicPasscode={passcode}
        onSuccess={() => loadDoc(passcode || undefined)}
      />
    </div>
  );
};

interface PortalPayload {
  organization: Organization;
  party: Party;
  invoices: InvoiceRecord[];
  quotes: WorkspaceData['quotes'];
  payments: WorkspaceData['payments'];
  creditDebitNotes: WorkspaceData['creditDebitNotes'];
}

export interface ClientPortalAccount {
  token: string;
  partyId: number;
  orgId: number;
  orgName: string;
  orgGstin: string;
  orgCity: string;
  partyName: string;
}

const CustomerPortalWorkspace: React.FC<{
  portalToken?: string;
  clientAuthToken?: string;
  accounts?: ClientPortalAccount[];
  activeOrgId?: number;
  onSelectAccount?: (acct: ClientPortalAccount) => void;
  onSignOut?: () => void;
}> = ({ portalToken = '', clientAuthToken = '', accounts = [], activeOrgId, onSelectAccount, onSignOut }) => {
  const isAuthenticatedMode = Boolean(clientAuthToken);
  const [data, setData] = useState<PortalPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [activePasscode, setActivePasscode] = useState('');
  const [error, setError] = useState('');

  const [activeTab, setActiveTab] = useState<'invoices' | 'quotes' | 'payments' | 'statement'>('invoices');
  const [invSearch, setInvSearch] = useState('');
  const [invFilter, setInvFilter] = useState<'all' | 'unpaid' | 'paid' | 'overdue'>('all');
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<WorkspaceData['payments'][0] | null>(null);
  const [stmtDateFrom, setStmtDateFrom] = useState('');
  const [stmtDateTo, setStmtDateTo] = useState('');
  const [stmtPreset, setStmtPreset] = useState<LedgerPeriodPreset>('all');
  const [exportingStmtPdf, setExportingStmtPdf] = useState(false);
  const [exportingStmtCsv, setExportingStmtCsv] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [commentsByQuote, setCommentsByQuote] = useState<Record<number, string>>({});
  const [busyQuoteId, setBusyQuoteId] = useState<number | null>(null);

  const [payingInvoiceId, setPayingInvoiceId] = useState<number | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutInvoiceId, setCheckoutInvoiceId] = useState<number | null>(null);
  const [sdkModalOpen, setSdkModalOpen] = useState(false);
  const [sdkSession, setSdkSession] = useState<PaymentSdkSession | null>(null);
  const [sdkInvoiceId, setSdkInvoiceId] = useState<number>(0);

  const apiBase = isAuthenticatedMode
    ? '/api/client-portal'
    : `/api/public/portal/${encodeURIComponent(portalToken)}`;

  const loadPortal = useCallback(
    async (codeToUse?: string, opts?: { silent?: boolean }): Promise<PortalPayload | null> => {
      if (opts?.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const headers: Record<string, string> = {};
        if (isAuthenticatedMode) {
          headers['Authorization'] = `Bearer ${clientAuthToken}`;
        } else {
          const effectiveCode = codeToUse !== undefined ? codeToUse : activePasscode;
          if (effectiveCode) headers['x-portal-passcode'] = effectiveCode;
        }

        const endpoint = isAuthenticatedMode ? `${apiBase}/me` : apiBase;
        const resp = await fetch(endpoint, { headers, cache: 'no-store' });
        const payload = (await resp.json()) as Partial<PortalPayload> & {
          error?: string;
          requiresPasscode?: boolean;
        };

        if (resp.status === 401) {
          if (isAuthenticatedMode) {
            toast.error(payload.error || 'Session expired. Please sign in again.');
            onSignOut?.();
            return null;
          }
          if (payload.requiresPasscode) {
            setRequiresPasscode(true);
            if (codeToUse !== undefined) {
              setError(payload.error || 'Incorrect passcode.');
            }
            setData(null);
            return null;
          }
        }
        if (!resp.ok) {
          setRequiresPasscode(false);
          setError(payload.error || 'Customer portal is unavailable.');
          setData(null);
          return null;
        }

        setRequiresPasscode(false);
        if (!isAuthenticatedMode && codeToUse !== undefined) setActivePasscode(codeToUse);
        const typed = payload as PortalPayload;
        setData(typed);
        setLastSyncedAt(new Date());
        return typed;
      } catch {
        setError('Unable to reach server. Please check your connection and retry.');
        return null;
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiBase, isAuthenticatedMode, clientAuthToken, activePasscode, onSignOut],
  );

  useEffect(() => {
    loadPortal();
  }, [portalToken, clientAuthToken]);

  const portalHeaders = (extraJson = false): Record<string, string> => {
    const h: Record<string, string> = {};
    if (extraJson) h['Content-Type'] = 'application/json';
    if (isAuthenticatedMode) {
      h['Authorization'] = `Bearer ${clientAuthToken}`;
    } else if (activePasscode) {
      h['x-portal-passcode'] = activePasscode;
    }
    return h;
  };

  const openInvoicePreview = async (inv: InvoiceRecord, triggerPrint = false) => {
    setPreviewInvoice(inv);
    if (triggerPrint) {
      setTimeout(() => window.print(), 220);
    }
    if (inv.status === 'sent') {
      try {
        await fetch(`${apiBase}/invoices/${inv.id}/view`, {
          method: 'POST',
          headers: portalHeaders(true),
          body: JSON.stringify({}),
        });
        setData((prev) =>
          prev
            ? {
                ...prev,
                invoices: prev.invoices.map((row) =>
                  row.id === inv.id ? { ...row, status: 'viewed' } : row,
                ),
              }
            : prev,
        );
      } catch {
        // Non-blocking view receipt
      }
    }
  };

  const openCheckout = (inv?: InvoiceRecord) => {
    setCheckoutInvoiceId(inv?.id ?? null);
    setCheckoutOpen(true);
  };

  const handleLaunchGateway = async (inv: InvoiceRecord, provider: 'payu' | 'zoho_payments' | 'payglocal') => {
    setPayingInvoiceId(inv.id);
    try {
      const resp = await fetch(`${apiBase}/invoices/${inv.id}/sdk/initiate`, {
        method: 'POST',
        headers: portalHeaders(true),
        body: JSON.stringify({ provider }),
      });
      const sessionData = await resp.json();
      if (!resp.ok) throw new Error(sessionData.error || 'Could not start payment checkout');
      setCheckoutOpen(false);
      setSdkInvoiceId(inv.id);
      setSdkSession(sessionData as PaymentSdkSession);
      setSdkModalOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment error');
    } finally {
      setPayingInvoiceId(null);
    }
  };

  const handleSubmitDirectPayment = async (
    inv: InvoiceRecord,
    mode: 'upi' | 'bank_transfer',
    gatewayRef: string,
  ): Promise<WorkspaceData['payments'][0] | null> => {
    setPayingInvoiceId(inv.id);
    try {
      const resp = await fetch(`${apiBase}/invoices/${inv.id}/pay`, {
        method: 'POST',
        headers: portalHeaders(true),
        body: JSON.stringify({ mode, gatewayRef: gatewayRef || undefined }),
      });
      const resBody = (await resp.json()) as {
        error?: string;
        payment?: WorkspaceData['payments'][0];
      };
      if (!resp.ok) throw new Error(resBody.error || 'Payment verification failed');
      toast.success(`Payment verified for ${inv.invoiceNumber}`);
      setPreviewInvoice(null);
      await loadPortal(undefined, { silent: true });
      return resBody.payment ?? null;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment error');
      return null;
    } finally {
      setPayingInvoiceId(null);
    }
  };

  const respondQuote = async (quoteId: number, action: 'accept' | 'decline' | 'comment') => {
    const commentText = (commentsByQuote[quoteId] ?? '').trim();
    if (action === 'comment' && !commentText) {
      toast.error('Please enter a message before sending.');
      return;
    }
    setBusyQuoteId(quoteId);
    try {
      const resp = await fetch(`${apiBase}/quote/${quoteId}/respond`, {
        method: 'POST',
        headers: portalHeaders(true),
        body: JSON.stringify({
          action: action === 'comment' ? undefined : action,
          comment: commentText,
        }),
      });
      const body = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(body.error || 'Could not update quote');
      toast.success(
        action === 'comment'
          ? 'Comment sent to seller'
          : `Quotation ${action === 'accept' ? 'accepted' : 'declined'}`,
      );
      setCommentsByQuote((prev) => ({ ...prev, [quoteId]: '' }));
      await loadPortal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusyQuoteId(null);
    }
  };

  const invoiceMap = useMemo(() => {
    const map = new Map<number, InvoiceRecord>();
    for (const inv of data?.invoices ?? []) map.set(inv.id, inv);
    return map;
  }, [data?.invoices]);

  const statementData = useMemo(() => {
    if (!data) return null;
    return buildPartyLedgerStatement({
      party: data.party,
      invoices: data.invoices,
      payments: data.payments,
      creditDebitNotes: data.creditDebitNotes,
      dateFrom: stmtDateFrom,
      dateTo: stmtDateTo,
    });
  }, [data, stmtDateFrom, stmtDateTo]);

  const applyPreset = (preset: Exclude<LedgerPeriodPreset, 'custom'>) => {
    const range = getLedgerPresetRange(preset);
    setStmtPreset(preset);
    setStmtDateFrom(range.from);
    setStmtDateTo(range.to);
  };

  const fetchFreshStatement = async () => {
    const fresh = (await loadPortal(undefined, { silent: true })) ?? data;
    if (!fresh) return null;
    return {
      org: fresh.organization,
      statement: buildPartyLedgerStatement({
        party: fresh.party,
        invoices: fresh.invoices,
        payments: fresh.payments,
        creditDebitNotes: fresh.creditDebitNotes,
        dateFrom: stmtDateFrom,
        dateTo: stmtDateTo,
      }),
    };
  };

  const exportStatementCsv = async () => {
    if (!data) return;
    setExportingStmtCsv(true);
    try {
      const live = await fetchFreshStatement();
      if (!live) return;
      const filename = triggerPartyLedgerCsvDownload(live.statement);
      toast.success(`Downloaded live ledger CSV (${filename})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to export CSV ledger');
    } finally {
      setExportingStmtCsv(false);
    }
  };

  const exportStatementPdf = async () => {
    if (!data) return;
    setExportingStmtPdf(true);
    try {
      const live = await fetchFreshStatement();
      if (!live) return;
      const filename = await downloadPartyLedgerPdf(live.org, live.statement);
      toast.success(`Downloaded live ledger PDF (${filename})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to export PDF statement');
    } finally {
      setExportingStmtPdf(false);
    }
  };

  if (requiresPasscode) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <Card className="w-full max-w-sm p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold text-slate-900 dark:text-white">Protected Customer Portal</h1>
              <p className="text-xs text-slate-500">Enter your access PIN to view invoices &amp; statements.</p>
            </div>
          </div>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadPortal(passcodeInput);
            }}
            className="space-y-3"
          >
            <Input
              type="password"
              autoFocus
              required
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="Enter portal PIN / passcode"
            />
            <Button type="submit" className="w-full" disabled={loading || !passcodeInput.trim()}>
              {loading ? 'Verifying...' : 'Unlock Customer Portal'}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-slate-50 py-8 px-4 dark:bg-slate-950">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse dark:border-slate-800 dark:bg-slate-900" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((k) => (
              <div key={k} className="h-20 rounded-xl border border-slate-200 bg-white animate-pulse dark:border-slate-800 dark:bg-slate-900" />
            ))}
          </div>
          <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse dark:border-slate-800 dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <Card className="max-w-md p-6 text-center space-y-3">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">Portal Unavailable</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{error || 'This customer portal link could not be loaded.'}</p>
        </Card>
      </div>
    );
  }

  const activeInvoices = data.invoices.filter((i) => i.status !== 'void');
  const totalBilled = activeInvoices.reduce((s, i) => s + i.grandTotal, 0);
  const totalPaid = data.payments
    .filter((p) => p.status === 'completed')
    .reduce((s, p) => s + p.amount, 0);
  const totalOutstanding = activeInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const unpaidInvoices = activeInvoices
    .filter((i) => i.balanceDue > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const openQuotesCount = data.quotes.filter((q) => q.status === 'sent').length;

  const filteredInvoices = data.invoices.filter((inv) => {
    if (invFilter === 'unpaid' && !(inv.balanceDue > 0 && inv.status !== 'void')) return false;
    if (invFilter === 'paid' && inv.status !== 'paid') return false;
    if (invFilter === 'overdue' && inv.status !== 'overdue') return false;
    const q = invSearch.trim().toLowerCase();
    if (!q) return true;
    return inv.invoiceNumber.toLowerCase().includes(q) || inv.issueDate.includes(q);
  });

  const completedPayments = data.payments.filter((p) => p.status === 'completed');
  const totalTdsDeducted = completedPayments.reduce((s, p) => s + (p.tdsDeducted || 0), 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Portal Header */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 no-print">
        <div className="mx-auto max-w-6xl px-4 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {data.organization.logoUrl ? (
              <img
                src={data.organization.logoUrl}
                alt={data.organization.name}
                className="h-10 w-10 rounded-lg border border-slate-200 object-contain bg-white p-1 dark:border-slate-700"
              />
            ) : (
              <div
                className="flex h-10 w-10 items-center justify-center rounded-lg text-sm font-bold text-white"
                style={{ backgroundColor: data.organization.brandColor || '#4F46E5' }}
              >
                {data.organization.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {data.organization.name} · GSTIN {data.organization.gstin || 'Unregistered'}
              </div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {data.party.companyName || data.party.name}
              </h1>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                GSTIN: {data.party.gstin || 'Unregistered'}
                {data.party.email ? ` · ${data.party.email}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {accounts.length > 1 && onSelectAccount && (
              <Select
                value={String(activeOrgId ?? data.organization.id)}
                onChange={(e) => {
                  const chosen = accounts.find((a) => String(a.orgId) === e.target.value);
                  if (chosen) onSelectAccount(chosen);
                }}
                className="h-8 text-xs w-48"
                aria-label="Switch supplier business"
              >
                {accounts.map((acct) => (
                  <option key={`${acct.orgId}-${acct.partyId}`} value={String(acct.orgId)}>
                    {acct.orgName}
                  </option>
                ))}
              </Select>
            )}
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Balance Due</div>
              <div className="font-mono tabular-nums text-xl font-bold text-indigo-600 dark:text-indigo-400">
                {formatINR(totalOutstanding)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {totalOutstanding > 0 && unpaidInvoices.length > 0 && (
                <Button size="sm" onClick={() => openCheckout(unpaidInvoices[0])}>
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Pay Balance</span>
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={exportingStmtPdf}
                onClick={() => void exportStatementPdf()}
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>{exportingStmtPdf ? 'Exporting...' : 'Download Ledger'}</span>
              </Button>
            </div>
            {onSignOut && (
              <Button size="sm" variant="ghost" onClick={onSignOut}>
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 space-y-5">
        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 no-print">
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Invoiced</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
              {formatINR(totalBilled)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {activeInvoices.length} issued {activeInvoices.length === 1 ? 'invoice' : 'invoices'}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Paid</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatINR(totalPaid)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {completedPayments.length} settled {completedPayments.length === 1 ? 'payment' : 'payments'}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding Due</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-indigo-600 dark:text-indigo-400">
              {formatINR(totalOutstanding)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Net {data.party.paymentTermsDays}d payment terms
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Quotes &amp; Proforma</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
              {openQuotesCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              awaiting response · {data.quotes.length} total
            </div>
          </Card>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'invoices', label: `Invoices (${data.invoices.length})`, icon: FileText },
                { id: 'quotes', label: `Quotes (${data.quotes.length})`, icon: MessageSquare },
                { id: 'payments', label: `Payment History (${data.payments.length})`, icon: Receipt },
                { id: 'statement', label: 'Account Statement', icon: CreditCard },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* INVOICES TAB */}
        {activeTab === 'invoices' && (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(['all', 'unpaid', 'paid', 'overdue'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setInvFilter(f)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize whitespace-nowrap cursor-pointer ${
                      invFilter === f
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  placeholder="Search invoice # or date..."
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  className="pl-8 h-8 text-xs"
                />
              </div>
            </div>

            {filteredInvoices.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No invoices match the selected filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className={TABLE_HEAD_ROW}>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Invoice #</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Issue Date</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Due Date</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Status</th>
                      <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Amount</th>
                      <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Balance Due</th>
                      <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY}>
                    {filteredInvoices.map((inv) => (
                      <tr key={inv.id} className={TABLE_ROW}>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openInvoicePreview(inv)}
                            className="font-mono text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                          >
                            {inv.invoiceNumber}
                          </button>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {inv.placeOfSupplyCode === data.organization.stateCode ? 'Intra-state' : 'Inter-state'} · {inv.currency}
                          </div>
                        </td>
                        <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{inv.issueDate}</td>
                        <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{inv.dueDate}</td>
                        <td className="px-5 py-3 whitespace-nowrap"><StatusLabel status={inv.status} /></td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatINR(inv.grandTotal, inv.currency)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatINR(inv.balanceDue, inv.currency)}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button size="sm" variant="outline" onClick={() => openInvoicePreview(inv)}>
                              <Eye className="h-3.5 w-3.5" />
                              <span>View</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openInvoicePreview(inv, true)}
                              title="Download / Print Tax Invoice PDF"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>PDF</span>
                            </Button>
                            {inv.balanceDue > 0 && inv.status !== 'void' && (
                              <Button
                                size="sm"
                                disabled={payingInvoiceId === inv.id}
                                onClick={() => openCheckout(inv)}
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                <span>Pay Now</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {/* QUOTES TAB */}
        {activeTab === 'quotes' && (
          <div className="space-y-4">
            {data.quotes.length === 0 ? (
              <Card className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No estimates or proforma invoices have been shared with you yet.
              </Card>
            ) : (
              data.quotes.map((q) => {
                const draftComment = commentsByQuote[q.id] ?? '';
                const lineItems = Array.isArray(q.items) ? q.items : [];
                return (
                  <Card key={q.id} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-sm font-bold text-indigo-600 dark:text-indigo-400">
                            {q.quoteNumber}
                          </span>
                          <StatusLabel status={q.status} />
                          <span className="text-xs capitalize text-slate-500 dark:text-slate-400">{q.kind}</span>
                        </div>
                        <div className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                          Issued: {q.issueDate} · Valid until: {q.expiryDate}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Quoted Total (incl. GST)</div>
                        <div className="font-mono tabular-nums text-lg font-bold text-slate-900 dark:text-white">
                          {formatINR(q.grandTotal)}
                        </div>
                      </div>
                    </div>

                    {lineItems.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-slate-100 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-100 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                              <th className="px-3 py-2 font-medium">Description</th>
                              <th className="px-3 py-2 font-medium">HSN/SAC</th>
                              <th className="px-3 py-2 font-medium text-right">Qty</th>
                              <th className="px-3 py-2 font-medium text-right">Rate</th>
                              <th className="px-3 py-2 font-medium text-right">GST</th>
                              <th className="px-3 py-2 font-medium text-right">Line Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {lineItems.map((it, idx) => {
                              const qty = Number(it['quantity'] ?? 1);
                              const rate = Number(it['unitPrice'] ?? 0);
                              const gstRate = Number(it['gstRate'] ?? 18);
                              const rowTotal = Number(it['lineTotal'] ?? qty * rate * (1 + gstRate / 100));
                              return (
                                <tr key={idx}>
                                  <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                                    {String(it['name'] ?? 'Item')}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-slate-500">{String(it['hsnSac'] ?? '—')}</td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums">{qty}</td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(rate)}</td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums">{gstRate}%</td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">{formatINR(rowTotal)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {q.notes && (
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-medium text-slate-500">Notes:</span> {q.notes}
                      </div>
                    )}

                    {q.portalComments.length > 0 && (
                      <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="text-xs font-medium text-slate-500">Discussion</div>
                        {q.portalComments.map((c, idx) => (
                          <div key={idx} className="text-xs text-slate-700 dark:text-slate-300">
                            <span className="font-semibold">{c.author}</span>{' '}
                            <span className="font-mono text-[11px] text-slate-400">
                              ({c.createdAt.slice(0, 10)})
                            </span>
                            : {c.text}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="flex flex-1 min-w-[220px] items-center gap-2">
                        <Input
                          value={draftComment}
                          onChange={(e) => setCommentsByQuote((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder="Add a question or approval note..."
                          className="h-8 text-xs"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyQuoteId === q.id || !draftComment.trim()}
                          onClick={() => respondQuote(q.id, 'comment')}
                        >
                          Send Note
                        </Button>
                      </div>
                      {q.status === 'sent' && (
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            disabled={busyQuoteId === q.id}
                            onClick={() => respondQuote(q.id, 'accept')}
                          >
                            Accept Quote
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyQuoteId === q.id}
                            onClick={() => respondQuote(q.id, 'decline')}
                          >
                            Decline
                          </Button>
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        )}

        {/* PAYMENT HISTORY TAB */}
        {activeTab === 'payments' && (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <div>
                <h2 className="font-display text-sm font-semibold">Payment History &amp; Receipts</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Total Paid: <span className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatINR(totalPaid)}</span>
                  {totalTdsDeducted > 0 && ` · TDS Deducted: ${formatINR(totalTdsDeducted)}`}
                </p>
              </div>
            </div>

            {data.payments.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No payment transactions recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className={TABLE_HEAD_ROW}>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Payment #</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Date</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Invoice #</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Mode</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Reference</th>
                      <th className="px-5 py-3 font-medium whitespace-nowrap">Status</th>
                      <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Amount</th>
                      <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY}>
                    {data.payments.map((pay) => {
                      const linkedInv = pay.invoiceId ? invoiceMap.get(pay.invoiceId) : undefined;
                      return (
                        <tr key={pay.id} className={TABLE_ROW}>
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                            {pay.paymentNumber}
                          </td>
                          <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {pay.paymentDate}
                          </td>
                          <td className="px-5 py-3 font-mono text-xs whitespace-nowrap">
                            {linkedInv ? linkedInv.invoiceNumber : 'On-Account'}
                          </td>
                          <td className="px-5 py-3 text-xs uppercase text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {pay.mode.replace('_', ' ')}
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {pay.reference || '—'}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap"><StatusLabel status={pay.status} /></td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            {formatINR(pay.amount)}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <Button size="sm" variant="outline" onClick={() => setReceiptPayment(pay)}>
                              <Receipt className="h-3.5 w-3.5" />
                              <span>Receipt</span>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {/* ACCOUNT STATEMENT TAB */}
        {activeTab === 'statement' && statementData && (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-sm font-semibold">Real-Time Account Ledger</h2>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Live · {formatLedgerTimestamp(lastSyncedAt)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chronological ledger auto-synced with invoices, credit/debit notes, and settled payments. Downloads always fetch the latest data.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={refreshing}
                  onClick={() => void loadPortal(undefined, { silent: true })}
                  title="Sync latest transactions"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
                </Button>
                <Button size="sm" variant="outline" disabled={exportingStmtCsv} onClick={() => void exportStatementCsv()}>
                  <Download className="h-3.5 w-3.5" />
                  <span>{exportingStmtCsv ? 'Exporting...' : 'CSV Ledger'}</span>
                </Button>
                <Button size="sm" disabled={exportingStmtPdf} onClick={() => void exportStatementPdf()}>
                  <FileDown className="h-3.5 w-3.5" />
                  <span>{exportingStmtPdf ? 'Generating...' : 'PDF Ledger'}</span>
                </Button>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </Button>
              </div>
            </div>

            {/* Period Presets & Date Range */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/50 no-print">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All Time' },
                    { id: 'fy', label: 'This FY' },
                    { id: 'month', label: 'This Month' },
                    { id: '30d', label: 'Last 30d' },
                    { id: '90d', label: 'Last 90d' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      stmtPreset === p.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  value={stmtDateFrom}
                  onChange={(e) => {
                    setStmtPreset('custom');
                    setStmtDateFrom(e.target.value);
                  }}
                  className="h-8 w-36 text-xs"
                  aria-label="Statement start date"
                />
                <span className="text-xs text-slate-400">to</span>
                <Input
                  type="date"
                  value={stmtDateTo}
                  onChange={(e) => {
                    setStmtPreset('custom');
                    setStmtDateTo(e.target.value);
                  }}
                  className="h-8 w-36 text-xs"
                  aria-label="Statement end date"
                />
              </div>
            </div>

            {/* Live Ledger Totals Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 border-b border-slate-100 dark:divide-slate-800 dark:border-slate-800">
              <div className="px-5 py-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Opening Balance</div>
                <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
                  {formatINR(Math.abs(statementData.openingBalance))}{' '}
                  {statementData.openingBalance > 0 ? 'Dr' : statementData.openingBalance < 0 ? 'Cr' : ''}
                </div>
              </div>
              <div className="px-5 py-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Debits (Billed)</div>
                <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
                  {formatINR(statementData.totalDebits)}
                </div>
              </div>
              <div className="px-5 py-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Total Credits (Paid)</div>
                <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  {formatINR(statementData.totalCredits)}
                </div>
              </div>
              <div className="px-5 py-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">Closing Balance</div>
                <div className="mt-0.5 font-mono tabular-nums text-sm font-bold text-indigo-600 dark:text-indigo-400">
                  {formatINR(Math.abs(statementData.closingBalance))}{' '}
                  {statementData.closingBalance > 0 ? 'Dr' : statementData.closingBalance < 0 ? 'Cr' : ''}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-5 py-3 font-medium whitespace-nowrap">Date</th>
                    <th className="px-5 py-3 font-medium whitespace-nowrap">Type</th>
                    <th className="px-5 py-3 font-medium whitespace-nowrap">Particulars</th>
                    <th className="px-5 py-3 font-medium whitespace-nowrap">Reference</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Debit (Billed)</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Credit (Settled)</th>
                    <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Running Balance</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY}>
                  {statementData.rows.map((row) => (
                    <tr key={row.id} className={TABLE_ROW}>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{row.date}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{row.typeLabel}</td>
                      <td className="px-5 py-3 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">{row.particulars}</td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{row.reference}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        {row.debit > 0 ? formatINR(row.debit) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-xs text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {row.credit > 0 ? formatINR(row.credit) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                        {formatINR(Math.abs(row.balance))} {row.balance > 0 ? 'Dr' : row.balance < 0 ? 'Cr' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {data.organization.showPlatformBranding && (
          <div className="pt-4 pb-2 text-center text-[11px] text-slate-400 dark:text-slate-500 no-print">
            Customer portal powered by{' '}
            <a
              href="/?utm_source=customer_portal"
              className="font-semibold text-slate-600 hover:text-indigo-600 hover:underline dark:text-slate-300 dark:hover:text-indigo-400"
            >
              VyaparFlow
            </a>
          </div>
        )}
      </main>

      {/* Invoice Full Preview & Payment Modal */}
      <Modal
        open={Boolean(previewInvoice)}
        onOpenChange={(o) => !o && setPreviewInvoice(null)}
        title={previewInvoice ? `GST Invoice ${previewInvoice.invoiceNumber}` : 'Invoice Preview'}
        maxWidth="max-w-4xl"
      >
        {previewInvoice && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800 no-print">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Status: <StatusLabel status={previewInvoice.status} /> · Balance:{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatINR(previewInvoice.balanceDue, previewInvoice.currency)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / Save PDF</span>
                </Button>
                {previewInvoice.balanceDue > 0 && previewInvoice.status !== 'void' && (
                  <Button
                    size="sm"
                    onClick={() => {
                      const inv = previewInvoice;
                      setPreviewInvoice(null);
                      openCheckout(inv);
                    }}
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Proceed to Checkout</span>
                  </Button>
                )}
              </div>
            </div>

            {previewInvoice.balanceDue > 0 && previewInvoice.status !== 'void' && (
              <SellerBankUpiCard
                org={data.organization}
                amount={previewInvoice.balanceDue}
                invoiceNumber={previewInvoice.invoiceNumber}
              />
            )}

            <InvoicePreviewSheet
              org={data.organization}
              party={data.party}
              doc={{
                invoiceNumber: previewInvoice.invoiceNumber,
                issueDate: previewInvoice.issueDate,
                dueDate: previewInvoice.dueDate,
                currency: previewInvoice.currency,
                placeOfSupplyCode: previewInvoice.placeOfSupplyCode,
                supplyType: previewInvoice.supplyType,
                pricingMode: previewInvoice.pricingMode,
                isRcm: previewInvoice.isRcm,
                isComposition: previewInvoice.isComposition,
                billDiscountType: previewInvoice.billDiscountType,
                billDiscountValue: previewInvoice.billDiscountValue,
                shippingCharges: previewInvoice.shippingCharges,
                shippingGstRate: previewInvoice.shippingGstRate,
                adjustment: previewInvoice.adjustment,
                tdsRate: previewInvoice.tdsRate,
                tcsRate: previewInvoice.tcsRate,
                notes: previewInvoice.notes,
                terms: previewInvoice.terms,
                templateId: previewInvoice.templateId,
                balanceDue: previewInvoice.balanceDue,
                eInvoice: previewInvoice.eInvoice,
                eWayBill: previewInvoice.eWayBill,
                items: previewInvoice.items,
              }}
            />
          </div>
        )}
      </Modal>

      {/* Payment Receipt Modal */}
      <Modal
        open={Boolean(receiptPayment)}
        onOpenChange={(o) => !o && setReceiptPayment(null)}
        title={receiptPayment ? `Payment Receipt — ${receiptPayment.paymentNumber}` : 'Payment Receipt'}
        maxWidth="max-w-lg"
      >
        {receiptPayment && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 p-5 space-y-4 dark:border-slate-800">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <div className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {data.organization.name}
                  </div>
                  <div className="font-mono text-xs text-slate-500 dark:text-slate-400">GSTIN: {data.organization.gstin || '—'}</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Payment Receipt</div>
                  <div className="font-mono text-xs text-slate-500 dark:text-slate-400">{receiptPayment.paymentNumber}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Received From</div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {data.party.companyName || data.party.name}
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-slate-500 dark:text-slate-400">Payment Date</div>
                  <div className="font-mono font-semibold tabular-nums">{receiptPayment.paymentDate}</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Payment Mode</div>
                  <div className="uppercase font-medium">{receiptPayment.mode.replace('_', ' ')}</div>
                </div>
                <div className="sm:text-right">
                  <div className="text-slate-500 dark:text-slate-400">Reference / TXN ID</div>
                  <div className="font-mono">{receiptPayment.reference || '—'}</div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Applied Against</div>
                  <div className="font-mono">
                    {receiptPayment.invoiceId
                      ? invoiceMap.get(receiptPayment.invoiceId)?.invoiceNumber || `#${receiptPayment.invoiceId}`
                      : 'On-Account'}
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-slate-500 dark:text-slate-400">TDS Deducted</div>
                  <div className="font-mono tabular-nums">{formatINR(receiptPayment.tdsDeducted || 0)}</div>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60 flex items-center justify-between">
                <div>
                  <div className="text-[11px] uppercase text-slate-500 dark:text-slate-400">Amount Received</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{amountInWordsINR(receiptPayment.amount)}</div>
                </div>
                <div className="font-mono tabular-nums text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  {formatINR(receiptPayment.amount)}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <Button variant="outline" onClick={() => setReceiptPayment(null)}>
                Close
              </Button>
              <Button onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                <span>Print Receipt</span>
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Streamlined Checkout Screen */}
      <PortalCheckoutModal
        open={checkoutOpen}
        onOpenChange={setCheckoutOpen}
        org={data.organization}
        unpaidInvoices={unpaidInvoices}
        initialInvoiceId={checkoutInvoiceId}
        onSubmitDirectPayment={handleSubmitDirectPayment}
        onLaunchGateway={handleLaunchGateway}
        onOpenInvoicePreview={(inv) => void openInvoicePreview(inv)}
        onViewReceipt={(pay) => setReceiptPayment(pay)}
        onDownloadLedgerPdf={exportStatementPdf}
        busyInvoiceId={payingInvoiceId}
        exportingLedgerPdf={exportingStmtPdf}
      />

      {/* PayU / Zoho Payments Checkout Modal */}
      <PaymentSdkCheckoutModal
        open={sdkModalOpen}
        onOpenChange={setSdkModalOpen}
        session={sdkSession}
        invoiceId={sdkInvoiceId}
        clientAuthToken={isAuthenticatedMode ? clientAuthToken : undefined}
        publicPortalToken={!isAuthenticatedMode ? portalToken : undefined}
        publicPasscode={!isAuthenticatedMode ? activePasscode : undefined}
        onSuccess={() => {
          setPreviewInvoice(null);
          void loadPortal(undefined, { silent: true });
        }}
      />
    </div>
  );
};

export const PublicCustomerPortal: React.FC<{ portalToken: string }> = ({ portalToken }) => {
  return <CustomerPortalWorkspace portalToken={portalToken} />;
};

export const ClientLoginPortal: React.FC<{ onBackToLanding: () => void }> = ({ onBackToLanding }) => {
  const [loginMode, setLoginMode] = useState<'credentials' | 'token'>('credentials');
  const [identifier, setIdentifier] = useState('');
  const [passcode, setPasscode] = useState('');
  const [directToken, setDirectToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Held strictly in React state memory (never localStorage or sessionStorage)
  const [accounts, setAccounts] = useState<ClientPortalAccount[]>([]);
  const [activeAccount, setActiveAccount] = useState<ClientPortalAccount | null>(null);
  const [resolvedDirectToken, setResolvedDirectToken] = useState('');

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const resp = await fetch('/api/client-portal/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          passcode,
        }),
      });
      const body = (await resp.json()) as {
        token?: string;
        accounts?: ClientPortalAccount[];
        error?: string;
      };
      if (!resp.ok || !body.token || !body.accounts?.length) {
        throw new Error(body.error || 'Unable to verify client credentials');
      }
      setAccounts(body.accounts);
      setActiveAccount(body.accounts[0]!);
      toast.success(`Signed in as ${body.accounts[0]!.partyName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDirectTokenOpen = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = directToken.trim();
    if (!cleaned) return;
    const match = cleaned.match(/[?&]portal=([^&]+)/);
    const extracted = match?.[1] ? decodeURIComponent(match[1]) : cleaned;
    setResolvedDirectToken(extracted);
  };

  if (activeAccount) {
    return (
      <CustomerPortalWorkspace
        clientAuthToken={activeAccount.token}
        accounts={accounts}
        activeOrgId={activeAccount.orgId}
        onSelectAccount={(acct) => setActiveAccount(acct)}
        onSignOut={() => {
          setActiveAccount(null);
          setAccounts([]);
          setPasscode('');
        }}
      />
    );
  }

  if (resolvedDirectToken) {
    return (
      <div>
        <div className="border-b border-slate-200 bg-white px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900 no-print">
          <div className="mx-auto flex max-w-6xl items-center justify-between">
            <button
              type="button"
              onClick={() => setResolvedDirectToken('')}
              className="inline-flex items-center gap-1.5 font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Client Portal Sign In</span>
            </button>
          </div>
        </div>
        <CustomerPortalWorkspace portalToken={resolvedDirectToken} />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onBackToLanding();
            }}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              VF
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              VyaparFlow
            </span>
          </a>

          <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <span className="text-slate-900 dark:text-white whitespace-nowrap shrink-0">Client Portal</span>
            <button
              type="button"
              onClick={onBackToLanding}
              className="hover:text-slate-950 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Pricing &amp; Overview
            </button>
          </nav>

          <div className="shrink-0">
            <Button size="sm" variant="outline" onClick={onBackToLanding} className="whitespace-nowrap">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Business Workspace</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="mx-auto grid w-full max-w-5xl grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-7 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <div className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                Customer Self-Service · GST Ready
              </div>
              <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                Access your GST invoices, account statements, and online payments.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Sign in with the email address or GSTIN registered with your supplier and the Portal PIN shared on your billing invite.
              </p>

              <div className="mt-7 divide-y divide-slate-100 border-t border-b border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                <div className="flex items-start gap-3 py-3.5">
                  <FileText className="mt-0.5 h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      GST Tax Invoices &amp; PDF Downloads
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Inspect HSN/SAC tax splits, IRN QR codes, and print or save official tax invoices.
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3 py-3.5">
                  <CreditCard className="mt-0.5 h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      Direct Online Payments
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Settle open balances immediately via your supplier&rsquo;s Bank Transfer details or UPI QR with auto-receipts.
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-3 py-3.5">
                  <Receipt className="mt-0.5 h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      Live Account Ledger &amp; Statements
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Reconcile opening balances, credit/debit notes, TDS deductions, and export CSV statements.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>PIN-verified sessions · Rate-limited login · Read-isolated per client account</span>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-7 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Client Portal Sign In
                </h2>
                <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('credentials');
                      setError('');
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                      loginMode === 'credentials'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    Email &amp; PIN
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMode('token');
                      setError('');
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                      loginMode === 'token'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    Portal Link
                  </button>
                </div>
              </div>

              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {loginMode === 'credentials'
                  ? 'Enter your customer Email ID (or GSTIN) and your Portal PIN.'
                  : 'Paste the full portal URL or portal token sent by your supplier.'}
              </p>

              {error && (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                  {error}
                </div>
              )}

              {loginMode === 'credentials' ? (
                <form onSubmit={handleCredentialLogin} className="mt-5 space-y-4">
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Customer Email or GSTIN
                    </label>
                    <div className="relative mt-1.5">
                      <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <Input
                        required
                        autoFocus
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="finance@company.in or 29AADCA9012K1Z5"
                        className="pl-9"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Client Portal PIN / Passcode
                    </label>
                    <div className="relative mt-1.5">
                      <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <Input
                        type="password"
                        required
                        minLength={4}
                        value={passcode}
                        onChange={(e) => setPasscode(e.target.value)}
                        placeholder="Minimum 4 characters"
                        className="pl-9"
                      />
                    </div>
                  </div>

                  <Button type="submit" size="lg" className="w-full" disabled={busy}>
                    {busy ? 'Verifying Access...' : 'Sign In to Client Portal'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleDirectTokenOpen} className="mt-5 space-y-4">
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Portal URL or Token
                    </label>
                    <div className="relative mt-1.5">
                      <Building2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <Input
                        required
                        value={directToken}
                        onChange={(e) => setDirectToken(e.target.value)}
                        placeholder="portal-aether-... or full https://.../?portal=..."
                        className="pl-9 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <Button type="submit" size="lg" className="w-full">
                    Open Direct Portal
                  </Button>
                </form>
              )}
            </div>

            <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400 space-y-1">
              <div className="font-medium text-slate-700 dark:text-slate-300">Need Portal PIN access?</div>
              <p>
                Suppliers manage customer PINs inside <span className="font-medium">Customers &amp; Vendors → Portal</span>. Once enabled, you can sign in here or click any direct link in your invoice emails.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export const PublicStorefront: React.FC<{ slug: string }> = ({ slug }) => {
  const [store, setStore] = useState<{ organization: Partial<Organization>; items: WorkspaceData['items'] } | null>(null);
  const [cart, setCart] = useState<Array<{ item: WorkspaceData['items'][0]; qty: number }>>([]);
  const [buyer, setBuyer] = useState({ name: '', phone: '', email: '', gstin: '', address: '' });
  const [submittedOrder, setSubmittedOrder] = useState<string>('');

  useEffect(() => {
    fetch(`/api/public/store/${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then(setStore)
      .catch(() => {});
  }, [slug]);

  const placeOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await fetch(`/api/public/store/${encodeURIComponent(slug)}/order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: buyer.name,
        customerPhone: buyer.phone,
        customerEmail: buyer.email,
        customerGstin: buyer.gstin,
        shippingAddress: buyer.address,
        items: cart.map((c) => ({ itemId: c.item.id, qty: c.qty })),
      }),
    });
    if (!resp.ok) {
      toast.error('Please fill required fields');
      return;
    }
    const order = await resp.json();
    setSubmittedOrder(order.orderNumber);
    setCart([]);
  };

  if (!store) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400">Loading catalog...</div>;
  }

  const cartTotal = cart.reduce((s, c) => s + c.qty * c.item.salePrice * (1 + c.item.gstRate / 100), 0);

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        <Card className="p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {store.organization.logoUrl && (
              <img src={store.organization.logoUrl} alt="" className="h-12 w-12 rounded-xl object-contain border border-slate-200 p-1 bg-white dark:border-slate-700" />
            )}
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">{store.organization.name} — Online Catalog</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">GSTIN: {store.organization.gstin} · {store.organization.city}</p>
            </div>
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-indigo-600 dark:text-indigo-400">
            Cart ({cart.reduce((s, c) => s + c.qty, 0)}) · {formatINR(cartTotal)}
          </div>
        </Card>

        {submittedOrder && (
          <Card className="p-6 border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <div className="font-display font-bold">Order {submittedOrder} Received!</div>
            <p className="text-sm mt-1">The seller has received your order and will issue your GST tax invoice shortly.</p>
          </Card>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {store.items.map((item) => (
              <Card key={item.id} className="overflow-hidden flex flex-col justify-between">
                {item.imageUrl ? (
                  <img src={item.imageUrl} alt={item.name} referrerPolicy="no-referrer" className="h-44 w-full object-cover" />
                ) : (
                  <div className="h-44 w-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                    <ShoppingBag className="h-10 w-10" />
                  </div>
                )}
                <div className="p-4 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="font-display font-semibold text-slate-900 dark:text-white">{item.name}</div>
                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-1">HSN {item.hsnSac} · GST {item.gstRate}%</div>
                  </div>
                  <div className="mt-4 flex items-center justify-between tabular-nums">
                    <span className="font-mono text-base font-bold text-slate-900 dark:text-white">{formatINR(item.salePrice)}</span>
                    <Button
                      size="sm"
                      onClick={() =>
                        setCart((prev) => {
                          const found = prev.find((x) => x.item.id === item.id);
                          return found
                            ? prev.map((x) => (x.item.id === item.id ? { ...x, qty: x.qty + 1 } : x))
                            : [...prev, { item, qty: 1 }];
                        })
                      }
                    >
                      Add to Order
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <Card className="lg:col-span-4 p-5 space-y-4">
            <h2 className="font-display text-base font-semibold">Order Summary &amp; Checkout</h2>
            {cart.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Add products from the catalog to place an order.</p>
            ) : (
              <form onSubmit={placeOrder} className="space-y-3">
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {cart.map((c) => (
                    <div key={c.item.id} className="flex justify-between py-1.5">
                      <span>{c.item.name} x{c.qty}</span>
                      <span className="font-mono tabular-nums">{formatINR(c.qty * c.item.salePrice)}</span>
                    </div>
                  ))}
                </div>
                <div className="font-mono text-sm font-bold tabular-nums flex justify-between border-t border-slate-100 dark:border-slate-800 pt-2">
                  <span>Est. Total (incl. GST)</span>
                  <span>{formatINR(cartTotal)}</span>
                </div>
                <Input required placeholder="Your Name / Company" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />
                <Input required placeholder="Phone Number" value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} />
                <Input type="email" placeholder="Email (for GST Invoice)" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} />
                <Input placeholder="GSTIN (Optional)" value={buyer.gstin} onChange={(e) => setBuyer({ ...buyer, gstin: e.target.value.toUpperCase() })} className="font-mono" />
                <Input required placeholder="Delivery Address" value={buyer.address} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} />
                <Button type="submit" className="w-full">Submit Order</Button>
              </form>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
