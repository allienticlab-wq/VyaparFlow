import {
  AlertTriangle,
  Check,
  CreditCard,
  MessageSquare,
  PackagePlus,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import {
  getPlanById,
  getPlanPriceInr,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
} from '../shared/plans.ts';
import type { OrgSubscription, SubscriptionInvoiceRecord, WorkspaceData } from '../types/app.ts';
import { Button, Card, Input, Modal, Select, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW, Textarea } from './ui/primitives.tsx';

interface DbPlan {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  monthlyPriceInr: number;
  quarterlyPriceInr: number;
  halfYearlyPriceInr: number;
  annualPriceInr: number;
  taxRatePercent: number;
  trialDays: number;
  isFree: boolean;
  isRecommended: boolean;
  capabilities: string[];
  limitsJson: Record<string, number>;
}

interface DbAddon {
  id: number;
  slug: string;
  name: string;
  description: string;
  resourceKey: string;
  quotaDelta: number;
  billingType: string;
  priceInr: number;
}

interface QuotaRow {
  resource: string;
  used: number;
  limit: number;
  percent: number;
  allowed: boolean;
}

interface SupportTicketRow {
  id: number;
  ticketNumber: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  updatedAt: string;
}

const QUOTA_LABELS: Record<string, string> = {
  invoicesPerMonth: 'Invoices This Month',
  teamUsers: 'Active Team Logins',
  branches: 'Branch GSTINs',
  warehouses: 'Warehouses',
  customers: 'Customers & Parties',
  products: 'Catalog Items',
};

export const SubscriptionBillingView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const isAdmin = workspace.role === 'Admin';
  const [sectionTab, setSectionTab] = useState<'plans' | 'addons' | 'invoices' | 'support'>('plans');
  const [sub, setSub] = useState<OrgSubscription | undefined>(workspace.subscription);
  const [receipts, setReceipts] = useState<SubscriptionInvoiceRecord[]>(workspace.subscriptionInvoices ?? []);
  const [dbPlans, setDbPlans] = useState<DbPlan[]>([]);
  const [addons, setAddons] = useState<DbAddon[]>([]);
  const [quotas, setQuotas] = useState<QuotaRow[]>([]);
  const [activeAddons, setActiveAddons] = useState<Array<{ id: number; name: string; quantity: number; amountInr: number }>>([]);

  const [cycle, setCycle] = useState<BillingCycle>(workspace.subscription?.billingCycle ?? 'annual');
  const [checkoutPlanSlug, setCheckoutPlanSlug] = useState<string | null>(null);
  const [settlingPendingInvoice, setSettlingPendingInvoice] = useState<SubscriptionInvoiceRecord | null>(null);
  const [payingProvider, setPayingProvider] = useState<'payu' | 'zoho_payments' | 'payglocal' | 'free' | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<SubscriptionInvoiceRecord | null>(null);

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountInr: number; description: string } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  // Support tickets state
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [ticketForm, setTicketForm] = useState({ subject: '', category: 'billing', priority: 'medium', message: '' });
  const [openTicketId, setOpenTicketId] = useState<number | null>(null);
  const [ticketMessages, setTicketMessages] = useState<Array<{ id: number; senderEmail: string; senderRole: string; body: string; createdAt: string }>>([]);
  const [ticketReply, setTicketReply] = useState('');

  const loadSaasData = useCallback(async () => {
    const orgId = workspace.organization.id;
    try {
      const [subResp, plansResp, entResp, tktResp] = await Promise.all([
        authFetch('/api/subscription', { orgId }),
        authFetch('/api/saas/plans'),
        authFetch('/api/saas/entitlements', { orgId }),
        authFetch('/api/saas/tickets', { orgId }),
      ]);
      if (subResp.ok) {
        const d = await subResp.json();
        if (d.subscription) setSub(d.subscription);
        if (d.subscriptionInvoices) setReceipts(d.subscriptionInvoices);
      }
      if (plansResp.ok) {
        const p = await plansResp.json();
        setDbPlans(p.plans ?? []);
        setAddons(p.addons ?? []);
      }
      if (entResp.ok) {
        const e = await entResp.json();
        setQuotas(e.quotas ?? []);
        setActiveAddons(e.activeAddons ?? []);
      }
      if (tktResp.ok) {
        const t = await tktResp.json();
        setTickets(t.tickets ?? []);
      }
    } catch {
      // Ignore silent refresh error
    }
  }, [workspace.organization.id]);

  useEffect(() => {
    setSub(workspace.subscription);
    setReceipts(workspace.subscriptionInvoices ?? []);
    void loadSaasData();
  }, [workspace, loadSaasData]);

  const effectivePlans: DbPlan[] =
    dbPlans.length > 0
      ? dbPlans
      : SUBSCRIPTION_PLANS.map((p, idx) => ({
          id: idx + 1,
          slug: p.id,
          name: p.name,
          tagline: p.tagline,
          description: p.tagline,
          monthlyPriceInr: p.monthlyPriceInr,
          quarterlyPriceInr: p.monthlyPriceInr * 3,
          halfYearlyPriceInr: p.monthlyPriceInr * 6,
          annualPriceInr: p.annualTotalInr,
          taxRatePercent: 18,
          trialDays: p.trialDays,
          isFree: Boolean(p.isFree),
          isRecommended: Boolean(p.recommended),
          capabilities: p.capabilities,
          limitsJson: p.limits as unknown as Record<string, number>,
        }));

  const currentPlanMeta = effectivePlans.find((p) => p.slug === (sub?.planId ?? 'free')) ?? effectivePlans[0];
  const pendingInvoices = receipts.filter((r) => r.status === 'pending' || r.status === 'overdue');

  const getPriceForCycle = (plan: DbPlan, targetCycle: BillingCycle) =>
    plan.isFree ? 0 : targetCycle === 'annual' ? plan.annualPriceInr : plan.monthlyPriceInr;

  const modalPlan = effectivePlans.find((p) => p.slug === (settlingPendingInvoice ? settlingPendingInvoice.planId : checkoutPlanSlug));
  const modalCycle = settlingPendingInvoice ? settlingPendingInvoice.billingCycle : cycle;
  const listSubtotal = settlingPendingInvoice
    ? settlingPendingInvoice.subtotalInr
    : modalPlan
      ? getPriceForCycle(modalPlan, modalCycle)
      : 0;
  const discountInr = appliedCoupon && !settlingPendingInvoice ? appliedCoupon.discountInr : 0;
  const taxableSubtotal = Math.max(0, listSubtotal - discountInr);
  const taxRate = modalPlan?.taxRatePercent ?? 18;
  const checkoutGst = settlingPendingInvoice ? settlingPendingInvoice.gstInr : Math.round(taxableSubtotal * (taxRate / 100) * 100) / 100;
  const checkoutTotal = settlingPendingInvoice ? settlingPendingInvoice.totalInr : Math.round((taxableSubtotal + checkoutGst) * 100) / 100;

  const handleValidateCoupon = async () => {
    if (!couponInput.trim() || !modalPlan) return;
    setValidatingCoupon(true);
    try {
      const resp = await authFetch('/api/saas/coupons/validate', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ code: couponInput.trim(), planId: modalPlan.slug, subtotalInr: listSubtotal }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.valid) throw new Error(data.error || 'Invalid coupon');
      setAppliedCoupon({ code: data.coupon.code, discountInr: data.coupon.discountInr, description: data.coupon.description });
      toast.success(`Coupon ${data.coupon.code} applied!`);
    } catch (err) {
      setAppliedCoupon(null);
      toast.error(err instanceof Error ? err.message : 'Coupon invalid');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleCheckout = async (provider: 'payu' | 'zoho_payments' | 'payglocal' | 'free') => {
    const targetPlan = settlingPendingInvoice ? settlingPendingInvoice.planId : checkoutPlanSlug;
    if (!targetPlan) return;
    setPayingProvider(provider);
    try {
      const resp = await authFetch('/api/subscription/checkout', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          planId: targetPlan,
          billingCycle: modalCycle,
          provider: provider === 'free' ? 'payu' : provider,
          couponCode: appliedCoupon?.code || undefined,
          pendingInvoiceId: settlingPendingInvoice?.id,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.subscription) throw new Error(data.error || 'Checkout failed');
      setSub(data.subscription);
      if (data.receipt && targetPlan !== 'free') setActiveReceipt(data.receipt);
      setCheckoutPlanSlug(null);
      setSettlingPendingInvoice(null);
      setAppliedCoupon(null);
      setCouponInput('');
      toast.success(targetPlan === 'free' ? 'Switched to Free Forever plan.' : 'Plan activated successfully!');
      void loadSaasData();
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setPayingProvider(null);
    }
  };

  const handleCancelSubscription = async () => {
    const resp = await authFetch('/api/saas/subscription/cancel', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ atPeriodEnd: true, reason: 'Cancelled from Billing Portal' }),
    });
    if (!resp.ok) {
      toast.error('Unable to cancel subscription');
      return;
    }
    toast.success('Subscription scheduled to cancel at period end.');
    void loadSaasData();
  };

  const handleReactivateSubscription = async () => {
    const resp = await authFetch('/api/saas/subscription/reactivate', {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Unable to reactivate subscription');
      return;
    }
    toast.success('Subscription reactivated.');
    void loadSaasData();
  };

  const handlePurchaseAddon = async (addon: DbAddon) => {
    const resp = await authFetch(`/api/saas/addons/${addon.id}/purchase`, {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ quantity: 1 }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      toast.error(data.error || 'Add-on purchase failed');
      return;
    }
    toast.success(`${addon.name} activated for your workspace!`);
    void loadSaasData();
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/saas/tickets', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(ticketForm),
    });
    if (!resp.ok) {
      toast.error('Failed to submit ticket');
      return;
    }
    toast.success('Support ticket submitted.');
    setTicketModalOpen(false);
    setTicketForm({ subject: '', category: 'billing', priority: 'medium', message: '' });
    void loadSaasData();
  };

  const openTicketThread = async (id: number) => {
    setOpenTicketId(id);
    const resp = await authFetch(`/api/saas/tickets/${id}/messages`, { orgId: workspace.organization.id });
    if (resp.ok) {
      const d = await resp.json();
      setTicketMessages(d.messages ?? []);
    }
  };

  const sendTicketReply = async () => {
    if (!openTicketId || !ticketReply.trim()) return;
    const resp = await authFetch(`/api/saas/tickets/${openTicketId}/messages`, {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ body: ticketReply.trim() }),
    });
    if (resp.ok) {
      setTicketReply('');
      void openTicketThread(openTicketId);
    }
  };

  return (
    <div className="space-y-6">
      {pendingInvoices.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-4 dark:border-amber-800 dark:bg-amber-950/40">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-display text-sm font-bold text-amber-950 dark:text-amber-200">
                Pending Renewal Invoice ({pendingInvoices[0]!.receiptNumber})
              </div>
              <div className="text-amber-800 dark:text-amber-300">
                {getPlanById(pendingInvoices[0]!.planId).name} · <strong className="font-mono">{formatINR(pendingInvoices[0]!.totalInr)}</strong>
              </div>
            </div>
          </div>
          {isAdmin && (
            <Button size="sm" onClick={() => { setCheckoutPlanSlug(null); setSettlingPendingInvoice(pendingInvoices[0]!); }}>
              <CreditCard className="h-3.5 w-3.5" />
              <span>Pay Invoice</span>
            </Button>
          )}
        </div>
      )}

      {/* Active Subscription Card + Live Quota Bars */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              <Sparkles className="h-4 w-4" />
              <span>Current Subscription</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-3">
              <span>{currentPlanMeta?.name || 'Free'}</span>
              <StatusLabel status={sub?.status || 'active'} />
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {sub?.currentPeriodEnd ? `Current period until ${new Date(sub.currentPeriodEnd).toLocaleDateString()}` : 'Free Forever workspace'}
              {(sub as { cancelAtPeriodEnd?: boolean } | undefined)?.cancelAtPeriodEnd ? ' · Cancels at period end' : ''}
            </p>
          </div>
          {isAdmin && sub && sub.planId !== 'free' && (
            <div className="flex items-center gap-2">
              {(sub as { cancelAtPeriodEnd?: boolean }).cancelAtPeriodEnd ? (
                <Button variant="outline" size="sm" onClick={handleReactivateSubscription}>Reactivate Auto-Renew</Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={handleCancelSubscription} className="text-red-600">Cancel Plan</Button>
              )}
            </div>
          )}
        </div>

        {quotas.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            {quotas.map((q) => {
              const unlimited = q.limit < 0;
              const pct = unlimited ? 0 : Math.min(100, q.percent);
              const barColor = pct >= 100 ? 'bg-red-500' : pct >= 90 ? 'bg-amber-500' : pct >= 80 ? 'bg-amber-400' : 'bg-indigo-600';
              return (
                <div key={q.resource} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{QUOTA_LABELS[q.resource] || q.resource}</span>
                    <span className="font-mono tabular-nums text-slate-500">{q.used} / {unlimited ? '∞' : q.limit}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: unlimited ? '100%' : `${pct}%`, opacity: unlimited ? 0.25 : 1 }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800">
        {[
          { id: 'plans' as const, label: 'Plans & Pricing' },
          { id: 'addons' as const, label: `Add-Ons (${addons.length})` },
          { id: 'invoices' as const, label: `Receipts (${receipts.length})` },
          { id: 'support' as const, label: `Support Tickets (${tickets.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSectionTab(t.id)}
            className={`px-3 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              sectionTab === t.id ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {sectionTab === 'plans' && (
        <div className="space-y-4">
          <div className="flex items-center justify-end gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
              {(['monthly', 'annual'] as BillingCycle[]).map((c) => (
                <button
                  key={c}
                  onClick={() => setCycle(c)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    cycle === c ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {c === 'annual' ? 'Annual (Save ~17%)' : 'Monthly'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {effectivePlans.map((p) => {
              const isCurrent = (sub?.planId ?? 'free') === p.slug;
              const price = getPriceForCycle(p, cycle);
              return (
                <Card
                  key={p.slug}
                  className={`p-5 flex flex-col justify-between gap-4 ${p.isRecommended ? 'border-indigo-500 ring-1 ring-indigo-500/30' : ''}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{p.name}</h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{p.tagline}</p>
                      </div>
                      {p.isRecommended && <span className="font-mono text-[10px] font-semibold uppercase text-indigo-600 dark:text-indigo-400">Popular</span>}
                    </div>
                    <div className="font-mono tabular-nums">
                      <span className="text-2xl font-bold text-slate-900 dark:text-white">{p.isFree ? '₹0' : formatINR(price)}</span>
                      <span className="text-xs text-slate-500"> / {p.isFree ? 'forever' : cycle === 'annual' ? 'yr' : 'mo'}</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {(p.capabilities ?? []).slice(0, 6).map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    variant={isCurrent ? 'outline' : p.isRecommended ? 'primary' : 'secondary'}
                    disabled={isCurrent || !isAdmin}
                    onClick={() => {
                      setSettlingPendingInvoice(null);
                      setAppliedCoupon(null);
                      setCouponInput('');
                      setCheckoutPlanSlug(p.slug);
                    }}
                    className="w-full justify-center"
                  >
                    {isCurrent ? 'Current Plan' : p.isFree ? 'Switch to Free' : `Choose ${p.name}`}
                  </Button>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {sectionTab === 'addons' && (
        <div className="space-y-4">
          {activeAddons.length > 0 && (
            <Card className="p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Active Workspace Add-Ons</h4>
              <div className="flex flex-wrap gap-3 text-xs">
                {activeAddons.map((a) => (
                  <div key={a.id} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                    {a.name} ×{a.quantity}
                  </div>
                ))}
              </div>
            </Card>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {addons.map((a) => (
              <Card key={a.id} className="p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 text-xs font-medium">
                    <PackagePlus className="h-4 w-4" />
                    <span className="uppercase">{a.billingType}</span>
                  </div>
                  <h4 className="mt-1 font-display text-base font-bold text-slate-900 dark:text-white">{a.name}</h4>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{a.description}</p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="font-mono text-base font-bold tabular-nums">{formatINR(a.priceInr)}</span>
                  <Button size="sm" disabled={!isAdmin} onClick={() => handlePurchaseAddon(a)}>Add Pack</Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {sectionTab === 'invoices' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4">Receipt #</th>
                  <th className="py-3 px-4">Plan</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Action</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {receipts.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-sm text-slate-500">No billing receipts yet.</td></tr>
                ) : (
                  receipts.map((r) => (
                    <tr key={r.id} className={TABLE_ROW}>
                      <td className="py-3 px-4 font-mono text-xs">{r.receiptNumber}</td>
                      <td className="py-3 px-4 text-xs uppercase">{r.planId} · {r.billingCycle}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">{formatINR(r.totalInr)}</td>
                      <td className="py-3 px-4"><StatusLabel status={r.status} /></td>
                      <td className="py-3 px-4">
                        <Button variant="outline" size="sm" onClick={() => setActiveReceipt(r)}>
                          <Printer className="h-3.5 w-3.5" />
                          <span>Receipt</span>
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {sectionTab === 'support' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setTicketModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span>New Support Ticket</span>
            </Button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <Card className="lg:col-span-2 divide-y divide-slate-100 dark:divide-slate-800">
              {tickets.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">No support requests yet.</div>
              ) : (
                tickets.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => openTicketThread(t.id)}
                    className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${openTicketId === t.id ? 'bg-indigo-50/50 dark:bg-indigo-950/30' : ''}`}
                  >
                    <div className="flex justify-between text-xs">
                      <span className="font-mono text-indigo-600">{t.ticketNumber}</span>
                      <StatusLabel status={t.status} />
                    </div>
                    <div className="mt-1 font-medium text-sm text-slate-900 dark:text-white">{t.subject}</div>
                    <div className="text-[11px] text-slate-400">{t.category} · {t.priority}</div>
                  </button>
                ))
              )}
            </Card>
            <Card className="lg:col-span-3 p-4 flex flex-col min-h-[320px]">
              {!openTicketId ? (
                <div className="flex-1 flex flex-col items-center justify-center text-sm text-slate-400 gap-2">
                  <MessageSquare className="h-5 w-5" />
                  <span>Select a ticket to view replies</span>
                </div>
              ) : (
                <>
                  <div className="flex-1 space-y-2 max-h-64 overflow-y-auto pb-3">
                    {ticketMessages.map((m) => (
                      <div key={m.id} className={`rounded-xl p-3 text-xs ${m.senderRole === 'admin' ? 'bg-indigo-50 dark:bg-indigo-950/40 mr-6' : 'bg-slate-100 dark:bg-slate-800 ml-6'}`}>
                        <div className="text-[10px] text-slate-500 mb-1">{m.senderEmail} · {new Date(m.createdAt).toLocaleString()}</div>
                        <div className="whitespace-pre-wrap">{m.body}</div>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <Input value={ticketReply} onChange={(e) => setTicketReply(e.target.value)} placeholder="Type a reply..." />
                    <Button size="sm" onClick={sendTicketReply}><Send className="h-3.5 w-3.5" /></Button>
                  </div>
                </>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Checkout Modal with Coupon Validation */}
      <Modal
        open={Boolean(checkoutPlanSlug || settlingPendingInvoice)}
        onOpenChange={(o) => { if (!o) { setCheckoutPlanSlug(null); setSettlingPendingInvoice(null); } }}
        title={modalPlan?.isFree ? 'Switch to Free Forever Plan' : `Activate ${modalPlan?.name || 'Plan'}`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          {!modalPlan?.isFree && !settlingPendingInvoice && (
            <div className="flex gap-2">
              <Input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                placeholder="Promo coupon code"
              />
              <Button variant="outline" size="sm" disabled={validatingCoupon} onClick={handleValidateCoupon}>
                <Tag className="h-3.5 w-3.5" />
                <span>Apply</span>
              </Button>
            </div>
          )}

          <div className="rounded-xl bg-slate-50 p-4 text-xs space-y-1.5 dark:bg-slate-800/60 font-mono tabular-nums">
            <div className="flex justify-between"><span>Plan Subtotal</span><span>{formatINR(listSubtotal)}</span></div>
            {discountInr > 0 && <div className="flex justify-between text-emerald-600"><span>Coupon ({appliedCoupon?.code})</span><span>-{formatINR(discountInr)}</span></div>}
            <div className="flex justify-between"><span>GST ({taxRate}%)</span><span>{formatINR(checkoutGst)}</span></div>
            <div className="flex justify-between text-sm font-bold border-t border-slate-200 pt-2 dark:border-slate-700"><span>Total Payable</span><span>{formatINR(checkoutTotal)}</span></div>
          </div>

          <div className="flex flex-col gap-2">
            {modalPlan?.isFree ? (
              <Button disabled={Boolean(payingProvider)} onClick={() => handleCheckout('free')} className="w-full justify-center">
                {payingProvider ? 'Updating...' : 'Confirm Free Plan'}
              </Button>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Button disabled={Boolean(payingProvider)} onClick={() => handleCheckout('payu')} className="w-full justify-center">
                  <ShieldCheck className="h-4 w-4" />
                  <span>{payingProvider === 'payu' ? 'Processing...' : 'PayU India'}</span>
                </Button>
                <Button variant="outline" disabled={Boolean(payingProvider)} onClick={() => handleCheckout('zoho_payments')} className="w-full justify-center">
                  <span>{payingProvider === 'zoho_payments' ? 'Processing...' : 'Zoho Payments'}</span>
                </Button>
                <Button variant="outline" disabled={Boolean(payingProvider)} onClick={() => handleCheckout('payglocal')} className="w-full justify-center">
                  <span>{payingProvider === 'payglocal' ? 'Processing...' : 'PayGlocal'}</span>
                </Button>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* Receipt Preview */}
      <Modal open={Boolean(activeReceipt)} onOpenChange={(o) => !o && setActiveReceipt(null)} title={`Subscription Receipt ${activeReceipt?.receiptNumber ?? ''}`} maxWidth="max-w-md">
        {activeReceipt && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-slate-200 p-4 space-y-1.5 font-mono tabular-nums dark:border-slate-800">
              <div className="flex justify-between"><span>Plan</span><span className="uppercase">{activeReceipt.planId} ({activeReceipt.billingCycle})</span></div>
              <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(activeReceipt.subtotalInr)}</span></div>
              <div className="flex justify-between"><span>GST</span><span>{formatINR(activeReceipt.gstInr)}</span></div>
              <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-100 dark:border-slate-800"><span>Paid</span><span>{formatINR(activeReceipt.totalInr)}</span></div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /><span>Print</span></Button>
              <Button onClick={() => setActiveReceipt(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* New Support Ticket Modal */}
      <Modal open={ticketModalOpen} onOpenChange={setTicketModalOpen} title="Submit Support Ticket" maxWidth="max-w-md">
        <form onSubmit={handleCreateTicket} className="space-y-3">
          <Input required placeholder="Subject" value={ticketForm.subject} onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Select value={ticketForm.category} onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}>
              <option value="billing">Billing</option>
              <option value="technical">Technical</option>
              <option value="gst">GST Compliance</option>
              <option value="feature_request">Feature Request</option>
              <option value="account">Account</option>
            </Select>
            <Select value={ticketForm.priority} onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value })}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          </div>
          <Textarea required placeholder="Describe your question or issue..." value={ticketForm.message} onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTicketModalOpen(false)}>Cancel</Button>
            <Button type="submit">Submit Ticket</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
