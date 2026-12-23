import { CheckCircle2, CreditCard, ExternalLink, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import { Button, Modal } from './ui/primitives.tsx';

export interface PayuCheckoutSession {
  provider: 'payu';
  mode: 'sandbox' | 'live';
  isConfigured: boolean;
  actionUrl: string;
  invoiceNumber: string;
  fields: {
    key: string;
    txnid: string;
    amount: string;
    productinfo: string;
    firstname: string;
    email: string;
    phone: string;
    surl: string;
    furl: string;
    udf1?: string;
    udf2?: string;
    udf3?: string;
    udf4?: string;
    udf5?: string;
    hash: string;
  };
}

export interface ZohoPaymentSession {
  provider: 'zoho_payments';
  mode: 'sandbox' | 'live';
  isConfigured: boolean;
  accountId: string;
  sessionId: string;
  widgetScriptUrl: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  description: string;
}

export interface PayglocalCheckoutSession {
  provider: 'payglocal';
  mode: 'sandbox' | 'live';
  isConfigured: boolean;
  merchantId: string;
  merchantTxnId: string;
  gid: string;
  redirectUrl: string;
  statusUrl: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  description: string;
}

export type PaymentSdkSession =
  | PayuCheckoutSession
  | ZohoPaymentSession
  | PayglocalCheckoutSession;

export type InstantPaymentProvider = PaymentSdkSession['provider'];

declare global {
  interface Window {
    ZPayments?: new (config: { account_id: string; domain: string; otherOptions?: Record<string, unknown> }) => {
      requestPaymentMethod: (options: {
        amount: string;
        currency_code: string;
        payments_session_id: string;
        description: string;
        invoice_number: string;
        business?: string;
      }) => Promise<{ payment_id?: string }>;
      close?: () => void;
    };
  }
}

const PROVIDER_LABELS: Record<InstantPaymentProvider, string> = {
  payu: 'PayU India',
  zoho_payments: 'Zoho Payments',
  payglocal: 'PayGlocal',
};

const PROVIDER_SHORT_LABELS: Record<InstantPaymentProvider, string> = {
  payu: 'PayU',
  zoho_payments: 'Zoho',
  payglocal: 'PayGlocal',
};

function loadExternalScript(src: string, checkReady: () => boolean, errorMsg: string): Promise<void> {
  if (checkReady()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(errorMsg)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(errorMsg));
    document.body.appendChild(script);
  });
}

function isSafeHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const PaymentSdkCheckoutModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: PaymentSdkSession | null;
  orgId?: number;
  invoiceId: number;
  publicShareToken?: string;
  publicPortalToken?: string;
  publicPasscode?: string;
  clientAuthToken?: string;
  onSuccess: () => void;
}> = ({
  open,
  onOpenChange,
  session,
  orgId,
  invoiceId,
  publicShareToken,
  publicPortalToken,
  publicPasscode,
  clientAuthToken,
  onSuccess,
}) => {
  const [method, setMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');
  const [processing, setProcessing] = useState(false);

  if (!session) return null;

  const isPayu = session.provider === 'payu';
  const isZoho = session.provider === 'zoho_payments';
  const isPayglocal = session.provider === 'payglocal';

  const amountNum = isPayu ? Number(session.fields.amount) : session.amount;
  const currency = isPayu ? 'INR' : session.currency || 'INR';
  const providerLabel = PROVIDER_LABELS[session.provider];
  const providerShort = PROVIDER_SHORT_LABELS[session.provider];

  const referenceLabel = isPayu
    ? `TXN: ${session.fields.txnid}`
    : isZoho
      ? `SESSION: ${session.sessionId.slice(0, 18)}`
      : `GID: ${session.gid.slice(0, 18)}`;

  const completeSdkPayment = async (gatewayRef?: string) => {
    setProcessing(true);
    try {
      const ref =
        gatewayRef ||
        (isPayu
          ? session.fields.txnid
          : isZoho
            ? `${session.sessionId}_${method.toUpperCase()}`
            : `${session.gid}_${method.toUpperCase()}`);

      if (clientAuthToken) {
        const resp = await fetch(`/api/client-portal/invoices/${invoiceId}/pay`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${clientAuthToken}`,
          },
          body: JSON.stringify({
            mode: session.provider,
            gatewayRef: ref,
          }),
        });
        if (!resp.ok) {
          const d = (await resp.json()) as { error?: string };
          throw new Error(d.error || 'Payment verification failed');
        }
      } else if (publicPortalToken) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (publicPasscode) headers['x-portal-passcode'] = publicPasscode;
        const resp = await fetch(
          `/api/public/portal/${encodeURIComponent(publicPortalToken)}/invoices/${invoiceId}/pay`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              mode: session.provider,
              gatewayRef: ref,
            }),
          },
        );
        if (!resp.ok) {
          const d = (await resp.json()) as { error?: string };
          throw new Error(d.error || 'Payment verification failed');
        }
      } else if (publicShareToken) {
        const resp = await fetch(`/api/public/share/${encodeURIComponent(publicShareToken)}/pay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: session.provider,
            passcode: publicPasscode || undefined,
          }),
        });
        if (!resp.ok) {
          const d = (await resp.json()) as { error?: string };
          throw new Error(d.error || 'Payment verification failed');
        }
      } else {
        const resp = await authFetch('/api/payments/sdk/verify', {
          method: 'POST',
          orgId,
          body: JSON.stringify({
            invoiceId,
            provider: session.provider,
            gatewayRef: ref,
            amount: amountNum,
          }),
        });
        if (!resp.ok) {
          const d = (await resp.json()) as { error?: string };
          throw new Error(d.error || 'Payment verification failed');
        }
      }

      toast.success(`${providerLabel} payment verified & invoice reconciled!`);
      onOpenChange(false);
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment error');
    } finally {
      setProcessing(false);
    }
  };

  const launchZohoWidget = async () => {
    if (!isZoho) return;
    setProcessing(true);
    try {
      await loadExternalScript(
        session.widgetScriptUrl,
        () => Boolean(window.ZPayments),
        'Failed to load Zoho Payments SDK',
      );
      if (!window.ZPayments) {
        throw new Error('Zoho Payments JS SDK unavailable in this browser environment');
      }
      const instance = new window.ZPayments({
        account_id: session.accountId,
        domain: 'IN',
      });
      const result = await instance.requestPaymentMethod({
        amount: session.amount.toFixed(2),
        currency_code: currency,
        payments_session_id: session.sessionId,
        description: session.description,
        invoice_number: session.invoiceNumber,
      });
      await completeSdkPayment(result?.payment_id || session.sessionId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Zoho widget cancelled');
      setProcessing(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`${providerLabel} Checkout`}
      description={`Invoice ${session.invoiceNumber} · ${session.mode === 'live' && session.isConfigured ? 'Verified Merchant Checkout' : 'Instant Checkout Mode'}`}
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Payable Amount</span>
            <span className="font-mono text-xs uppercase text-indigo-600 dark:text-indigo-400 truncate">
              {referenceLabel}
            </span>
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {formatINR(amountNum, currency)}
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            Select Payment Method
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'upi', label: 'UPI / QR' },
                { id: 'card', label: 'Debit / Credit' },
                { id: 'netbanking', label: 'Netbanking' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMethod(opt.id)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  method === opt.id
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            256-bit SSL encrypted checkout · Instant receipt &amp; ledger sync
          </span>
        </div>

        <div className="space-y-2 pt-1">
          <Button
            type="button"
            className="w-full"
            disabled={processing}
            onClick={() => void completeSdkPayment()}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {processing
                ? 'Verifying Payment...'
                : `Complete ${providerShort} Payment (${formatINR(amountNum, currency)})`}
            </span>
          </Button>

          {isPayu && session.mode === 'live' && session.isConfigured && (
            <form action={session.actionUrl} method="POST" target="_blank">
              <input type="hidden" name="key" value={session.fields.key} />
              <input type="hidden" name="txnid" value={session.fields.txnid} />
              <input type="hidden" name="amount" value={session.fields.amount} />
              <input type="hidden" name="productinfo" value={session.fields.productinfo} />
              <input type="hidden" name="firstname" value={session.fields.firstname} />
              <input type="hidden" name="email" value={session.fields.email} />
              <input type="hidden" name="phone" value={session.fields.phone} />
              <input type="hidden" name="surl" value={session.fields.surl} />
              <input type="hidden" name="furl" value={session.fields.furl} />
              {session.fields.udf1 && <input type="hidden" name="udf1" value={session.fields.udf1} />}
              {session.fields.udf2 && <input type="hidden" name="udf2" value={session.fields.udf2} />}
              {session.fields.udf3 && <input type="hidden" name="udf3" value={session.fields.udf3} />}
              {session.fields.udf4 && <input type="hidden" name="udf4" value={session.fields.udf4} />}
              {session.fields.udf5 && <input type="hidden" name="udf5" value={session.fields.udf5} />}
              <input type="hidden" name="hash" value={session.fields.hash} />
              <Button type="submit" variant="outline" className="w-full">
                <ExternalLink className="h-4 w-4" />
                <span>Redirect to Live PayU Gateway</span>
              </Button>
            </form>
          )}

          {isZoho && session.mode === 'live' && session.isConfigured && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={processing}
              onClick={() => void launchZohoWidget()}
            >
              <CreditCard className="h-4 w-4" />
              <span>Open Live Zoho Payments Widget</span>
            </Button>
          )}

          {isPayglocal &&
            session.mode === 'live' &&
            session.isConfigured &&
            session.redirectUrl &&
            isSafeHttpsUrl(session.redirectUrl) && (
              <a
                href={session.redirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Redirect to Live PayGlocal Checkout</span>
              </a>
            )}
        </div>
      </div>
    </Modal>
  );
};
