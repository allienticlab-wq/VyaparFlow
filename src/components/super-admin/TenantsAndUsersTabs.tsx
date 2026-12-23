import {
  Download,
  Flag,
  Gift,
  KeyRound,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  StickyNote,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../../lib/firebase.ts';
import { formatINR } from '../../shared/gst.ts';
import { Button, Card, Input, Modal, Select, SkeletonRows, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW, Textarea } from '../ui/primitives.tsx';

interface TenantRow {
  id: number;
  name: string;
  legalName: string;
  gstin: string;
  city: string;
  status: string;
  suspendedReason: string;
  customLimits: Record<string, number> | null;
  createdAt: string;
  owner: { id: number; name: string; email: string; isActive: boolean; lastLoginAt: string | null } | null;
  subscription: {
    id: number;
    planId: string;
    billingCycle: string;
    status: string;
    priceInr: number;
    currentPeriodEnd: string;
    isComplimentary: boolean;
  } | null;
  memberCount: number;
  invoiceCount: number;
  totalPaidInr: number;
  pendingDueInr: number;
  notesCount: number;
  overrideCount: number;
}

interface TenantDetails {
  history: Array<{ id: number; eventType: string; fromPlanId: string; toPlanId: string; toStatus: string; actorEmail: string; notes: string; createdAt: string }>;
  notes: Array<{ id: number; authorEmail: string; note: string; createdAt: string }>;
  overrides: Array<{ id: number; featureKey: string; enabled: boolean; limitValue: number | null; reason: string; updatedBy: string }>;
  members: Array<{ id: number; email: string; displayName: string; role: string; status: string }>;
}

interface UserDirectoryRow {
  id: number;
  uid: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  isActive: boolean;
  isFlagged: boolean;
  flagReason: string;
  flaggedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  workspaces: Array<{ orgId: number; orgName: string; role: string; status: string }>;
  activeSessionCount: number;
}

export const TenantsTab: React.FC = () => {
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [availablePlans, setAvailablePlans] = useState<Array<{ slug: string; name: string }>>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    ownerName: '',
    ownerEmail: '',
    businessName: '',
    gstin: '',
    city: '',
    planId: 'free',
    tempPassword: '',
  });

  const [editPlanTenant, setEditPlanTenant] = useState<TenantRow | null>(null);
  const [editPlanForm, setEditPlanForm] = useState({
    planId: 'starter',
    billingCycle: 'monthly',
    status: 'active',
    priceInr: '',
    extendDays: '',
    isComplimentary: false,
    notes: '',
  });

  const [selectedTenant, setSelectedTenant] = useState<TenantRow | null>(null);
  const [details, setDetails] = useState<TenantDetails | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [overrideForm, setOverrideForm] = useState({ featureKey: 'ai_features', enabled: true, limitValue: '', reason: '' });

  const [compTenant, setCompTenant] = useState<TenantRow | null>(null);
  const [compForm, setCompForm] = useState({ planId: 'growth', days: '30', reason: 'VIP / Partner complimentary access' });

  const [limitsTenant, setLimitsTenant] = useState<TenantRow | null>(null);
  const [limitsForm, setLimitsForm] = useState({ invoicesPerMonth: '', teamUsers: '', branches: '', warehouses: '' });

  const loadTenants = useCallback(async () => {
    setLoading(true);
    try {
      const [tResp, pResp] = await Promise.all([
        authFetch('/api/super-admin/tenants'),
        authFetch('/api/super-admin/plans'),
      ]);
      if (tResp.ok) {
        const data = (await tResp.json()) as { tenants: TenantRow[] };
        setTenants(data.tenants ?? []);
      }
      if (pResp.ok) {
        const pd = (await pResp.json()) as { plans: Array<{ slug: string; name: string }> };
        setAvailablePlans(pd.plans ?? []);
      }
    } catch {
      toast.error('Unable to fetch businesses');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tenants.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.gstin.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        (t.owner?.email || '').toLowerCase().includes(q) ||
        (t.owner?.name || '').toLowerCase().includes(q)
      );
    });
  }, [tenants, search, statusFilter]);

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const resp = await authFetch('/api/super-admin/tenants', { method: 'POST', body: JSON.stringify(createForm) });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Failed to create business');
      toast.success(`Business "${createForm.businessName}" created.`);
      setCreateOpen(false);
      setCreateForm({ ownerName: '', ownerEmail: '', businessName: '', gstin: '', city: '', planId: 'free', tempPassword: '' });
      void loadTenants();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Create failed');
    } finally {
      setCreating(false);
    }
  };

  const handleEditPlanSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPlanTenant) return;
    try {
      const payload: Record<string, unknown> = {
        planId: editPlanForm.planId,
        billingCycle: editPlanForm.billingCycle,
        status: editPlanForm.status,
        isComplimentary: editPlanForm.isComplimentary,
        notes: editPlanForm.notes,
      };
      if (editPlanForm.priceInr.trim() !== '') payload['priceInr'] = Number(editPlanForm.priceInr);
      if (editPlanForm.extendDays.trim() !== '') payload['extendDays'] = Number(editPlanForm.extendDays);

      const resp = await authFetch(`/api/super-admin/tenants/${editPlanTenant.id}/plan`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Failed to update customer plan');
      toast.success(`Updated plan for ${editPlanTenant.name}.`);
      setEditPlanTenant(null);
      void loadTenants();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Plan edit failed');
    }
  };

  const handleStatusChange = async (tenant: TenantRow, nextStatus: 'active' | 'suspended' | 'blocked' | 'archived') => {
    const reason = nextStatus === 'suspended' || nextStatus === 'blocked' ? `Updated by Super Admin (${nextStatus})` : '';
    const resp = await authFetch(`/api/super-admin/tenants/${tenant.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, reason }),
    });
    if (!resp.ok) {
      toast.error('Failed to update status');
      return;
    }
    toast.success(`${tenant.name} marked ${nextStatus}.`);
    void loadTenants();
  };

  const openDetails = async (tenant: TenantRow) => {
    setSelectedTenant(tenant);
    setDetails(null);
    const resp = await authFetch(`/api/super-admin/tenants/${tenant.id}/details`);
    if (resp.ok) setDetails(await resp.json());
  };

  const handleAddNote = async () => {
    if (!selectedTenant || !noteInput.trim()) return;
    const resp = await authFetch(`/api/super-admin/tenants/${selectedTenant.id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note: noteInput.trim() }),
    });
    if (resp.ok) {
      setNoteInput('');
      toast.success('Internal note added.');
      void openDetails(selectedTenant);
      void loadTenants();
    }
  };

  const handleSaveOverride = async () => {
    if (!selectedTenant) return;
    const resp = await authFetch(`/api/super-admin/tenants/${selectedTenant.id}/feature-override`, {
      method: 'PUT',
      body: JSON.stringify({
        featureKey: overrideForm.featureKey.trim(),
        enabled: overrideForm.enabled,
        limitValue: overrideForm.limitValue.trim() ? Number(overrideForm.limitValue) : null,
        reason: overrideForm.reason.trim(),
      }),
    });
    if (resp.ok) {
      toast.success('Feature override saved.');
      void openDetails(selectedTenant);
    }
  };

  const handleGrantComplimentary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compTenant) return;
    const resp = await authFetch(`/api/super-admin/tenants/${compTenant.id}/complimentary`, {
      method: 'POST',
      body: JSON.stringify({ planId: compForm.planId, days: Number(compForm.days) || 30, reason: compForm.reason }),
    });
    if (resp.ok) {
      toast.success(`Complimentary ${compForm.planId.toUpperCase()} granted to ${compTenant.name}.`);
      setCompTenant(null);
      void loadTenants();
    }
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!limitsTenant) return;
    const customLimits: Record<string, number> = {};
    for (const [k, v] of Object.entries(limitsForm)) {
      if (v.trim() !== '' && Number.isFinite(Number(v))) customLimits[k] = Number(v);
    }
    const resp = await authFetch(`/api/super-admin/tenants/${limitsTenant.id}/limits`, {
      method: 'PATCH',
      body: JSON.stringify({ customLimits }),
    });
    if (resp.ok) {
      toast.success(`Custom usage limits saved for ${limitsTenant.name}.`);
      setLimitsTenant(null);
      void loadTenants();
    }
  };

  const handleExportCsv = () => {
    const header = ['ID', 'Business', 'Owner', 'Email', 'Plan', 'SubStatus', 'AccountStatus', 'Paid INR', 'Pending INR'];
    const rows = filtered.map((t) => [
      t.id,
      `"${t.name.replace(/"/g, '""')}"`,
      `"${(t.owner?.name || '').replace(/"/g, '""')}"`,
      t.owner?.email || '',
      t.subscription?.planId || 'free',
      t.subscription?.status || 'none',
      t.status,
      t.totalPaidInr,
      t.pendingDueInr,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vyaparflow-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer, owner, email, GSTIN..." className="pl-9" />
          </div>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-44">
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="blocked">Blocked</option>
            <option value="deletion_requested">Deletion Requested</option>
            <option value="archived">Archived</option>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            <span>Add Customer</span>
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        {loading ? <SkeletonRows rows={6} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4">Customer Business</th>
                  <th className="py-3 px-4">Owner</th>
                  <th className="py-3 px-4">Plan &amp; Status</th>
                  <th className="py-3 px-4 text-right">Usage</th>
                  <th className="py-3 px-4 text-right">Collected</th>
                  <th className="py-3 px-4">Admin Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {filtered.length === 0 ? (
                  <tr><td colSpan={6} className="py-10 text-center text-sm text-slate-500">No customers match this filter.</td></tr>
                ) : (
                  filtered.map((t) => (
                    <tr key={t.id} className={TABLE_ROW}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{t.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{t.city || 'India'} {t.gstin ? `· ${t.gstin}` : ''}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-sm text-slate-800 dark:text-slate-200">{t.owner?.name || '—'}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{t.owner?.email || '—'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold uppercase text-indigo-700 dark:text-indigo-400">
                            {t.subscription?.planId || 'free'}
                          </span>
                          <StatusLabel status={t.status || 'active'} />
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t.subscription?.status || 'none'} · {t.subscription?.billingCycle || 'monthly'}
                          {t.subscription?.isComplimentary ? ' · Complimentary' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        <div>{t.invoiceCount} inv</div>
                        <div className="text-slate-500">{t.memberCount} users</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{formatINR(t.totalPaidInr)}</div>
                        {t.pendingDueInr > 0 && <div className="text-amber-600 dark:text-amber-400">Due {formatINR(t.pendingDueInr)}</div>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            onClick={() => {
                              setEditPlanTenant(t);
                              setEditPlanForm({
                                planId: t.subscription?.planId || 'free',
                                billingCycle: t.subscription?.billingCycle || 'monthly',
                                status: t.subscription?.status || 'active',
                                priceInr: String(t.subscription?.priceInr ?? ''),
                                extendDays: '',
                                isComplimentary: Boolean(t.subscription?.isComplimentary),
                                notes: '',
                              });
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit Plan</span>
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => openDetails(t)} title="Notes & feature overrides">
                            <StickyNote className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setCompTenant(t);
                              setCompForm({ planId: t.subscription?.planId || 'growth', days: '30', reason: 'Complimentary access grant' });
                            }}
                            title="Grant complimentary plan"
                          >
                            <Gift className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setLimitsTenant(t);
                              setLimitsForm({
                                invoicesPerMonth: t.customLimits?.invoicesPerMonth?.toString() || '',
                                teamUsers: t.customLimits?.teamUsers?.toString() || '',
                                branches: t.customLimits?.branches?.toString() || '',
                                warehouses: t.customLimits?.warehouses?.toString() || '',
                              });
                            }}
                            title="Custom usage limits"
                          >
                            <Settings2 className="h-3.5 w-3.5" />
                          </Button>
                          {t.status === 'active' ? (
                            <Button variant="ghost" size="sm" onClick={() => handleStatusChange(t, 'suspended')} className="text-amber-600" title="Suspend workspace">
                              <ShieldAlert className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <Button variant="ghost" size="sm" onClick={() => handleStatusChange(t, 'active')} className="text-emerald-600" title="Reactivate workspace">
                              <UserCheck className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Edit Customer Plan Modal */}
      <Modal
        open={Boolean(editPlanTenant)}
        onOpenChange={(o) => !o && setEditPlanTenant(null)}
        title={`Edit Plan: ${editPlanTenant?.name || ''}`}
        description="Directly change the customer's subscription tier, billing cycle, status, custom price, or extend validity."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleEditPlanSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Plan Tier</label>
              <Select value={editPlanForm.planId} onChange={(e) => setEditPlanForm({ ...editPlanForm, planId: e.target.value })}>
                {(availablePlans.length > 0 ? availablePlans : [{ slug: 'free', name: 'Free' }, { slug: 'starter', name: 'Starter' }, { slug: 'growth', name: 'Growth' }, { slug: 'enterprise', name: 'Enterprise' }]).map((p) => (
                  <option key={p.slug} value={p.slug}>{p.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Billing Cycle</label>
              <Select value={editPlanForm.billingCycle} onChange={(e) => setEditPlanForm({ ...editPlanForm, billingCycle: e.target.value })}>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="half_yearly">Half-Yearly</option>
                <option value="annual">Annual</option>
                <option value="lifetime">Lifetime</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Subscription Status</label>
              <Select value={editPlanForm.status} onChange={(e) => setEditPlanForm({ ...editPlanForm, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="trialing">Trialing</option>
                <option value="grace_period">Grace Period</option>
                <option value="past_due">Past Due</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
                <option value="suspended">Suspended</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Custom Price Override (₹)</label>
              <Input type="number" min={0} placeholder="Leave blank for plan default" value={editPlanForm.priceInr} onChange={(e) => setEditPlanForm({ ...editPlanForm, priceInr: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Extend Validity By (Days, Optional)</label>
              <Input type="number" min={1} max={3650} placeholder="e.g. 30, 90, 365" value={editPlanForm.extendDays} onChange={(e) => setEditPlanForm({ ...editPlanForm, extendDays: e.target.value })} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={editPlanForm.isComplimentary} onChange={(e) => setEditPlanForm({ ...editPlanForm, isComplimentary: e.target.checked })} />
            <span>Mark as complimentary (no payment required)</span>
          </label>
          <Textarea placeholder="Audit note / reason for plan change..." value={editPlanForm.notes} onChange={(e) => setEditPlanForm({ ...editPlanForm, notes: e.target.value })} />
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setEditPlanTenant(null)}>Cancel</Button>
            <Button type="submit">Save Plan Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Create Customer Modal */}
      <Modal open={createOpen} onOpenChange={setCreateOpen} title="Add New Customer Business">
        <form onSubmit={handleCreateTenant} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Business Name *</label><Input required value={createForm.businessName} onChange={(e) => setCreateForm({ ...createForm, businessName: e.target.value })} /></div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Owner Name *</label><Input required value={createForm.ownerName} onChange={(e) => setCreateForm({ ...createForm, ownerName: e.target.value })} /></div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Owner Email *</label><Input required type="email" value={createForm.ownerEmail} onChange={(e) => setCreateForm({ ...createForm, ownerEmail: e.target.value })} /></div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Initial Plan</label>
              <Select value={createForm.planId} onChange={(e) => setCreateForm({ ...createForm, planId: e.target.value })}>
                <option value="free">Free</option><option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option>
              </Select>
            </div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">GSTIN</label><Input value={createForm.gstin} onChange={(e) => setCreateForm({ ...createForm, gstin: e.target.value.toUpperCase() })} /></div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">City</label><Input value={createForm.city} onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={creating}>{creating ? 'Creating...' : 'Create Customer'}</Button>
          </div>
        </form>
      </Modal>

      {/* Tenant Details / Notes / Overrides Modal */}
      <Modal open={Boolean(selectedTenant)} onOpenChange={(o) => !o && setSelectedTenant(null)} title={selectedTenant ? `Manage: ${selectedTenant.name}` : 'Details'} maxWidth="max-w-3xl">
        {!details ? <SkeletonRows rows={4} /> : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => selectedTenant && handleStatusChange(selectedTenant, 'active')}>Activate</Button>
              <Button size="sm" variant="outline" onClick={() => selectedTenant && handleStatusChange(selectedTenant, 'suspended')}>Suspend</Button>
              <Button size="sm" variant="outline" onClick={() => selectedTenant && handleStatusChange(selectedTenant, 'archived')}>Archive</Button>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Feature Overrides</h4>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-2">
                <Input value={overrideForm.featureKey} onChange={(e) => setOverrideForm({ ...overrideForm, featureKey: e.target.value })} placeholder="feature_key" />
                <Select value={overrideForm.enabled ? 'on' : 'off'} onChange={(e) => setOverrideForm({ ...overrideForm, enabled: e.target.value === 'on' })}>
                  <option value="on">Enable</option><option value="off">Disable</option>
                </Select>
                <Input value={overrideForm.limitValue} onChange={(e) => setOverrideForm({ ...overrideForm, limitValue: e.target.value })} placeholder="Limit (-1 unlim)" />
                <Button size="sm" onClick={handleSaveOverride}>Save Override</Button>
              </div>
              {details.overrides.length > 0 && (
                <div className="space-y-1 text-xs">
                  {details.overrides.map((ov) => (
                    <div key={ov.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-1.5 dark:border-slate-800">
                      <span className="font-mono">{ov.featureKey}</span>
                      <span className={ov.enabled ? 'text-emerald-600' : 'text-red-600'}>{ov.enabled ? 'Enabled' : 'Disabled'} {ov.limitValue !== null ? `(limit ${ov.limitValue})` : ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Internal Admin Notes</h4>
              <div className="flex gap-2 mb-2">
                <Input value={noteInput} onChange={(e) => setNoteInput(e.target.value)} placeholder="Add internal note..." />
                <Button size="sm" onClick={handleAddNote}>Add</Button>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {details.notes.map((n) => (
                  <div key={n.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/70">
                    <div>{n.note}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{n.authorEmail} · {new Date(n.createdAt).toLocaleString()}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Subscription History</h4>
              <div className="space-y-1 max-h-40 overflow-y-auto text-xs">
                {details.history.length === 0 ? <p className="text-slate-400">No history recorded yet.</p> : details.history.map((h) => (
                  <div key={h.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-1.5 dark:border-slate-800">
                    <span className="font-medium capitalize">{h.eventType.replace(/_/g, ' ')}: {h.fromPlanId || '—'} → {h.toPlanId || '—'}</span>
                    <span className="text-slate-400">{h.actorEmail} · {new Date(h.createdAt).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Complimentary Grant Modal */}
      <Modal open={Boolean(compTenant)} onOpenChange={(o) => !o && setCompTenant(null)} title="Grant Complimentary Plan" maxWidth="max-w-md">
        <form onSubmit={handleGrantComplimentary} className="space-y-3">
          <Select value={compForm.planId} onChange={(e) => setCompForm({ ...compForm, planId: e.target.value })}>
            <option value="starter">Starter</option><option value="growth">Growth</option><option value="enterprise">Enterprise</option>
          </Select>
          <Input type="number" min={1} max={3650} value={compForm.days} onChange={(e) => setCompForm({ ...compForm, days: e.target.value })} placeholder="Days" />
          <Textarea value={compForm.reason} onChange={(e) => setCompForm({ ...compForm, reason: e.target.value })} placeholder="Reason" />
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setCompTenant(null)}>Cancel</Button><Button type="submit">Grant</Button></div>
        </form>
      </Modal>

      {/* Custom Usage Limits Modal */}
      <Modal open={Boolean(limitsTenant)} onOpenChange={(o) => !o && setLimitsTenant(null)} title="Custom Usage Limits" maxWidth="max-w-md">
        <form onSubmit={handleSaveLimits} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Invoices / Month</label><Input type="number" value={limitsForm.invoicesPerMonth} onChange={(e) => setLimitsForm({ ...limitsForm, invoicesPerMonth: e.target.value })} /></div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Team Users</label><Input type="number" value={limitsForm.teamUsers} onChange={(e) => setLimitsForm({ ...limitsForm, teamUsers: e.target.value })} /></div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Branches</label><Input type="number" value={limitsForm.branches} onChange={(e) => setLimitsForm({ ...limitsForm, branches: e.target.value })} /></div>
            <div><label className="text-xs font-medium text-slate-600 dark:text-slate-400">Warehouses</label><Input type="number" value={limitsForm.warehouses} onChange={(e) => setLimitsForm({ ...limitsForm, warehouses: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setLimitsTenant(null)}>Cancel</Button><Button type="submit">Save Limits</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const UsersTab: React.FC = () => {
  const [usersList, setUsersList] = useState<UserDirectoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'flagged' | 'inactive'>('all');
  const [flagTarget, setFlagTarget] = useState<UserDirectoryRow | null>(null);
  const [flagReason, setFlagReason] = useState('');
  const [flagDeactivate, setFlagDeactivate] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await authFetch('/api/super-admin/users');
      if (resp.ok) {
        const data = (await resp.json()) as { users: UserDirectoryRow[] };
        setUsersList(data.users ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleFlagSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagTarget) return;
    const resp = await authFetch(`/api/super-admin/users/${flagTarget.id}/flag`, {
      method: 'PATCH',
      body: JSON.stringify({ isFlagged: true, flagReason: flagReason.trim() || 'Flagged by Admin', deactivate: flagDeactivate }),
    });
    const d = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      toast.error(d.error || 'Failed to flag user');
      return;
    }
    toast.success(`${flagTarget.email} flagged.`);
    setFlagTarget(null);
    setFlagReason('');
    setFlagDeactivate(false);
    void loadUsers();
  };

  const handleUnflag = async (u: UserDirectoryRow) => {
    const resp = await authFetch(`/api/super-admin/users/${u.id}/flag`, {
      method: 'PATCH',
      body: JSON.stringify({ isFlagged: false, flagReason: '' }),
    });
    if (resp.ok) {
      toast.success(`Cleared flag on ${u.email}.`);
      void loadUsers();
    }
  };

  const handleToggleActive = async (u: UserDirectoryRow) => {
    const resp = await authFetch(`/api/super-admin/users/${u.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    const d = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      toast.error(d.error || 'Status update failed');
      return;
    }
    toast.success(`${u.email} ${u.isActive ? 'deactivated' : 'reactivated'}.`);
    void loadUsers();
  };

  const handleRevoke = async (userId: number, email: string) => {
    const resp = await authFetch(`/api/super-admin/users/${userId}/revoke-sessions`, { method: 'POST' });
    if (resp.ok) {
      toast.success(`Sessions revoked for ${email}.`);
      void loadUsers();
    }
  };

  const filtered = usersList.filter((u) => {
    if (filterMode === 'flagged' && !u.isFlagged) return false;
    if (filterMode === 'inactive' && u.isActive) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  const flaggedCount = usersList.filter((u) => u.isFlagged).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users by name or email..." className="pl-9" />
          </div>
          <Select value={filterMode} onChange={(e) => setFilterMode(e.target.value as 'all' | 'flagged' | 'inactive')} className="w-44">
            <option value="all">All Users ({usersList.length})</option>
            <option value="flagged">Flagged ({flaggedCount})</option>
            <option value="inactive">Deactivated</option>
          </Select>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Users className="h-4 w-4" />
          <span>{flaggedCount} flagged accounts</span>
        </div>
      </div>

      <Card className="overflow-hidden">
        {loading ? <SkeletonRows rows={6} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Businesses &amp; Roles</th>
                  <th className="py-3 px-4">Status / Flag</th>
                  <th className="py-3 px-4 text-right">Sessions</th>
                  <th className="py-3 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {filtered.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-sm text-slate-500">No users match this filter.</td></tr>
                ) : (
                  filtered.map((u) => (
                    <tr key={u.id} className={TABLE_ROW}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {u.name} {u.isPlatformAdmin && <span className="ml-1 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">ADMIN</span>}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {u.workspaces.length === 0 ? '—' : u.workspaces.map((w) => `${w.orgName} (${w.role})`).join(', ')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <StatusLabel status={u.isActive ? 'active' : 'suspended'} />
                          {u.isFlagged && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                              <Flag className="h-3 w-3" />
                              Flagged
                            </span>
                          )}
                        </div>
                        {u.isFlagged && u.flagReason && (
                          <div className="text-[11px] text-red-500 truncate max-w-[200px]">{u.flagReason}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">{u.activeSessionCount}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1.5">
                          {u.isFlagged ? (
                            <Button variant="outline" size="sm" onClick={() => handleUnflag(u)}>
                              Clear Flag
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setFlagTarget(u);
                                setFlagReason('');
                                setFlagDeactivate(false);
                              }}
                              className="text-red-600"
                            >
                              <Flag className="h-3.5 w-3.5" />
                              <span>Flag</span>
                            </Button>
                          )}
                          <Button variant="outline" size="sm" onClick={() => handleToggleActive(u)} title={u.isActive ? 'Deactivate user' : 'Activate user'}>
                            {u.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => handleRevoke(u.id, u.email)} title="Revoke active sessions">
                            <KeyRound className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={Boolean(flagTarget)} onOpenChange={(o) => !o && setFlagTarget(null)} title={`Flag User: ${flagTarget?.email || ''}`} maxWidth="max-w-md">
        <form onSubmit={handleFlagSubmit} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Reason for Flagging *</label>
            <Textarea required value={flagReason} onChange={(e) => setFlagReason(e.target.value)} placeholder="e.g. Suspicious billing activity, spam, chargeback dispute..." />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={flagDeactivate} onChange={(e) => setFlagDeactivate(e.target.checked)} className="h-4 w-4 accent-red-600" />
            <span>Also deactivate account and revoke all active sessions</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setFlagTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger">Confirm Flag</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
