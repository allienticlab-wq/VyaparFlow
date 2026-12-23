import { Layers, Pencil, Plus, Save, Search, SlidersHorizontal, UserCog } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../../lib/firebase.ts';
import { formatINR } from '../../shared/gst.ts';
import { Button, Card, Input, Modal, Select, SkeletonRows, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW, Textarea } from '../ui/primitives.tsx';

interface PlanFeatureRow {
  id: number;
  planId: number;
  featureKey: string;
  enabled: boolean;
  limitValue: number;
}

interface SaasPlanRow {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  monthlyPriceInr: number;
  quarterlyPriceInr: number;
  halfYearlyPriceInr: number;
  annualPriceInr: number;
  lifetimePriceInr: number;
  taxRatePercent: number;
  trialDays: number;
  graceDays: number;
  isFree: boolean;
  isRecommended: boolean;
  isPublic: boolean;
  status: string;
  version: number;
  features: PlanFeatureRow[];
  versions: Array<{ id: number; version: number; createdBy: string; createdAt: string }>;
}

interface FeatureRow {
  id: number;
  key: string;
  name: string;
  category: string;
  description: string;
  valueType?: string;
  defaultLimit?: number;
  limitPeriod?: string;
  sortOrder?: number;
  isQuotaResource?: boolean;
  globalEnabled: boolean;
}

interface TenantOption {
  id: number;
  name: string;
  planName?: string;
  status?: string;
}

const FEATURE_CATEGORIES = ['all', 'core', 'sales', 'operations', 'compliance', 'channels', 'platform'];

export const PlansTab: React.FC = () => {
  const [plans, setPlans] = useState<SaasPlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SaasPlanRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    slug: '',
    name: '',
    tagline: '',
    description: '',
    monthlyPriceInr: '499',
    quarterlyPriceInr: '1399',
    halfYearlyPriceInr: '2699',
    annualPriceInr: '4999',
    lifetimePriceInr: '0',
    taxRatePercent: '18',
    trialDays: '14',
    graceDays: '7',
    isFree: false,
    isRecommended: false,
    isPublic: true,
    status: 'active',
  });

  const loadPlans = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await authFetch('/api/super-admin/plans');
      if (!resp.ok) throw new Error('Failed to load plans');
      const data = (await resp.json()) as { plans: SaasPlanRow[] };
      setPlans(data.plans ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to fetch plans');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      slug: '',
      name: '',
      tagline: '',
      description: '',
      monthlyPriceInr: '999',
      quarterlyPriceInr: '2699',
      halfYearlyPriceInr: '5099',
      annualPriceInr: '9999',
      lifetimePriceInr: '0',
      taxRatePercent: '18',
      trialDays: '14',
      graceDays: '7',
      isFree: false,
      isRecommended: false,
      isPublic: true,
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (p: SaasPlanRow) => {
    setEditing(p);
    setForm({
      slug: p.slug ?? '',
      name: p.name ?? '',
      tagline: p.tagline ?? '',
      description: p.description ?? '',
      monthlyPriceInr: String(p.monthlyPriceInr ?? 0),
      quarterlyPriceInr: String(p.quarterlyPriceInr ?? 0),
      halfYearlyPriceInr: String(p.halfYearlyPriceInr ?? 0),
      annualPriceInr: String(p.annualPriceInr ?? 0),
      lifetimePriceInr: String(p.lifetimePriceInr ?? 0),
      taxRatePercent: String(p.taxRatePercent ?? 18),
      trialDays: String(p.trialDays ?? 0),
      graceDays: String(p.graceDays ?? 0),
      isFree: Boolean(p.isFree),
      isRecommended: Boolean(p.isRecommended),
      isPublic: Boolean(p.isPublic),
      status: p.status ?? 'active',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        monthlyPriceInr: Number(form.monthlyPriceInr) || 0,
        quarterlyPriceInr: Number(form.quarterlyPriceInr) || 0,
        halfYearlyPriceInr: Number(form.halfYearlyPriceInr) || 0,
        annualPriceInr: Number(form.annualPriceInr) || 0,
        lifetimePriceInr: Number(form.lifetimePriceInr) || 0,
        taxRatePercent: Number(form.taxRatePercent) || 18,
        trialDays: Number(form.trialDays) || 0,
        graceDays: Number(form.graceDays) || 0,
      };
      const resp = editing
        ? await authFetch(`/api/super-admin/plans/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await authFetch('/api/super-admin/plans', { method: 'POST', body: JSON.stringify(payload) });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Failed to save plan');
      toast.success(editing ? `Plan updated (version incremented).` : `Plan "${form.name}" created.`);
      setModalOpen(false);
      void loadPlans();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Dynamic Versioned Plans</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">Edits increment the plan version snapshot without breaking existing subscribers.</p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          <span>Create Plan</span>
        </Button>
      </div>

      {loading ? (
        <Card><SkeletonRows rows={4} /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {plans.map((p) => (
            <Card key={p.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-base font-bold text-slate-900 dark:text-white">{p.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{p.slug} · v{p.version}</div>
                  </div>
                  <StatusLabel status={p.status} />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{p.tagline || p.description}</p>
                <div className="pt-1 font-mono tabular-nums space-y-0.5 text-xs">
                  <div className="text-lg font-bold text-slate-900 dark:text-white">
                    {p.isFree ? '₹0' : formatINR(p.monthlyPriceInr)}
                    <span className="text-[11px] font-normal text-slate-500"> / mo</span>
                  </div>
                  {!p.isFree && (
                    <div className="text-slate-500">
                      Qtr: {formatINR(p.quarterlyPriceInr)} · Yr: {formatINR(p.annualPriceInr)}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-400">
                    Trial {p.trialDays}d · Grace {p.graceDays}d · GST {p.taxRatePercent}%
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Layers className="h-3.5 w-3.5" />
                  {p.features.filter((f) => f.enabled).length} features
                </span>
                <Button variant="outline" size="sm" onClick={() => openEdit(p)}>Edit</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onOpenChange={setModalOpen} title={editing ? `Edit Plan: ${editing.name}` : 'Create Subscription Plan'} maxWidth="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Plan Name *</label>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Unique Slug *</label>
              <Input required disabled={Boolean(editing)} value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} placeholder="e.g. pro-plus" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Tagline</label>
              <Input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Description</label>
              <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Monthly Price (₹)</label>
              <Input type="number" min={0} value={form.monthlyPriceInr} onChange={(e) => setForm({ ...form, monthlyPriceInr: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Quarterly Price (₹)</label>
              <Input type="number" min={0} value={form.quarterlyPriceInr} onChange={(e) => setForm({ ...form, quarterlyPriceInr: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Half-Yearly Price (₹)</label>
              <Input type="number" min={0} value={form.halfYearlyPriceInr} onChange={(e) => setForm({ ...form, halfYearlyPriceInr: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Annual Price (₹)</label>
              <Input type="number" min={0} value={form.annualPriceInr} onChange={(e) => setForm({ ...form, annualPriceInr: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Trial Days</label>
              <Input type="number" min={0} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Grace Period (Days)</label>
              <Input type="number" min={0} value={form.graceDays} onChange={(e) => setForm({ ...form, graceDays: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">GST Tax Rate (%)</label>
              <Input type="number" min={0} max={50} value={form.taxRatePercent} onChange={(e) => setForm({ ...form, taxRatePercent: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Status</label>
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.isFree} onChange={(e) => setForm({ ...form, isFree: e.target.checked })} />
              <span>Free Forever Plan</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.isRecommended} onChange={(e) => setForm({ ...form, isRecommended: e.target.checked })} />
              <span>Recommended Badge</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.isPublic} onChange={(e) => setForm({ ...form, isPublic: e.target.checked })} />
              <span>Visible on Pricing Page</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : editing ? 'Save New Version' : 'Create Plan'}</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const FeaturesMatrixTab: React.FC = () => {
  const [plans, setPlans] = useState<SaasPlanRow[]>([]);
  const [features, setFeatures] = useState<FeatureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [limitDrafts, setLimitDrafts] = useState<Record<string, string>>({});

  // Edit feature modal state
  const [editingFeature, setEditingFeature] = useState<FeatureRow | null>(null);
  const [savingFeature, setSavingFeature] = useState(false);
  const [featureForm, setFeatureForm] = useState({
    name: '',
    description: '',
    category: 'core',
    valueType: 'boolean',
    defaultLimit: '-1',
    sortOrder: '0',
    globalEnabled: true,
  });

  // Quick tenant override modal state
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [tenants, setTenants] = useState<TenantOption[]>([]);
  const [savingOverride, setSavingOverride] = useState(false);
  const [overrideForm, setOverrideForm] = useState({
    orgId: '',
    featureKey: '',
    enabled: true,
    limitValue: '',
    reason: '',
  });

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    try {
      const [pResp, fResp] = await Promise.all([
        authFetch('/api/super-admin/plans'),
        authFetch('/api/super-admin/features'),
      ]);
      const pData = (await pResp.json()) as { plans: SaasPlanRow[] };
      const fData = (await fResp.json()) as { features: FeatureRow[] };
      setPlans(pData.plans ?? []);
      setFeatures(fData.features ?? []);
    } catch {
      toast.error('Failed to load feature matrix');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  const openOverrideModal = async () => {
    setOverrideOpen(true);
    setOverrideForm((prev) => ({
      ...prev,
      featureKey: prev.featureKey || features[0]?.key || '',
    }));
    if (tenants.length === 0) {
      try {
        const resp = await authFetch('/api/super-admin/tenants');
        if (resp.ok) {
          const data = (await resp.json()) as { tenants?: TenantOption[] };
          const list = data.tenants ?? [];
          setTenants(list);
          if (list[0]) {
            setOverrideForm((prev) => ({ ...prev, orgId: prev.orgId || String(list[0].id) }));
          }
        }
      } catch {
        toast.error('Could not load tenants list');
      }
    }
  };

  const openEditFeature = (f: FeatureRow) => {
    setEditingFeature(f);
    setFeatureForm({
      name: f.name ?? '',
      description: f.description ?? '',
      category: f.category ?? 'core',
      valueType: f.valueType === 'limit' ? 'limit' : 'boolean',
      defaultLimit: String(f.defaultLimit ?? -1),
      sortOrder: String(f.sortOrder ?? 0),
      globalEnabled: Boolean(f.globalEnabled),
    });
  };

  const saveFeatureEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFeature) return;
    setSavingFeature(true);
    try {
      const resp = await authFetch(`/api/super-admin/features/${editingFeature.key}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: featureForm.name.trim(),
          description: featureForm.description,
          category: featureForm.category,
          valueType: featureForm.valueType,
          defaultLimit: Number.isFinite(Number(featureForm.defaultLimit)) ? Math.trunc(Number(featureForm.defaultLimit)) : -1,
          sortOrder: Number.isFinite(Number(featureForm.sortOrder)) ? Math.max(0, Math.trunc(Number(featureForm.sortOrder))) : 0,
          globalEnabled: featureForm.globalEnabled,
        }),
      });
      const data = (await resp.json()) as { error?: string; feature?: FeatureRow };
      if (!resp.ok) throw new Error(data.error || 'Failed to update feature');
      if (data.feature) {
        setFeatures((prev) =>
          prev
            .map((f) => (f.key === editingFeature.key ? { ...f, ...data.feature } : f))
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
        );
      }
      toast.success(`Feature "${featureForm.name}" updated.`);
      setEditingFeature(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingFeature(false);
    }
  };

  const saveTenantOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideForm.orgId || !overrideForm.featureKey) {
      toast.error('Select both a business and a feature.');
      return;
    }
    setSavingOverride(true);
    try {
      const limitNum = overrideForm.limitValue.trim() === '' ? null : Math.trunc(Number(overrideForm.limitValue));
      const resp = await authFetch(`/api/super-admin/tenants/${overrideForm.orgId}/feature-override`, {
        method: 'PUT',
        body: JSON.stringify({
          featureKey: overrideForm.featureKey,
          enabled: overrideForm.enabled,
          limitValue: limitNum !== null && Number.isFinite(limitNum) ? limitNum : null,
          reason: overrideForm.reason.trim(),
        }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Failed to save tenant override');
      toast.success('Tenant feature override applied.');
      setOverrideOpen(false);
      setOverrideForm((prev) => ({ ...prev, limitValue: '', reason: '' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Override failed');
    } finally {
      setSavingOverride(false);
    }
  };

  const toggleGlobal = async (key: string, nextVal: boolean) => {
    try {
      const resp = await authFetch(`/api/super-admin/features/${key}/global`, {
        method: 'PATCH',
        body: JSON.stringify({ globalEnabled: nextVal }),
      });
      if (!resp.ok) throw new Error('Update failed');
      setFeatures((prev) => prev.map((f) => (f.key === key ? { ...f, globalEnabled: nextVal } : f)));
      toast.success(`Global flag "${key}" ${nextVal ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Toggle failed');
    }
  };

  const bulkToggleCategory = async (targetEnabled: boolean) => {
    const keys = filteredFeatures.map((f) => f.key);
    if (keys.length === 0) return;
    try {
      const resp = await authFetch('/api/super-admin/features/bulk-global', {
        method: 'POST',
        body: JSON.stringify({ keys, globalEnabled: targetEnabled }),
      });
      if (!resp.ok) throw new Error('Bulk update failed');
      const keySet = new Set(keys);
      setFeatures((prev) => prev.map((f) => (keySet.has(f.key) ? { ...f, globalEnabled: targetEnabled } : f)));
      toast.success(`${keys.length} feature(s) ${targetEnabled ? 'enabled' : 'disabled'} globally.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk toggle failed');
    }
  };

  const togglePlanFeature = async (planId: number, featureKey: string, enabled: boolean, limitValue = -1) => {
    try {
      const resp = await authFetch(`/api/super-admin/plans/${planId}/features`, {
        method: 'PUT',
        body: JSON.stringify({ featureKey, enabled, limitValue }),
      });
      if (!resp.ok) throw new Error('Failed to update plan feature');
      setPlans((prev) =>
        prev.map((p) => {
          if (p.id !== planId) return p;
          const exists = p.features.some((pf) => pf.featureKey === featureKey);
          const nextFeatures = exists
            ? p.features.map((pf) => (pf.featureKey === featureKey ? { ...pf, enabled, limitValue } : pf))
            : [...p.features, { id: Date.now(), planId, featureKey, enabled, limitValue }];
          return { ...p, features: nextFeatures };
        }),
      );
      toast.success('Feature entitlement updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const filteredFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return features.filter((f) => {
      const catOk = category === 'all' || f.category === category;
      const qOk = !q || f.name.toLowerCase().includes(q) || f.key.toLowerCase().includes(q) || (f.description || '').toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [features, search, category]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <SlidersHorizontal className="h-4 w-4 text-indigo-500 shrink-0" />
          <span>Every app feature, quota limit, and global kill switch is live-enforced on server and client.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void openOverrideModal()}>
            <UserCog className="h-3.5 w-3.5" />
            <span>Tenant Override</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => void bulkToggleCategory(true)}>
            Enable Shown ({filteredFeatures.length})
          </Button>
          <Button variant="outline" size="sm" onClick={() => void bulkToggleCategory(false)}>
            Disable Shown
          </Button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FEATURE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 rounded text-xs font-medium capitalize transition-colors border ${
                category === cat
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter features or keys..."
            className="pl-8"
          />
        </div>
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <SkeletonRows rows={8} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4 min-w-[260px]">Feature &amp; Key</th>
                  <th className="py-3 px-3 text-center whitespace-nowrap">Global</th>
                  {plans.map((p) => (
                    <th key={p.id} className="py-3 px-3 text-center whitespace-nowrap">{p.name}</th>
                  ))}
                  <th className="py-3 px-3 text-right whitespace-nowrap">Edit</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {filteredFeatures.length === 0 ? (
                  <tr>
                    <td colSpan={plans.length + 3} className="py-8 text-center text-xs text-slate-500">
                      No features match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredFeatures.map((f) => (
                    <tr key={f.key} className={TABLE_ROW}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100 text-sm flex items-center gap-2">
                          <span>{f.name}</span>
                          {!f.globalEnabled && (
                            <span className="text-[10px] font-medium uppercase tracking-wide text-rose-600 dark:text-rose-400">
                              off
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {f.key} · {f.category}
                          {f.valueType === 'limit' ? ' · quota' : ''}
                        </div>
                        {f.description && (
                          <div className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">{f.description}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(f.globalEnabled)}
                          onChange={(e) => void toggleGlobal(f.key, e.target.checked)}
                          className="h-4 w-4 accent-indigo-600 cursor-pointer"
                          title="Global kill switch"
                        />
                      </td>
                      {plans.map((p) => {
                        const pf = p.features.find((item) => item.featureKey === f.key);
                        const isOn = Boolean(pf?.enabled);
                        const draftKey = `${p.id}:${f.key}`;
                        const currentLimit = pf?.limitValue ?? f.defaultLimit ?? -1;
                        const draftVal = limitDrafts[draftKey] ?? String(currentLimit);
                        return (
                          <td key={p.id} className="py-2.5 px-3 text-center align-middle">
                            <div className="flex flex-col items-center gap-1">
                              <input
                                type="checkbox"
                                checked={isOn}
                                disabled={!f.globalEnabled}
                                onChange={(e) => void togglePlanFeature(p.id, f.key, e.target.checked, currentLimit)}
                                className="h-4 w-4 accent-indigo-600 cursor-pointer disabled:opacity-40"
                              />
                              {f.valueType === 'limit' && (
                                <input
                                  type="number"
                                  min={-1}
                                  disabled={!f.globalEnabled}
                                  value={draftVal}
                                  onChange={(e) => setLimitDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))}
                                  onBlur={() => {
                                    const raw = limitDrafts[draftKey];
                                    if (raw === undefined) return;
                                    const parsedNum = Math.trunc(Number(raw));
                                    if (Number.isFinite(parsedNum) && parsedNum >= -1 && parsedNum !== currentLimit) {
                                      void togglePlanFeature(p.id, f.key, isOn, parsedNum);
                                    }
                                    setLimitDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[draftKey];
                                      return next;
                                    });
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      (e.target as HTMLInputElement).blur();
                                    }
                                  }}
                                  title="-1 for unlimited"
                                  className="w-16 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40"
                                />
                              )}
                            </div>
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => openEditFeature(f)} title="Edit feature settings">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[11px] text-slate-500">Tip: For quota rows, enter <span className="font-mono">-1</span> for unlimited. Inline limits save automatically on blur or Enter.</p>

      <Modal
        open={Boolean(editingFeature)}
        onOpenChange={(open) => {
          if (!open) setEditingFeature(null);
        }}
        title={editingFeature ? `Edit Feature: ${editingFeature.key}` : 'Edit Feature'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={saveFeatureEdit} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Display Name *</label>
            <Input required value={featureForm.name} onChange={(e) => setFeatureForm({ ...featureForm, name: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Description</label>
            <Textarea value={featureForm.description} onChange={(e) => setFeatureForm({ ...featureForm, description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Category</label>
              <Select value={featureForm.category} onChange={(e) => setFeatureForm({ ...featureForm, category: e.target.value })}>
                {FEATURE_CATEGORIES.filter((c) => c !== 'all').map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Value Type</label>
              <Select value={featureForm.valueType} onChange={(e) => setFeatureForm({ ...featureForm, valueType: e.target.value })}>
                <option value="boolean">On/Off Flag</option>
                <option value="limit">Numeric Quota Limit</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Limit (-1 = unlimited)</label>
              <Input type="number" min={-1} value={featureForm.defaultLimit} onChange={(e) => setFeatureForm({ ...featureForm, defaultLimit: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Sort Order</label>
              <Input type="number" min={0} value={featureForm.sortOrder} onChange={(e) => setFeatureForm({ ...featureForm, sortOrder: e.target.value })} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs pt-1">
            <input
              type="checkbox"
              checked={featureForm.globalEnabled}
              onChange={(e) => setFeatureForm({ ...featureForm, globalEnabled: e.target.checked })}
            />
            <span>Globally Enabled (uncheck to disable for every business immediately)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditingFeature(null)}>Cancel</Button>
            <Button type="submit" disabled={savingFeature}>
              <Save className="h-3.5 w-3.5" />
              <span>{savingFeature ? 'Saving...' : 'Save Feature'}</span>
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={overrideOpen} onOpenChange={setOverrideOpen} title="Quick Tenant Feature Override" maxWidth="max-w-lg">
        <form onSubmit={saveTenantOverride} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Business / Tenant *</label>
            <Select required value={overrideForm.orgId} onChange={(e) => setOverrideForm({ ...overrideForm, orgId: e.target.value })}>
              <option value="">Select a business...</option>
              {tenants.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.name}{t.planName ? ` (${t.planName})` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Feature *</label>
            <Select required value={overrideForm.featureKey} onChange={(e) => setOverrideForm({ ...overrideForm, featureKey: e.target.value })}>
              <option value="">Select a feature...</option>
              {features.map((f) => (
                <option key={f.key} value={f.key}>{f.name} ({f.key})</option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Custom Limit (optional, -1 = unlimited)</label>
              <Input
                type="number"
                min={-1}
                value={overrideForm.limitValue}
                onChange={(e) => setOverrideForm({ ...overrideForm, limitValue: e.target.value })}
                placeholder="Keep plan default"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={overrideForm.enabled}
                  onChange={(e) => setOverrideForm({ ...overrideForm, enabled: e.target.checked })}
                />
                <span>Force Enabled for Tenant</span>
              </label>
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Admin Note / Reason</label>
            <Input
              value={overrideForm.reason}
              onChange={(e) => setOverrideForm({ ...overrideForm, reason: e.target.value })}
              placeholder="e.g. Custom enterprise agreement"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOverrideOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={savingOverride}>
              <Save className="h-3.5 w-3.5" />
              <span>{savingOverride ? 'Applying...' : 'Apply Override'}</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
