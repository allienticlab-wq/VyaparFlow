import { ArrowRight, Check, PackagePlus, ShieldCheck, Sparkles } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import { SUBSCRIPTION_PLANS, type BillingCycle, type PlanId } from '../shared/plans.ts';
import type { NavView, WorkspaceData } from '../types/app.ts';
import { Button, Modal } from './ui/primitives.tsx';

export type UpgradeReason = 'white-label' | 'invoices' | 'users' | 'general';

interface LivePlan {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  annualTotalInr: number;
  isFree?: boolean;
  isRecommended?: boolean;
  features?: Array<{ featureKey: string; enabled: boolean; limitValue: number }>;
  limitsJson?: Record<string, number>;
}

interface LiveAddon {
  id: number;
  slug: string;
  name: string;
  description: string;
  resourceKey: string;
  quotaDelta: number;
  billingType: string;
  priceInr: number;
}

interface LiveQuota {
  resource: string;
  limit: number;
  used: number;
  percentUsed: number;
}

const REASON_COPY: Record<UpgradeReason, { title: string; subtitle: string; focusResource?: string }> = {
  'white-label': {
    title: 'Remove VyaparFlow Branding',
    subtitle: 'Upgrade to Growth/Enterprise or add the White-Label Branding add-on to hide our footer across PDFs, thermal receipts, and customer portals.',
    focusResource: 'custom_branding',
  },
  invoices: {
    title: 'Increase Monthly Invoice Limit',
    subtitle: 'Upgrade your plan or grab an instant invoice quota add-on so your billing never stops mid-month.',
    focusResource: 'invoicesPerMonth',
  },
  users: {
    title: 'Add More Team Logins',
    subtitle: 'Unlock more staff, accountant, and sales seats with role-based permissions.',
    focusResource: 'teamUsers',
  },
  general: {
    title: 'Upgrade Your VyaparFlow Plan',
    subtitle: 'Unlock white-label invoices, higher monthly quotas, e-Invoicing, and automated payment reminders.',
  },
};

export const UpgradeModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: WorkspaceData;
  reason?: UpgradeReason;
  onUpgraded?: () => void;
  onOpenFullBilling?: (view: NavView) => void;
}> = ({ open, onOpenChange, workspace, reason = 'general', onUpgraded, onOpenFullBilling }) => {
  const [tab, setTab] = useState<'plans' | 'addons'>('plans');
  const [cycle, setCycle] = useState<BillingCycle>('annual');
  const [plans, setPlans] = useState<LivePlan[]>([]);
  const [addons, setAddons] = useState<LiveAddon[]>([]);
  const [quotas, setQuotas] = useState<LiveQuota[]>([]);
  const [busyKey, setBusyKey] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const currentPlanSlug = (
    workspace.entitlements?.planSlug ||
    workspace.subscription?.planId ||
    'free'
  ).toLowerCase();
  const copy = REASON_COPY[reason] ?? REASON_COPY.general;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    Promise.all([
      authFetch('/api/saas/plans').then((r) => (r.ok ? r.json() : null)),
      authFetch('/api/saas/entitlements', { orgId: workspace.organization.id }).then((r) =>
        r.ok ? r.json() : null,
      ),
    ])
      .then(([plansPayload, entPayload]) => {
        if (!active) return;
        if (plansPayload?.plans) setPlans(plansPayload.plans);
        if (plansPayload?.addons) setAddons(plansPayload.addons);
        if (entPayload?.quotas) setQuotas(entPayload.quotas);
      })
      .catch(() => {
        // Fallback smoothly to bundled plan metadata
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, workspace.organization.id]);

  const displayedPlans: LivePlan[] = useMemo(() => {
    const source: LivePlan[] =
      plans.length > 0
        ? plans
        : SUBSCRIPTION_PLANS.map((p, idx) => ({
            id: idx + 1,
            slug: p.id,
            name: p.name,
            tagline: p.tagline,
            monthlyPriceInr: p.monthlyPriceInr,
            annualTotalInr: p.annualTotalInr,
            isFree: p.isFree,
            isRecommended: p.recommended,
            limitsJson: p.limits as Record<string, number>,
          }));
    return source.filter((p) => !p.isFree && p.slug !== 'free');
  }, [plans]);

  const sortedAddons = useMemo(() => {
    if (!copy.focusResource) return addons;
    return [...addons].sort((a, b) => {
      const aHit = a.resourceKey === copy.focusResource ? 0 : 1;
      const bHit = b.resourceKey === copy.focusResource ? 0 : 1;
      return aHit - bHit;
    });
  }, [addons, copy.focusResource]);

  const invoiceQuota = quotas.find((q) => q.resource === 'invoicesPerMonth');

  const handleActivatePlan = async (planSlug: string) => {
    setBusyKey(`plan:${planSlug}`);
    try {
      const resp = await authFetch('/api/subscription/checkout', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          planId: planSlug as PlanId,
          billingCycle: cycle,
          provider: 'payu',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.subscription) {
        throw new Error(data.error || 'Could not upgrade plan');
      }
      toast.success(`Upgraded to ${planSlug.toUpperCase()} plan!`);
      onUpgraded?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upgrade failed');
    } finally {
      setBusyKey('');
    }
  };

  const handleBuyAddon = async (addon: LiveAddon) => {
    setBusyKey(`addon:${addon.id}`);
    try {
      const resp = await authFetch(`/api/saas/addons/${addon.id}/purchase`, {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ quantity: 1 }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Could not activate add-on');
      }
      toast.success(`${addon.name} activated for your workspace!`);
      onUpgraded?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Add-on activation failed');
    } finally {
      setBusyKey('');
    }
  };

  const isAdmin = workspace.role === 'Admin';

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.subtitle}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Top Switcher & Billing Cycle */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('plans')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                tab === 'plans'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Upgrade Plan</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('addons')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                tab === 'addons'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <PackagePlus className="h-3.5 w-3.5" />
              <span>Instant Add-Ons{addons.length > 0 ? ` (${addons.length})` : ''}</span>
            </button>
          </div>

          {tab === 'plans' && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 p-0.5 text-[11px] dark:border-slate-700">
              {(['monthly', 'annual'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCycle(c)}
                  className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                    cycle === c
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {c === 'annual' ? 'Annual (Save 16%)' : 'Monthly'}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live Quota Context Bar */}
        {invoiceQuota && invoiceQuota.limit > 0 && (
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between text-[11px] mb-1.5">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Current plan ({workspace.entitlements?.planName || currentPlanSlug.toUpperCase()}): Monthly GST Invoices
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                {invoiceQuota.used} / {invoiceQuota.limit} used
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  invoiceQuota.percentUsed >= 90
                    ? 'bg-rose-600'
                    : invoiceQuota.percentUsed >= 75
                      ? 'bg-amber-500'
                      : 'bg-indigo-600'
                }`}
                style={{ width: `${Math.min(100, invoiceQuota.percentUsed)}%` }}
              />
            </div>
          </div>
        )}

        {!isAdmin && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            Only workspace Admins can change plans or buy add-ons. Ask your business owner to upgrade.
          </div>
        )}

        {/* TAB 1: PLANS */}
        {tab === 'plans' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {displayedPlans.map((p) => {
              const isCurrent = p.slug === currentPlanSlug;
              const isRecommended = Boolean(p.isRecommended || p.slug === 'growth');
              const price = cycle === 'annual' ? Math.round(p.annualTotalInr / 12) : p.monthlyPriceInr;
              const limits = p.limitsJson || SUBSCRIPTION_PLANS.find((sp) => sp.id === p.slug)?.limits;
              const hasWhiteLabel = p.features?.some((f) => f.featureKey === 'custom_branding' && f.enabled)
                ?? (p.slug === 'growth' || p.slug === 'enterprise');
              const busy = busyKey === `plan:${p.slug}`;

              return (
                <div
                  key={p.slug}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                    isRecommended
                      ? 'border-indigo-500 bg-indigo-50/30 dark:border-indigo-500/80 dark:bg-indigo-950/20'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      {isCurrent ? (
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Current
                        </span>
                      ) : isRecommended ? (
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                          Popular
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 flex items-baseline gap-1 font-mono tabular-nums">
                      <span className="text-xl font-bold text-slate-900 dark:text-white">
                        {formatINR(price)}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">/mo</span>
                    </div>
                    {cycle === 'annual' && (
                      <div className="text-[10px] font-mono tabular-nums text-slate-400">
                        Billed {formatINR(p.annualTotalInr)} / year
                      </div>
                    )}
                    <ul className="mt-3 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <li className="flex items-start gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          {limits?.invoicesPerMonth === -1
                            ? 'Unlimited invoices / mo'
                            : `${limits?.invoicesPerMonth ?? 0} invoices / mo`}
                        </span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          {limits?.teamUsers === -1
                            ? 'Unlimited team users'
                            : `${limits?.teamUsers ?? 1} team users`}
                        </span>
                      </li>
                      <li className="flex items-start gap-1.5">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            hasWhiteLabel ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600'
                          }`}
                        />
                        <span className={hasWhiteLabel ? 'font-medium text-slate-800 dark:text-slate-100' : 'text-slate-400'}>
                          {hasWhiteLabel ? 'White-label (no branding)' : 'Includes VyaparFlow footer'}
                        </span>
                      </li>
                    </ul>
                  </div>

                  <Button
                    size="sm"
                    variant={isRecommended && !isCurrent ? 'primary' : 'outline'}
                    disabled={isCurrent || !isAdmin || Boolean(busyKey)}
                    onClick={() => handleActivatePlan(p.slug)}
                    className="mt-4 w-full text-xs"
                  >
                    {isCurrent
                      ? 'Active Plan'
                      : busy
                        ? 'Activating...'
                        : `Switch to ${p.name}`}
                  </Button>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 2: ADD-ONS */}
        {tab === 'addons' && (
          <div className="space-y-2.5">
            {loading && sortedAddons.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">Loading available add-ons...</div>
            ) : sortedAddons.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No add-ons are currently configured. Upgrade your plan instead to unlock higher limits and white-labeling.
              </div>
            ) : (
              sortedAddons.map((addon) => {
                const isRecommended = copy.focusResource && addon.resourceKey === copy.focusResource;
                const busy = busyKey === `addon:${addon.id}`;
                return (
                  <div
                    key={addon.id}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                      isRecommended
                        ? 'border-indigo-400 bg-indigo-50/30 dark:border-indigo-600 dark:bg-indigo-950/20'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 dark:text-white">
                          {addon.name}
                        </span>
                        {isRecommended && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                            Matches need
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {addon.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {formatINR(addon.priceInr)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {addon.billingType === 'recurring' ? '/month' : 'one-time'}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={isRecommended ? 'primary' : 'outline'}
                        disabled={!isAdmin || Boolean(busyKey)}
                        onClick={() => handleBuyAddon(addon)}
                        className="text-xs"
                      >
                        {busy ? 'Activating...' : 'Add Now'}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {onOpenFullBilling ? (
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onOpenFullBilling('billing');
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
            >
              <span>Compare all features &amp; coupons</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">Instant activation · Cancel anytime</span>
          )}
          <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
            Maybe Later
          </Button>
        </div>
      </div>
    </Modal>
  );
};
