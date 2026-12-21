import { AlertTriangle, Check, CreditCard, Printer, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import {
  getPlanById,
  getPlanPriceInr,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
  type PlanId,
} from '../shared/plans.ts';
import type { OrgSubscription, SubscriptionInvoiceRecord, WorkspaceData } from '../types/app.ts';
import { Button, Card, Modal, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

interface UsageMetrics {
  invoicesThisMonth: number;
  teamUsers: number;
  businesses: number;
  branches: number;
  warehouses: number;
}

export const SubscriptionBillingView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const isAdmin = workspace.role === 'Admin';
  const [sub, setSub] = useState<OrgSubscription | undefined>(workspace.subscription);
  const [receipts, setReceipts] = useState<SubscriptionInvoiceRecord[]>(workspace.subscriptionInvoices ?? []);
  const [usage, setUsage] = useState<UsageMetrics>({
    invoicesThisMonth: workspace.invoices.filter((i) =>
      i.issueDate.startsWith(new Date().toISOString().slice(0, 7)),
    ).length,
    teamUsers: workspace.members.filter((m) => m.status === 'active').length,
    businesses: 1,
    branches: workspace.branches.length,
    warehouses: workspace.warehouses.length,
  });

  const [cycle, setCycle] = useState<BillingCycle>(workspace.subscription?.billingCycle ?? 'annual');
  const [checkoutPlan, setCheckoutPlan] = useState<PlanId | null>(null);
  const [settlingPendingInvoice, setSettlingPendingInvoice] = useState<SubscriptionInvoiceRecord | null>(null);
  const [payingProvider, setPayingProvider] = useState<'payu' | 'zoho_payments' | 'free' | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<SubscriptionInvoiceRecord | null>(null);

  useEffect(() => {
    setSub(workspace.subscription);
    setReceipts(workspace.subscriptionInvoices ?? []);
    if (workspace.subscription?.billingCycle) {
      setCycle(workspace.subscription.billingCycle);
    }
    let mounted = true;
    authFetch('/api/subscription', { orgId: workspace.organization.id })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { subscription?: OrgSubscription; subscriptionInvoices?: SubscriptionInvoiceRecord[]; usage?: UsageMetrics } | null) => {
        if (!mounted || !data) return;
        if (data.subscription) setSub(data.subscription);
        if (data.subscriptionInvoices) setReceipts(data.subscriptionInvoices);
        if (data.usage) setUsage(data.usage);
      })
      .catch(() => {
        // Ignore silent refresh error
      });
    return () => {
      mounted = false;
    };
  }, [workspace]);

  const currentPlan = getPlanById(sub?.planId ?? 'free');
  const isCurrentFree = currentPlan.id === 'free';
  const daysLeft = sub?.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(sub.trialEndsAt).getTime() - Date.now()) / 86400_000))
    : 14;

  const pendingInvoices = receipts.filter((r) => r.status === 'pending' || r.status === 'overdue');

  const handleCheckout = async (provider: 'payu' | 'zoho_payments' | 'free') => {
    const targetPlan = settlingPendingInvoice ? settlingPendingInvoice.planId : checkoutPlan;
    const targetCycle = settlingPendingInvoice ? settlingPendingInvoice.billingCycle : cycle;
    if (!targetPlan) return;

    setPayingProvider(provider);
    try {
      const resp = await authFetch('/api/subscription/checkout', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          planId: targetPlan,
          billingCycle: targetCycle,
          provider: provider === 'free' ? 'payu' : provider,
          pendingInvoiceId: settlingPendingInvoice?.id,
        }),
      });
      const data = (await resp.json()) as {
        subscription?: OrgSubscription;
        receipt?: SubscriptionInvoiceRecord;
        error?: string;
      };
      if (!resp.ok || !data.subscription) {
        throw new Error(data.error || 'Subscription update failed');
      }
      setSub(data.subscription);
      if (data.receipt) {
        setReceipts((prev) => {
          const exists = prev.some((item) => item.id === data.receipt!.id);
          return exists
            ? prev.map((item) => (item.id === data.receipt!.id ? data.receipt! : item))
            : [data.receipt!, ...prev];
        });
        if (targetPlan !== 'free') setActiveReceipt(data.receipt);
      }
      setCheckoutPlan(null);
      setSettlingPendingInvoice(null);
      toast.success(
        targetPlan === 'free'
          ? 'Switched to Free Forever plan (₹0/month)'
          : `${getPlanById(targetPlan).name} plan activated via ${provider === 'zoho_payments' ? 'Zoho Payments' : 'PayU India'}`,
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setPayingProvider(null);
    }
  };

  const handleSelectPlan = async (planId: PlanId) => {
    if (planId === 'free') {
      setCheckoutPlan('free');
      return;
    }
    setSettlingPendingInvoice(null);
    setCheckoutPlan(planId);
  };

  const quotaItems = [
    { label: 'Invoices This Month', used: usage.invoicesThisMonth, max: currentPlan.limits.invoicesPerMonth },
    { label: 'Active Team Logins', used: usage.teamUsers, max: currentPlan.limits.teamUsers },
    { label: 'Businesses', used: usage.businesses, max: currentPlan.limits.businesses },
    { label: 'Branch GSTINs', used: usage.branches, max: currentPlan.limits.branches },
    { label: 'Warehouses', used: usage.warehouses, max: currentPlan.limits.warehouses },
  ];

  const modalPlanId = settlingPendingInvoice ? settlingPendingInvoice.planId : checkoutPlan;
  const modalCycle = settlingPendingInvoice ? settlingPendingInvoice.billingCycle : cycle;
  const checkoutSubtotal = settlingPendingInvoice
    ? settlingPendingInvoice.subtotalInr
    : modalPlanId
      ? getPlanPriceInr(modalPlanId, modalCycle)
      : 0;
  const checkoutGst = settlingPendingInvoice
    ? settlingPendingInvoice.gstInr
    : Math.round(checkoutSubtotal * 0.18 * 100) / 100;
  const checkoutTotal = settlingPendingInvoice
    ? settlingPendingInvoice.totalInr
    : Math.round((checkoutSubtotal + checkoutGst) * 100) / 100;

  return (
    <div className="space-y-6">
      {/* Pending Renewal Invoice Alert */}
      {pendingInvoices.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-4 dark:border-amber-800 dark:bg-amber-950/40">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-display text-sm font-bold text-amber-950 dark:text-amber-200">
                Pending Subscription Renewal Invoice ({pendingInvoices[0]!.receiptNumber})
              </div>
              <div className="text-amber-800 dark:text-amber-300">
                {getPlanById(pendingInvoices[0]!.planId).name} ({pendingInvoices[0]!.billingCycle}) ·{' '}
                <strong className="font-mono">{formatINR(pendingInvoices[0]!.totalInr)}</strong> incl. 18% GST
                {pendingInvoices[0]!.dueDate ? ` · Due ${pendingInvoices[0]!.dueDate}` : ''}.
              </div>
            </div>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              onClick={() => {
                setCheckoutPlan(null);
                setSettlingPendingInvoice(pendingInvoices[0]!);
              }}
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>Pay Pending Invoice</span>
            </Button>
          )}
        </div>
      )}

      {/* Active Plan Summary */}
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              <Sparkles className="h-4 w-4" />
              <span>Workspace Subscription</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {currentPlan.name} Plan{' '}
              {!isCurrentFree && (
                <span className="text-base font-medium text-slate-500 dark:text-slate-400">
                  ({sub?.billingCycle === 'annual' ? 'Annual' : 'Monthly'})
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isCurrentFree
                ? 'Active forever at ₹0/month · Upgrade anytime when your invoice volume grows.'
                : sub?.status === 'active'
                  ? `Active subscription · Renews on ${new Date(sub.currentPeriodEnd).toLocaleDateString('en-IN')} via ${
                      sub.paymentProvider === 'zoho_payments'
                        ? 'Zoho Payments'
                        : sub.paymentProvider === 'payu'
                          ? 'PayU India'
                          : sub.paymentProvider || 'Direct Settlement'
                    }`
                  : sub?.status === 'past_due'
                    ? 'Payment due — settle your pending renewal invoice to keep uninterrupted access.'
                    : `14-Day Trial · ${daysLeft} days remaining (${new Date(
                        sub?.trialEndsAt || Date.now() + 14 * 86400_000,
                      ).toLocaleDateString('en-IN')})`}
            </p>
          </div>

          <div className="text-right tabular-nums">
            <div className="text-xs text-slate-500 dark:text-slate-400">Current Rate</div>
            <div className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {isCurrentFree
                ? '₹0'
                : formatINR(sub?.priceInr ?? currentPlan.monthlyPriceInr).replace(/\.00$/, '')}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {isCurrentFree ? ' / forever' : ` /${sub?.billingCycle === 'annual' ? 'yr' : 'mo'}`}
              </span>
            </div>
          </div>
        </div>

        {/* Live Quota Meters */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-5 border-t border-slate-100 dark:border-slate-800">
          {quotaItems.map((q) => {
            const pct = q.max < 0 ? 12 : Math.min(100, Math.round((q.used / Math.max(1, q.max)) * 100));
            return (
              <div key={q.label} className="space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">{q.label}</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {q.used} / {q.max < 0 ? 'Unlimited' : q.max}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct >= 90 && q.max > 0 ? 'bg-amber-500' : 'bg-indigo-600 dark:bg-indigo-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Plan Upgrade / Switch Grid */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Affordable Plans for Every Indian Business
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Start on ₹0 Free Forever, or upgrade instantly via PayU India / Zoho Payments with an 18% GST Tax Receipt.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setCycle('monthly')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                cycle === 'monthly'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setCycle('annual')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                cycle === 'annual'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              Annual (2 Months Free)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isPlanFree = plan.id === 'free';
            const isCurrent =
              sub?.planId === plan.id &&
              (isPlanFree || sub?.billingCycle === cycle) &&
              sub?.status === 'active';
            const displayMonthly = cycle === 'annual' ? plan.annualMonthlyPriceInr : plan.monthlyPriceInr;
            return (
              <Card
                key={plan.id}
                className={`p-5 flex flex-col justify-between ${
                  plan.recommended ? 'border-indigo-600 dark:border-indigo-500 ring-1 ring-indigo-600/15 dark:ring-indigo-500/20' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">{plan.name}</h4>
                    {sub?.planId === plan.id && (
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {sub.status === 'trialing' ? 'Trial' : 'Current'}
                      </span>
                    )}
                    {sub?.planId !== plan.id && plan.recommended && (
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        Popular
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{plan.targetAudience}</p>
                  <div className="mt-4 flex items-baseline gap-1 tabular-nums">
                    <span className="font-display text-3xl font-bold text-slate-900 dark:text-white">
                      {isPlanFree ? '₹0' : formatINR(displayMonthly).replace(/\.00$/, '')}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {isPlanFree ? '/ forever' : '/ mo'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {isPlanFree
                      ? 'No credit card required'
                      : cycle === 'annual'
                        ? `Billed ${formatINR(plan.annualTotalInr).replace(/\.00$/, '')}/year + 18% GST`
                        : 'Billed monthly + 18% GST'}
                  </div>

                  <ul className="mt-4 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                    {plan.capabilities.map((c) => (
                      <li key={c} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6">
                  <Button
                    variant={plan.recommended ? 'primary' : 'outline'}
                    className="w-full"
                    disabled={!isAdmin || isCurrent}
                    onClick={() => handleSelectPlan(plan.id)}
                  >
                    {!isPlanFree && <CreditCard className="h-4 w-4" />}
                    <span>
                      {!isAdmin
                        ? 'Admin Required'
                        : isCurrent
                          ? 'Active Plan'
                          : isPlanFree
                            ? 'Switch to Free'
                            : sub?.status === 'trialing'
                              ? `Activate ${plan.name}`
                              : `Upgrade to ${plan.name}`}
                    </span>
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Billing History & GST Tax Receipts */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <span className="font-display text-sm font-semibold">Billing History &amp; Renewal Invoices</span>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{receipts.length} record(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Invoice #</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Date / Due</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Plan &amp; Cycle</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Subtotal</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">18% GST</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {receipts.map((r) => {
                const isPending = r.status === 'pending' || r.status === 'overdue';
                return (
                  <tr key={r.id} className={TABLE_ROW}>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">{r.receiptNumber}</td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {isPending
                        ? r.dueDate ? `Due ${r.dueDate}` : 'Payment Due'
                        : r.paidAt ? new Date(r.paidAt).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td className="px-4 py-3 font-medium uppercase whitespace-nowrap">
                      {r.planId} · {r.billingCycle}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`font-semibold uppercase ${isPending ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono whitespace-nowrap">{formatINR(r.subtotalInr)}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatINR(r.gstInr)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold whitespace-nowrap">{formatINR(r.totalInr)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {isPending && isAdmin ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setCheckoutPlan(null);
                            setSettlingPendingInvoice(r);
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>Pay Now</span>
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => setActiveReceipt(r)}>
                          <Printer className="h-3.5 w-3.5" />
                          <span>View</span>
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {receipts.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    No subscription invoices yet — you are on the {currentPlan.name} plan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Checkout / Free Switch / Pending Invoice Payment Modal */}
      <Modal
        open={Boolean(modalPlanId)}
        onOpenChange={(o) => {
          if (!o) {
            setCheckoutPlan(null);
            setSettlingPendingInvoice(null);
          }
        }}
        title={
          settlingPendingInvoice
            ? `Pay Pending Invoice ${settlingPendingInvoice.receiptNumber}`
            : modalPlanId === 'free'
              ? 'Switch to Free Forever Plan'
              : `Activate ${modalPlanId ? getPlanById(modalPlanId).name : ''} Plan`
        }
        description={
          modalPlanId === 'free'
            ? 'Your workspace will move to ₹0/month with no recurring billing.'
            : 'Complete subscription checkout via PayU India or Zoho Payments.'
        }
        maxWidth="max-w-md"
      >
        {modalPlanId && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs tabular-nums dark:border-slate-800 dark:bg-slate-800/60">
              <div className="flex justify-between">
                <span className="text-slate-500">Selected Plan</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {getPlanById(modalPlanId).name} {modalPlanId === 'free' ? '(Forever)' : `(${modalCycle})`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Base Subscription</span>
                <span className="font-mono">{formatINR(checkoutSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">GST (18% SAC 998314)</span>
                <span className="font-mono">{formatINR(checkoutGst)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                <span>Total Payable</span>
                <span className="font-mono">{formatINR(checkoutTotal)}</span>
              </div>
            </div>

            {modalPlanId === 'free' ? (
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setCheckoutPlan(null)}>Cancel</Button>
                <Button disabled={Boolean(payingProvider)} onClick={() => handleCheckout('free')}>
                  {payingProvider === 'free' ? 'Switching...' : 'Confirm Free Plan (₹0)'}
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <Button
                  size="lg"
                  className="w-full"
                  disabled={Boolean(payingProvider)}
                  onClick={() => handleCheckout('payu')}
                >
                  <CreditCard className="h-4 w-4" />
                  <span>
                    {payingProvider === 'payu' ? 'Processing PayU...' : `Pay ${formatINR(checkoutTotal)} via PayU India`}
                  </span>
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="w-full"
                  disabled={Boolean(payingProvider)}
                  onClick={() => handleCheckout('zoho_payments')}
                >
                  <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>
                    {payingProvider === 'zoho_payments'
                      ? 'Processing Zoho Payments...'
                      : `Pay ${formatINR(checkoutTotal)} via Zoho Payments`}
                  </span>
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Printable Subscription Tax Receipt Modal */}
      <Modal
        open={Boolean(activeReceipt)}
        onOpenChange={(o) => !o && setActiveReceipt(null)}
        title={`GST Tax Receipt ${activeReceipt?.receiptNumber || ''}`}
        maxWidth="max-w-lg"
      >
        {activeReceipt && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 p-5 space-y-3 text-xs tabular-nums dark:border-slate-800">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <div className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Allientic Lab Technologies
                  </div>
                  <div className="text-slate-500">VyaparFlow GST · SAC: 998314 · Tax Invoice</div>
                </div>
                <div className="text-right font-mono">
                  <div className="font-semibold">{activeReceipt.receiptNumber}</div>
                  <div className="text-slate-500">
                    {activeReceipt.paidAt
                      ? new Date(activeReceipt.paidAt).toLocaleDateString('en-IN')
                      : activeReceipt.dueDate || 'Pending'}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-slate-500">Billed To</div>
                <div className="font-semibold text-slate-900 dark:text-white">{workspace.organization.legalName}</div>
                <div className="font-mono text-slate-500">
                  GSTIN: {workspace.organization.gstin || 'Unregistered'}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 space-y-1.5 dark:border-slate-800">
                <div className="flex justify-between">
                  <span>
                    VyaparFlow {getPlanById(activeReceipt.planId).name} Plan ({activeReceipt.billingCycle})
                  </span>
                  <span className="font-mono">{formatINR(activeReceipt.subtotalInr)}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>GST @ 18%</span>
                  <span className="font-mono">{formatINR(activeReceipt.gstInr)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-bold dark:border-slate-800">
                  <span>
                    {activeReceipt.status === 'paid' ? 'Total Paid' : 'Total Due'}
                    {activeReceipt.gatewayRef ? ` (${activeReceipt.gatewayRef})` : ''}
                  </span>
                  <span className="font-mono">{formatINR(activeReceipt.totalInr)}</span>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 no-print">
              <Button variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                <span>Print / Save PDF</span>
              </Button>
              <Button onClick={() => setActiveReceipt(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
