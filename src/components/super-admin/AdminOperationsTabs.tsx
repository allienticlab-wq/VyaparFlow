import { CheckCircle2, CreditCard, Download, Flag, Inbox, Printer, Save, ShieldAlert, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../../lib/firebase.ts';
import { formatINR } from '../../shared/gst.ts';
import { Button, Card, Input, Select, SkeletonRows, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from '../ui/primitives.tsx';

export const GatewaysTab: React.FC = () => {
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const resp = await authFetch('/api/super-admin/settings');
    if (resp.ok) setSettings(await resp.json());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const resp = await authFetch('/api/super-admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      if (!resp.ok) throw new Error('Failed to save payment gateways');
      toast.success('Subscription payment gateways saved securely (encrypted at rest).');
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <Card><SkeletonRows rows={6} /></Card>;

  return (
    <form onSubmit={handleSave} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <CreditCard className="h-4 w-4 text-indigo-500" />
          <span>Configure gateways used to collect customer SaaS subscription payments. All secret keys are AES-256 encrypted server-side.</span>
        </div>
        <Button type="submit" disabled={saving}>
          <Save className="h-4 w-4" />
          <span>{saving ? 'Saving...' : 'Save Gateways'}</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* PayU */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">PayU India</h3>
              <p className="text-xs text-slate-500">UPI, Cards, NetBanking &amp; recurring subscription checkout</p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={Boolean(settings['payuEnabled'])} onChange={(e) => setSettings({ ...settings, payuEnabled: e.target.checked })} className="h-4 w-4 accent-indigo-600" />
              <span>Enabled</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Mode</label>
              <Select value={String(settings['payuMode'] ?? 'sandbox')} onChange={(e) => setSettings({ ...settings, payuMode: e.target.value })}>
                <option value="sandbox">Sandbox / Test</option>
                <option value="live">Live Production</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Merchant Key</label>
              <Input value={String(settings['payuMerchantKey'] ?? '')} onChange={(e) => setSettings({ ...settings, payuMerchantKey: e.target.value })} placeholder="gtKFFx" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Merchant Salt ({settings['hasPayuSalt'] ? 'Saved securely' : 'Not configured'})</label>
              <Input type="password" value={String(settings['payuMerchantSalt'] ?? '')} placeholder="Leave blank to keep existing salt" onChange={(e) => setSettings({ ...settings, payuMerchantSalt: e.target.value })} />
            </div>
          </div>
        </Card>

        {/* Zoho Payments */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Zoho Payments</h3>
              <p className="text-xs text-slate-500">Account-level subscription collection &amp; webhook verification</p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={Boolean(settings['zohoEnabled'])} onChange={(e) => setSettings({ ...settings, zohoEnabled: e.target.checked })} className="h-4 w-4 accent-indigo-600" />
              <span>Enabled</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Mode</label>
              <Select value={String(settings['zohoMode'] ?? 'sandbox')} onChange={(e) => setSettings({ ...settings, zohoMode: e.target.value })}>
                <option value="sandbox">Sandbox / Test</option>
                <option value="live">Live Production</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Account ID</label>
              <Input value={String(settings['zohoAccountId'] ?? '')} onChange={(e) => setSettings({ ...settings, zohoAccountId: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">API Key ({settings['hasZohoApiKey'] ? 'Saved' : 'Not set'})</label>
              <Input type="password" value={String(settings['zohoApiKey'] ?? '')} placeholder="Leave blank to keep" onChange={(e) => setSettings({ ...settings, zohoApiKey: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Webhook Secret ({settings['hasZohoWebhookSecret'] ? 'Saved' : 'Not set'})</label>
              <Input type="password" value={String(settings['zohoWebhookSecret'] ?? '')} placeholder="Leave blank to keep" onChange={(e) => setSettings({ ...settings, zohoWebhookSecret: e.target.value })} />
            </div>
          </div>
        </Card>

        {/* PayGlocal */}
        <Card className="p-5 space-y-3 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">PayGlocal</h3>
              <p className="text-xs text-slate-500">PayCollect hosted checkout, global &amp; domestic cards, and webhook verification</p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={Boolean(settings['payglocalEnabled'])} onChange={(e) => setSettings({ ...settings, payglocalEnabled: e.target.checked })} className="h-4 w-4 accent-indigo-600" />
              <span>Enabled</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Mode</label>
              <Select value={String(settings['payglocalMode'] ?? 'sandbox')} onChange={(e) => setSettings({ ...settings, payglocalMode: e.target.value })}>
                <option value="sandbox">Sandbox / UAT</option>
                <option value="live">Live Production</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Merchant ID (MID)</label>
              <Input value={String(settings['payglocalMerchantId'] ?? '')} onChange={(e) => setSettings({ ...settings, payglocalMerchantId: e.target.value })} placeholder="Merchant ID" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">API Key ({settings['hasPayglocalApiKey'] ? 'Saved' : 'Not set'})</label>
              <Input type="password" value={String(settings['payglocalApiKey'] ?? '')} placeholder="Leave blank to keep" onChange={(e) => setSettings({ ...settings, payglocalApiKey: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Webhook Secret ({settings['hasPayglocalWebhookSecret'] ? 'Saved' : 'Not set'})</label>
              <Input type="password" value={String(settings['payglocalWebhookSecret'] ?? '')} placeholder="Leave blank to keep" onChange={(e) => setSettings({ ...settings, payglocalWebhookSecret: e.target.value })} />
            </div>
          </div>
        </Card>
      </div>
    </form>
  );
};

export const RequestsTab: React.FC<{ onOpenTickets: () => void }> = ({ onOpenTickets }) => {
  const [data, setData] = useState<{
    deletionRequests: Array<{ id: number; name: string; city: string; deletionRequestedAt: string | null }>;
    pendingInvoices: Array<{ id: number; receiptNumber: string; orgName: string; planId: string; billingCycle: string; totalInr: number; status: string }>;
    openTickets: Array<{ id: number; ticketNumber: string; orgName: string; subject: string; category: string; priority: string; status: string }>;
    flaggedUsers: Array<{ id: number; name: string; email: string; isActive: boolean; flagReason: string; flaggedAt: string | null }>;
  } | null>(null);

  const load = useCallback(async () => {
    const resp = await authFetch('/api/super-admin/requests');
    if (resp.ok) setData(await resp.json());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDeletionDecision = async (orgId: number, decision: 'approve' | 'reject') => {
    const resp = await authFetch(`/api/super-admin/requests/deletion/${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    if (resp.ok) {
      toast.success(decision === 'approve' ? 'Deletion approved — workspace archived.' : 'Deletion rejected — workspace restored.');
      void load();
    }
  };

  const handleMarkPaid = async (invoiceId: number) => {
    const resp = await authFetch(`/api/super-admin/invoices/${invoiceId}/mark-paid`, { method: 'POST', body: JSON.stringify({}) });
    if (resp.ok) {
      toast.success('Payment verified and customer subscription activated.');
      void load();
    }
  };

  const handleUnflag = async (userId: number) => {
    const resp = await authFetch(`/api/super-admin/users/${userId}/flag`, {
      method: 'PATCH',
      body: JSON.stringify({ isFlagged: false, flagReason: '', deactivate: false }),
    });
    if (resp.ok) {
      toast.success('User unflagged and reactivated.');
      void load();
    }
  };

  if (!data) return <Card><SkeletonRows rows={6} /></Card>;

  const totalPending =
    data.deletionRequests.length + data.pendingInvoices.length + data.openTickets.length + data.flaggedUsers.length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Open Items', value: totalPending },
          { label: 'Account Deletions', value: data.deletionRequests.length },
          { label: 'Pending Payments', value: data.pendingInvoices.length },
          { label: 'Flagged Users', value: data.flaggedUsers.length },
        ].map((k) => (
          <Card key={k.label} className="p-4">
            <div className="text-xs text-slate-500">{k.label}</div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums">{k.value}</div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Deletion Requests */}
        <Card className="p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold flex items-center gap-2">
            <Inbox className="h-4 w-4 text-indigo-500" />
            <span>Account Deletion Requests</span>
          </h3>
          {data.deletionRequests.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No pending deletion requests.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.deletionRequests.map((d) => (
                <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-sm">{d.name}</div>
                    <div className="text-xs text-slate-500">{d.city || 'India'} · Requested {d.deletionRequestedAt ? new Date(d.deletionRequestedAt).toLocaleDateString() : 'recently'}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => handleDeletionDecision(d.id, 'reject')}>
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Reject</span>
                    </Button>
                    <Button variant="danger" size="sm" onClick={() => handleDeletionDecision(d.id, 'approve')}>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Archive</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Flagged Users Review */}
        <Card className="p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold flex items-center gap-2">
            <Flag className="h-4 w-4 text-red-500" />
            <span>Flagged Users Awaiting Review</span>
          </h3>
          {data.flaggedUsers.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No users are currently flagged.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.flaggedUsers.map((u) => (
                <div key={u.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-sm truncate">{u.name} <span className="text-xs text-slate-400">({u.email})</span></div>
                    <div className="text-xs text-red-600 dark:text-red-400">{u.flagReason || 'Flagged for admin review'}</div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => handleUnflag(u.id)}>
                    Clear Flag
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Pending Payments */}
        <Card className="p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-amber-500" />
            <span>Pending Subscription Payments</span>
          </h3>
          {data.pendingInvoices.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">All subscription invoices are settled.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.pendingInvoices.map((inv) => (
                <div key={inv.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-sm">{inv.orgName} · <span className="font-mono text-xs">{inv.receiptNumber}</span></div>
                    <div className="text-xs text-slate-500 uppercase">{inv.planId} ({inv.billingCycle}) · {formatINR(inv.totalInr)}</div>
                  </div>
                  <Button size="sm" onClick={() => handleMarkPaid(inv.id)}>Mark Paid</Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Open Support / Plan Requests */}
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-indigo-500" />
              <span>Open User Queries &amp; Plan Requests</span>
            </h3>
            <Button variant="outline" size="sm" onClick={onOpenTickets}>Open Support Desk</Button>
          </div>
          {data.openTickets.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No open user queries.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.openTickets.slice(0, 6).map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white truncate">{t.subject}</div>
                    <div className="text-slate-500">{t.orgName} · {t.category} · {t.priority}</div>
                  </div>
                  <StatusLabel status={t.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export const ReportsTab: React.FC = () => {
  const [report, setReport] = useState<{
    generatedAt: string;
    totals: {
      businesses: number;
      users: number;
      activeUsers: number;
      flaggedUsers: number;
      collectedRevenueInr: number;
      outstandingInr: number;
      refundedInr: number;
      openTickets: number;
      resolvedTickets: number;
    };
    byPlan: Array<{ planSlug: string; planName: string; subscribers: number; activeSubscribers: number; collectedInr: number; refundedInr: number }>;
    orgStatusBreakdown: Array<{ status: string; count: number }>;
  } | null>(null);

  useEffect(() => {
    authFetch('/api/super-admin/reports/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setReport(d))
      .catch(() => {});
  }, []);

  const exportCsv = () => {
    if (!report) return;
    const header = ['Plan', 'Total Subscribers', 'Active Subscribers', 'Collected INR', 'Refunded INR'];
    const rows = report.byPlan.map((p) => [p.planName, p.subscribers, p.activeSubscribers, p.collectedInr, p.refundedInr]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vyaparflow-admin-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!report) return <Card><SkeletonRows rows={6} /></Card>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500">Generated {new Date(report.generatedAt).toLocaleString()}</div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            <span>Print Report</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Collected Revenue', value: formatINR(report.totals.collectedRevenueInr) },
          { label: 'Outstanding Dues', value: formatINR(report.totals.outstandingInr) },
          { label: 'Flagged Users', value: `${report.totals.flaggedUsers} / ${report.totals.users}` },
          { label: 'Queries Resolved', value: `${report.totals.resolvedTickets} (${report.totals.openTickets} open)` },
        ].map((k) => (
          <Card key={k.label} className="p-4">
            <div className="text-xs text-slate-500">{k.label}</div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums">{k.value}</div>
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <h3 className="font-display text-sm font-semibold">Revenue &amp; Subscribers by Plan</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4 text-right">Subscribers</th>
                <th className="py-3 px-4 text-right">Active</th>
                <th className="py-3 px-4 text-right">Collected</th>
                <th className="py-3 px-4 text-right">Refunded</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {report.byPlan.map((p) => (
                <tr key={p.planSlug} className={TABLE_ROW}>
                  <td className="py-3 px-4 font-medium">{p.planName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{p.subscribers}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{p.activeSubscribers}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">{formatINR(p.collectedInr)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-red-500">{formatINR(p.refundedInr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="font-display text-sm font-semibold mb-3">Customer Workspace Status Breakdown</h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {report.orgStatusBreakdown.map((b) => (
            <div key={b.status} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="text-xs capitalize text-slate-500">{b.status.replace('_', ' ')}</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums">{b.count}</div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
