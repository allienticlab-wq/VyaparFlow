import {
  Ban,
  Building2,
  CheckCircle2,
  Download,
  IndianRupee,
  Mail,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { exportToCsv } from '../lib/export-utils.ts';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import { getPlanById, type BillingCycle, type PlanId } from '../shared/plans.ts';
import { Button, Card, Input, Modal, Select, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

interface SaasCustomerRow {
  orgId: number;
  orgName: string;
  legalName: string;
  gstin: string;
  city: string;
  ownerUserId: number;
  ownerName: string;
  ownerEmail: string;
  ownerActive: boolean;
  ownerIsPlatformAdmin: boolean;
  ownerLastLoginAt: string | null;
  planId: PlanId;
  billingCycle: BillingCycle;
  status: string;
  priceInr: number;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  paymentProvider: string;
  invoicesCreated: number;
  totalPaidInr: number;
  pendingDueInr: number;
  pendingInvoiceCount: number;
  createdAt: string;
}

interface SaasInvoiceRow {
  id: number;
  orgId: number;
  orgName: string;
  ownerEmail: string;
  receiptNumber: string;
  planId: PlanId;
  billingCycle: BillingCycle;
  subtotalInr: number;
  gstInr: number;
  totalInr: number;
  paymentProvider: string;
  gatewayRef: string;
  status: string;
  dueDate?: string;
  notes?: string;
  emailedAt?: string | null;
  paidAt?: string | null;
  createdAt?: string;
}

interface SaasOverviewPayload {
  kpis: {
    totalBusinesses: number;
    paidActiveCount: number;
    trialingCount: number;
    freeCount: number;
    mrrInr: number;
    totalCollectedInr: number;
    totalPendingInr: number;
    pendingInvoiceCount: number;
  };
  customers: SaasCustomerRow[];
  invoices: SaasInvoiceRow[];
}

interface SaasEmailLogRow {
  id: number;
  recipientEmail: string;
  subject: string;
  templateEvent: string;
  provider: string;
  status: string;
  errorMessage?: string | null;
  sentAt: string;
}

export const AdminSaasCustomersPanel: React.FC<{ onRefresh: () => void }> = ({ onRefresh }) => {
  const [data, setData] = useState<SaasOverviewPayload | null>(null);
  const [emailLogs, setEmailLogs] = useState<SaasEmailLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState<'all' | PlanId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'trialing' | 'past_due' | 'cancelled'>('all');
  const [runningCheck, setRunningCheck] = useState(false);
  const [syncingPrices, setSyncingPrices] = useState(false);
  const [resendingInvoiceId, setResendingInvoiceId] = useState<number | null>(null);

  // Modals
  const [manageTarget, setManageTarget] = useState<SaasCustomerRow | null>(null);
  const [manageForm, setManageForm] = useState<{
    planId: PlanId;
    billingCycle: BillingCycle;
    status: 'active' | 'trialing' | 'past_due' | 'cancelled';
    extendDays: number;
  }>({ planId: 'free', billingCycle: 'monthly', status: 'active', extendDays: 0 });
  const [savingManage, setSavingManage] = useState(false);

  const [invoiceTarget, setInvoiceTarget] = useState<SaasCustomerRow | null>(null);
  const [invoiceForm, setInvoiceForm] = useState<{
    planId: 'starter' | 'growth' | 'enterprise';
    billingCycle: BillingCycle;
    dueDays: number;
    notes: string;
  }>({ planId: 'starter', billingCycle: 'monthly', dueDays: 7, notes: '' });
  const [sendingInvoice, setSendingInvoice] = useState(false);

  const [markPaidTarget, setMarkPaidTarget] = useState<SaasInvoiceRow | null>(null);
  const [markPaidForm, setMarkPaidForm] = useState({
    paymentProvider: 'manual' as 'payu' | 'zoho_payments' | 'payglocal' | 'bank_transfer' | 'upi' | 'manual',
    gatewayRef: '',
  });
  const [markingPaid, setMarkingPaid] = useState(false);

  const [testEmailOpen, setTestEmailOpen] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [resp, logsResp] = await Promise.all([
        authFetch('/api/admin/saas/overview'),
        authFetch('/api/admin/saas/email-logs'),
      ]);
      if (!resp.ok) {
        const err = (await resp.json()) as { error?: string };
        throw new Error(err.error || 'Failed to load SaaS customers');
      }
      const payload = (await resp.json()) as SaasOverviewPayload;
      setData(payload);
      if (logsResp.ok) {
        const logsData = (await logsResp.json()) as { logs?: SaasEmailLogRow[] };
        setEmailLogs(logsData.logs || []);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load customer overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredCustomers = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.customers.filter((c) => {
      if (planFilter !== 'all' && c.planId !== planFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.orgName.toLowerCase().includes(q) ||
        c.ownerName.toLowerCase().includes(q) ||
        c.ownerEmail.toLowerCase().includes(q) ||
        (c.gstin || '').toLowerCase().includes(q)
      );
    });
  }, [data, search, planFilter, statusFilter]);

  const handleOpenManage = (row: SaasCustomerRow) => {
    setManageTarget(row);
    setManageForm({
      planId: row.planId,
      billingCycle: row.billingCycle,
      status:
        row.status === 'trialing' || row.status === 'past_due' || row.status === 'cancelled'
          ? row.status
          : 'active',
      extendDays: 0,
    });
  };

  const handleSaveManage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manageTarget) return;
    setSavingManage(true);
    try {
      const resp = await authFetch(`/api/admin/saas/subscriptions/${manageTarget.orgId}/update`, {
        method: 'POST',
        body: JSON.stringify(manageForm),
      });
      if (!resp.ok) {
        const err = (await resp.json()) as { error?: string };
        throw new Error(err.error || 'Update failed');
      }
      toast.success(`Updated subscription for ${manageTarget.orgName}`);
      setManageTarget(null);
      await loadOverview();
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingManage(false);
    }
  };

  const handleOpenSendInvoice = (row: SaasCustomerRow) => {
    setInvoiceTarget(row);
    const defaultPlan = row.planId === 'free' ? 'starter' : row.planId;
    setInvoiceForm({
      planId: defaultPlan,
      billingCycle: row.billingCycle,
      dueDays: 7,
      notes: `Subscription renewal for ${row.orgName}`,
    });
  };

  const handleSendInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceTarget) return;
    setSendingInvoice(true);
    try {
      const resp = await authFetch(`/api/admin/saas/subscriptions/${invoiceTarget.orgId}/send-invoice`, {
        method: 'POST',
        body: JSON.stringify(invoiceForm),
      });
      const out = (await resp.json()) as {
        invoice?: { receiptNumber: string; totalInr: number };
        emailSentTo?: string;
        error?: string;
      };
      if (!resp.ok || !out.invoice) {
        throw new Error(out.error || 'Could not send renewal invoice');
      }
      toast.success(`Invoice ${out.invoice.receiptNumber} (${formatINR(out.invoice.totalInr)}) emailed to ${out.emailSentTo}`);
      setInvoiceTarget(null);
      await loadOverview();
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send invoice');
    } finally {
      setSendingInvoice(false);
    }
  };

  const handleToggleActive = async (row: SaasCustomerRow) => {
    try {
      const resp = await authFetch(`/api/admin/saas/users/${row.ownerUserId}/toggle-active`, {
        method: 'POST',
        body: JSON.stringify({ isActive: !row.ownerActive }),
      });
      const out = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(out.error || 'Could not update account status');
      }
      toast.success(`${row.ownerEmail} ${row.ownerActive ? 'suspended' : 'reactivated'}`);
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markPaidTarget) return;
    setMarkingPaid(true);
    try {
      const resp = await authFetch(`/api/admin/saas/invoices/${markPaidTarget.id}/mark-paid`, {
        method: 'POST',
        body: JSON.stringify(markPaidForm),
      });
      const out = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(out.error || 'Failed to mark paid');
      }
      toast.success(`Marked ${markPaidTarget.receiptNumber} paid and renewed ${markPaidTarget.orgName}`);
      setMarkPaidTarget(null);
      setMarkPaidForm({ paymentProvider: 'manual', gatewayRef: '' });
      await loadOverview();
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Settlement failed');
    } finally {
      setMarkingPaid(false);
    }
  };

  const handleRunRenewalCheck = async () => {
    setRunningCheck(true);
    try {
      const resp = await authFetch('/api/admin/saas/run-renewal-check', {
        method: 'POST',
        body: JSON.stringify({ withinDays: 5 }),
      });
      const out = (await resp.json()) as {
        checked?: number;
        invoicesSent?: number;
        downgradedCount?: number;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(out.error || 'Auto-invoice check failed');
      }
      toast.success(
        `Checked ${out.checked ?? 0} subscriptions · Sent ${out.invoicesSent ?? 0} invoice(s) · Downgraded ${out.downgradedCount ?? 0} expired to Free`,
      );
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Renewal check failed');
    } finally {
      setRunningCheck(false);
    }
  };

  const handleSyncPrices = async () => {
    setSyncingPrices(true);
    try {
      const resp = await authFetch('/api/admin/saas/sync-prices', { method: 'POST' });
      const out = (await resp.json()) as { checked?: number; updatedCount?: number; error?: string };
      if (!resp.ok) throw new Error(out.error || 'Failed to sync prices');
      toast.success(`Synced ${out.updatedCount ?? 0} of ${out.checked ?? 0} subscription price(s)`);
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Price sync failed');
    } finally {
      setSyncingPrices(false);
    }
  };

  const handleResendInvoiceEmail = async (inv: SaasInvoiceRow) => {
    setResendingInvoiceId(inv.id);
    try {
      const resp = await authFetch(`/api/admin/saas/invoices/${inv.id}/resend`, { method: 'POST' });
      const out = (await resp.json()) as { emailSentTo?: string; error?: string };
      if (!resp.ok) throw new Error(out.error || 'Failed to resend invoice email');
      toast.success(`Reminder email resent to ${out.emailSentTo || inv.ownerEmail}`);
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Resend failed');
    } finally {
      setResendingInvoiceId(null);
    }
  };

  const handleExportCustomersCsv = () => {
    if (!data) return;
    exportToCsv(
      `saas_customers_revenue_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Org ID', 'Business Name', 'GSTIN', 'Owner Name', 'Owner Email', 'Plan', 'Billing Cycle', 'Status', 'Price (INR)', 'Invoices Used', 'Total Paid (INR)', 'Pending Due (INR)', 'Period End'],
      data.customers.map((c) => [
        c.orgId,
        c.orgName,
        c.gstin || '',
        c.ownerName,
        c.ownerEmail,
        c.planId,
        c.billingCycle,
        c.status,
        c.priceInr,
        c.invoicesCreated,
        c.totalPaidInr,
        c.pendingDueInr,
        c.currentPeriodEnd ? new Date(c.currentPeriodEnd).toISOString().slice(0, 10) : '',
      ]),
    );
    toast.success('Exported SaaS customers & revenue CSV');
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testEmailTo.trim()) return;
    setSendingTestEmail(true);
    try {
      const resp = await authFetch('/api/admin/saas/test-email', {
        method: 'POST',
        body: JSON.stringify({ toEmail: testEmailTo.trim() }),
      });
      const out = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok) {
        throw new Error(out.error || 'Failed to send test email');
      }
      toast.success(`Test SMTP email queued/sent to ${testEmailTo.trim()}`);
      setTestEmailOpen(false);
      setTestEmailTo('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test email failed');
    } finally {
      setSendingTestEmail(false);
    }
  };

  const statusTone = (s: string) => {
    if (s === 'active') return 'text-emerald-600 dark:text-emerald-400';
    if (s === 'trialing') return 'text-indigo-600 dark:text-indigo-400';
    if (s === 'past_due' || s === 'overdue') return 'text-rose-600 dark:text-rose-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>SaaS Customer Accounts &amp; Subscription Billing</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage every signed-up business, issue GST renewal invoices by email, mark payments settled, and test your platform SMTP delivery.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={!data} onClick={handleExportCustomersCsv}>
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button size="sm" variant="outline" disabled={syncingPrices} onClick={handleSyncPrices}>
            <RefreshCw className={`h-3.5 w-3.5 ${syncingPrices ? 'animate-spin' : ''}`} />
            <span>Sync Prices</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => setTestEmailOpen(true)}>
            <Mail className="h-3.5 w-3.5" />
            <span>Send Test Email</span>
          </Button>
          <Button size="sm" variant="outline" disabled={runningCheck} onClick={handleRunRenewalCheck}>
            <RefreshCw className={`h-3.5 w-3.5 ${runningCheck ? 'animate-spin' : ''}`} />
            <span>{runningCheck ? 'Checking...' : 'Run Auto-Invoice Check'}</span>
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={loadOverview}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </Card>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Total Businesses',
            value: data ? String(data.kpis.totalBusinesses) : '—',
            sub: data
              ? `${data.kpis.paidActiveCount} paid · ${data.kpis.trialingCount} trial · ${data.kpis.freeCount} free`
              : 'Loading...',
            icon: Building2,
          },
          {
            label: 'Monthly Recurring Revenue',
            value: data ? formatINR(data.kpis.mrrInr).replace(/\.00$/, '') : '—',
            sub: 'Active paid subscriptions',
            icon: IndianRupee,
          },
          {
            label: 'Total Collected',
            value: data ? formatINR(data.kpis.totalCollectedInr).replace(/\.00$/, '') : '—',
            sub: 'Incl. 18% GST receipts',
            icon: ShieldCheck,
          },
          {
            label: 'Pending Dues',
            value: data ? formatINR(data.kpis.totalPendingInr).replace(/\.00$/, '') : '—',
            sub: data ? `${data.kpis.pendingInvoiceCount} unpaid invoice(s)` : 'Loading...',
            icon: Send,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{kpi.label}</span>
                <Icon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {kpi.value}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{kpi.sub}</div>
            </Card>
          );
        })}
      </div>

      {/* Filters + Customer Table */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Signed-Up Businesses ({filteredCustomers.length})
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search business, email, GSTIN..."
                className="h-8 w-56 pl-8 text-xs"
              />
            </div>
            <Select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value as 'all' | PlanId)}
              className="h-8 w-36 text-xs"
            >
              <option value="all">All Plans</option>
              <option value="free">Free Forever</option>
              <option value="starter">Starter</option>
              <option value="growth">Growth</option>
              <option value="enterprise">Enterprise</option>
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-8 w-36 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="trialing">Trialing</option>
              <option value="past_due">Past Due</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Business &amp; Owner</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Plan</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Status &amp; Expiry</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Invoices Used</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Paid</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Pending</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {filteredCustomers.map((c) => {
                const plan = getPlanById(c.planId);
                return (
                  <tr key={c.orgId} className={TABLE_ROW}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>{c.orgName}</span>
                        {c.ownerIsPlatformAdmin && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                            Admin
                          </span>
                        )}
                        {!c.ownerActive && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                            Suspended
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {c.ownerName} · <span className="font-mono">{c.ownerEmail}</span>
                      </div>
                      {c.gstin && (
                        <div className="font-mono text-[10px] text-slate-400">GSTIN: {c.gstin}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white">{plan.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {c.planId === 'free' ? '₹0 / forever' : `${formatINR(c.priceInr).replace(/\.00$/, '')} / ${c.billingCycle === 'annual' ? 'yr' : 'mo'}`}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className={`font-semibold uppercase tracking-wide ${statusTone(c.status)}`}>
                        {c.status.replace('_', ' ')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {c.planId === 'free'
                          ? 'No expiry'
                          : c.currentPeriodEnd
                            ? `Until ${new Date(c.currentPeriodEnd).toLocaleDateString('en-IN')}`
                            : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono whitespace-nowrap">{c.invoicesCreated}</td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {formatINR(c.totalPaidInr).replace(/\.00$/, '')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono whitespace-nowrap">
                      <span className={c.pendingDueInr > 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-400'}>
                        {formatINR(c.pendingDueInr).replace(/\.00$/, '')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => handleOpenManage(c)}>
                          <Settings2 className="h-3.5 w-3.5" />
                          <span>Plan</span>
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleOpenSendInvoice(c)}>
                          <Send className="h-3.5 w-3.5" />
                          <span>Invoice</span>
                        </Button>
                        {!c.ownerIsPlatformAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleToggleActive(c)}
                            title={c.ownerActive ? 'Suspend account' : 'Reactivate account'}
                          >
                            {c.ownerActive ? (
                              <Ban className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            )}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                    No customer accounts match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Subscription Invoices Ledger */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            All Subscription Invoices &amp; Renewal Requests ({data?.invoices.length ?? 0})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Invoice #</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Business</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Plan &amp; Cycle</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Due / Paid</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total (incl. GST)</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {(data?.invoices ?? []).map((inv) => (
                <tr key={inv.id} className={TABLE_ROW}>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {inv.receiptNumber}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="font-medium text-slate-900 dark:text-white">{inv.orgName}</div>
                    <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{inv.ownerEmail}</div>
                  </td>
                  <td className="px-4 py-3 uppercase whitespace-nowrap">
                    {inv.planId} · {inv.billingCycle}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`font-semibold uppercase tracking-wide ${statusTone(inv.status)}`}>
                      {inv.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {inv.status === 'paid' && inv.paidAt
                      ? `Paid ${new Date(inv.paidAt).toLocaleDateString('en-IN')}`
                      : inv.dueDate
                        ? `Due ${inv.dueDate}`
                        : 'Pending'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold whitespace-nowrap">
                    {formatINR(inv.totalInr)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {inv.status === 'pending' || inv.status === 'overdue' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={resendingInvoiceId === inv.id}
                          onClick={() => handleResendInvoiceEmail(inv)}
                        >
                          <Mail className="h-3.5 w-3.5" />
                          <span>{resendingInvoiceId === inv.id ? 'Sending...' : 'Resend'}</span>
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setMarkPaidTarget(inv);
                            setMarkPaidForm({ paymentProvider: 'manual', gatewayRef: '' });
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Mark Paid &amp; Renew</span>
                        </Button>
                      </div>
                    ) : (
                      <span className="font-mono text-[11px] text-slate-400">{inv.gatewayRef || inv.paymentProvider}</span>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && (data?.invoices.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    No subscription invoices generated yet. Click <strong>Invoice</strong> on any customer above to send a renewal request.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* SaaS Email Delivery Log Viewer */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <span className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>Platform Email Delivery Log ({emailLogs.length})</span>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Sent At</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Recipient</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Event</th>
                <th className="px-4 py-2.5 font-medium">Subject</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Channel</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {emailLogs.map((log) => (
                <tr key={log.id} className={TABLE_ROW}>
                  <td className="px-4 py-2.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {log.sentAt ? new Date(log.sentAt).toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="px-4 py-2.5 font-mono whitespace-nowrap">{log.recipientEmail}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap uppercase text-[10px] tracking-wide text-slate-500 dark:text-slate-400">
                    {log.templateEvent.replace(/^saas_/, '').replace(/_/g, ' ')}
                  </td>
                  <td className="px-4 py-2.5 max-w-xs truncate text-slate-800 dark:text-slate-200">{log.subject}</td>
                  <td className="px-4 py-2.5 uppercase text-[10px] whitespace-nowrap text-slate-500">{log.provider}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span
                      className={`font-semibold uppercase tracking-wide ${
                        log.status === 'sent'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : log.status === 'failed'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {log.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!loading && emailLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    No platform emails sent yet. Welcome emails, renewal invoices, downgrade notices, and test emails will appear here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Manage Subscription Modal */}
      <Modal
        open={Boolean(manageTarget)}
        onOpenChange={(o) => !o && setManageTarget(null)}
        title={`Manage Plan — ${manageTarget?.orgName || ''}`}
        description="Change tier, status, or extend subscription validity immediately."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveManage} className="space-y-3">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Subscription Plan</label>
            <Select
              value={manageForm.planId}
              onChange={(e) => setManageForm({ ...manageForm, planId: e.target.value as PlanId })}
              className="mt-1"
            >
              <option value="free">Free Forever (₹0)</option>
              <option value="starter">Starter (₹199/mo)</option>
              <option value="growth">Growth (₹499/mo)</option>
              <option value="enterprise">Enterprise (₹999/mo)</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Billing Cycle</label>
              <Select
                value={manageForm.billingCycle}
                onChange={(e) => setManageForm({ ...manageForm, billingCycle: e.target.value as BillingCycle })}
                className="mt-1"
              >
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Status</label>
              <Select
                value={manageForm.status}
                onChange={(e) =>
                  setManageForm({
                    ...manageForm,
                    status: e.target.value as typeof manageForm.status,
                  })
                }
                className="mt-1"
              >
                <option value="active">Active</option>
                <option value="trialing">Trialing</option>
                <option value="past_due">Past Due</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </div>
          </div>
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Extend Validity (Days)</label>
            <Input
              type="number"
              min={-365}
              max={3650}
              value={manageForm.extendDays}
              onChange={(e) => setManageForm({ ...manageForm, extendDays: Number(e.target.value) || 0 })}
              className="mt-1 font-mono"
            />
            <div className="mt-1 flex gap-1.5">
              {[7, 14, 30, 365].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setManageForm({ ...manageForm, extendDays: d })}
                  className="rounded-md border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  +{d}d
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setManageTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={savingManage}>
              {savingManage ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Send Renewal Invoice Email Modal */}
      <Modal
        open={Boolean(invoiceTarget)}
        onOpenChange={(o) => !o && setInvoiceTarget(null)}
        title={`Send Renewal Invoice — ${invoiceTarget?.orgName || ''}`}
        description={`Creates a pending GST invoice (18% tax) and emails ${invoiceTarget?.ownerEmail || 'the customer'} asking for payment.`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSendInvoice} className="space-y-3">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Plan to Bill</label>
            <Select
              value={invoiceForm.planId}
              onChange={(e) =>
                setInvoiceForm({ ...invoiceForm, planId: e.target.value as 'starter' | 'growth' | 'enterprise' })
              }
              className="mt-1"
            >
              <option value="starter">Starter — ₹199/mo or ₹1,990/yr</option>
              <option value="growth">Growth — ₹499/mo or ₹4,990/yr</option>
              <option value="enterprise">Enterprise — ₹999/mo or ₹9,990/yr</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Billing Cycle</label>
              <Select
                value={invoiceForm.billingCycle}
                onChange={(e) => setInvoiceForm({ ...invoiceForm, billingCycle: e.target.value as BillingCycle })}
                className="mt-1"
              >
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Due in Days</label>
              <Input
                type="number"
                min={1}
                max={60}
                value={invoiceForm.dueDays}
                onChange={(e) => setInvoiceForm({ ...invoiceForm, dueDays: Number(e.target.value) || 7 })}
                className="mt-1 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Invoice Note</label>
            <Input
              value={invoiceForm.notes}
              onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })}
              className="mt-1"
              placeholder="Subscription renewal note"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setInvoiceTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={sendingInvoice}>
              <Send className="h-3.5 w-3.5" />
              <span>{sendingInvoice ? 'Sending...' : 'Create & Email Invoice'}</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* Mark Paid Modal */}
      <Modal
        open={Boolean(markPaidTarget)}
        onOpenChange={(o) => !o && setMarkPaidTarget(null)}
        title={`Mark Paid — ${markPaidTarget?.receiptNumber || ''}`}
        description={`Marks ${markPaidTarget ? formatINR(markPaidTarget.totalInr) : ''} as collected and extends ${markPaidTarget?.orgName || ''} automatically.`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleMarkPaid} className="space-y-3">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Payment Channel</label>
            <Select
              value={markPaidForm.paymentProvider}
              onChange={(e) =>
                setMarkPaidForm({
                  ...markPaidForm,
                  paymentProvider: e.target.value as typeof markPaidForm.paymentProvider,
                })
              }
              className="mt-1"
            >
              <option value="payu">PayU India</option>
              <option value="zoho_payments">Zoho Payments</option>
              <option value="payglocal">PayGlocal</option>
              <option value="upi">Direct UPI</option>
              <option value="bank_transfer">NEFT / IMPS Bank Transfer</option>
              <option value="manual">Manual / Offline</option>
            </Select>
          </div>
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Reference / UTR (Optional)</label>
            <Input
              value={markPaidForm.gatewayRef}
              onChange={(e) => setMarkPaidForm({ ...markPaidForm, gatewayRef: e.target.value })}
              placeholder="e.g. UTR1234567890"
              className="mt-1 font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMarkPaidTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={markingPaid}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{markingPaid ? 'Updating...' : 'Confirm Paid & Renew'}</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* Send Test SMTP Email Modal */}
      <Modal
        open={testEmailOpen}
        onOpenChange={setTestEmailOpen}
        title="Verify Platform SMTP Delivery"
        description="Sends a verification email using the SMTP / Resend configuration saved in SDKs & API Keys."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSendTestEmail} className="space-y-3">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Recipient Email</label>
            <Input
              required
              type="email"
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="you@yourdomain.in"
              className="mt-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setTestEmailOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={sendingTestEmail}>
              <Mail className="h-3.5 w-3.5" />
              <span>{sendingTestEmail ? 'Sending...' : 'Send Test Email'}</span>
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
