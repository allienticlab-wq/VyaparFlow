import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  FilePlus2,
  IndianRupee,
  MessageCircle,
  ShoppingCart,
  Sparkles,
  Users,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildWhatsAppHref,
  buildWhatsAppInvoiceMessage,
  getDaysOverdue,
} from '../lib/whatsapp-share.ts';
import { getEffectiveLimit, isFeatureEnabled } from '../lib/features.ts';
import { formatINR } from '../shared/gst.ts';
import { getPlanById } from '../shared/plans.ts';
import type { NavView, WorkspaceData } from '../types/app.ts';
import { UpgradeModal } from './UpgradeModal.tsx';
import { Button, Card, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

const CHART_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'rgb(var(--popover))',
  borderColor: 'rgb(var(--border))',
  borderRadius: '0.75rem',
  color: 'rgb(var(--popover-foreground))',
  fontSize: '12px',
  boxShadow: '0 10px 15px -3px rgba(15, 23, 42, 0.12)',
};

export const DashboardView: React.FC<{
  workspace: WorkspaceData;
  onNavigate: (view: NavView, invoiceId?: number) => void;
  onRefresh?: () => void;
}> = ({ workspace, onNavigate, onRefresh }) => {
  const { invoices, payments, expenses, purchases, parties, organization } = workspace;
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [checklistDismissed, setChecklistDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`vf-setup-dismissed-${organization.id}`) === '1';
    } catch {
      return false;
    }
  });
  const activeInvoices = useMemo(
    () => invoices.filter((i) => i.status !== 'void' && i.status !== 'draft'),
    [invoices],
  );

  const todayStr = new Date().toISOString().slice(0, 10);

  const totalReceivables = activeInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const overdueInvoices = activeInvoices.filter(
    (i) => i.status === 'overdue' || (i.balanceDue > 0 && i.dueDate < todayStr),
  );
  const totalOverdue = overdueInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const oldestOverdue = [...overdueInvoices].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const oldestOverdueParty = oldestOverdue
    ? parties.find((p) => p.id === oldestOverdue.partyId)
    : undefined;
  const oldestOverdueShare = oldestOverdue
    ? workspace.shareLinks.find(
        (l) => l.docType === 'invoice' && l.docId === oldestOverdue.id && !l.revoked,
      )
    : undefined;
  const oldestOverdueWaHref = oldestOverdue
    ? buildWhatsAppHref(
        oldestOverdueParty?.phone,
        buildWhatsAppInvoiceMessage({
          orgName: organization.name,
          customerName: oldestOverdueParty?.companyName || oldestOverdueParty?.name || 'Customer',
          docLabel: 'invoice',
          docNumber: oldestOverdue.invoiceNumber,
          amount: oldestOverdue.balanceDue,
          currency: oldestOverdue.currency,
          dueDate: oldestOverdue.dueDate,
          isOverdue: true,
          daysOverdue: getDaysOverdue(oldestOverdue.dueDate, todayStr),
          shareUrl: oldestOverdueShare
            ? `${window.location.origin}/?share=${oldestOverdueShare.token}`
            : `${window.location.origin}/?portal=${oldestOverdueParty?.portalToken || ''}`,
          upiVpa: organization.upiVpa,
        }),
      )
    : '';
  const currentMonthKey = todayStr.slice(0, 7);
  const monthlyInvoicesUsed = invoices.filter(
    (i) => i.issueDate.slice(0, 7) === currentMonthKey && i.status !== 'void',
  ).length;
  const planMeta = getPlanById(workspace.entitlements?.planSlug ?? workspace.subscription?.planId);
  const monthlyInvoiceLimit = getEffectiveLimit(
    workspace,
    'invoicesPerMonth',
    planMeta.limits.invoicesPerMonth,
  );
  const whatsappEnabled = isFeatureEnabled(workspace, 'whatsapp_integration');
  const quotaPct =
    monthlyInvoiceLimit > 0 ? Math.min(100, Math.round((monthlyInvoicesUsed / monthlyInvoiceLimit) * 100)) : 0;
  const totalPaid = payments
    .filter((p) => p.status === 'completed')
    .reduce((s, p) => s + p.amount, 0);

  const todaySales = activeInvoices
    .filter((i) => i.issueDate === todayStr)
    .reduce((s, i) => s + i.grandTotal, 0);
  const todayCollections = payments
    .filter((p) => p.paymentDate === todayStr && p.status === 'completed')
    .reduce((s, p) => s + p.amount, 0);

  const outwardGst = activeInvoices.reduce((s, i) => s + i.totalTax, 0);
  const itcCredit = purchases
    .filter((p) => p.kind === 'purchase_bill' && p.itcEligible)
    .reduce((s, p) => s + p.totalTax, 0);
  const netGstPayable = Math.max(0, outwardGst - itcCredit);

  // Aging buckets computed from real due dates
  const todayMs = Date.now();
  const buckets = [
    { bucket: 'Current', amount: 0 },
    { bucket: '1-15d', amount: 0 },
    { bucket: '16-30d', amount: 0 },
    { bucket: '30d+', amount: 0 },
  ];
  for (const inv of activeInvoices) {
    if (inv.balanceDue <= 0) continue;
    const diffDays = Math.floor((todayMs - new Date(inv.dueDate).getTime()) / 86400_000);
    if (diffDays <= 0) buckets[0].amount += inv.balanceDue;
    else if (diffDays <= 15) buckets[1].amount += inv.balanceDue;
    else if (diffDays <= 30) buckets[2].amount += inv.balanceDue;
    else buckets[3].amount += inv.balanceDue;
  }

  // Real trailing 6-month Income vs Expense aggregated from actual ledger rows
  const cashFlowData = useMemo(() => {
    const now = new Date();
    const months: Array<{ key: string; month: string; income: number; expense: number }> = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-IN', { month: 'short' });
      months.push({ key, month: label, income: 0, expense: 0 });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));

    for (const inv of activeInvoices) {
      const slot = byKey.get(inv.issueDate.slice(0, 7));
      if (slot) slot.income += inv.grandTotal;
    }
    for (const exp of expenses) {
      const slot = byKey.get(exp.expenseDate.slice(0, 7));
      if (slot) slot.expense += exp.amount;
    }
    for (const pur of purchases) {
      if (pur.kind !== 'purchase_bill') continue;
      const slot = byKey.get(pur.issueDate.slice(0, 7));
      if (slot) slot.expense += pur.grandTotal;
    }
    return months.map((m) => ({
      month: m.month,
      income: Math.round(m.income),
      expense: Math.round(m.expense),
    }));
  }, [activeInvoices, expenses, purchases]);

  // Top Customers
  const partyTotals = new Map<number, number>();
  for (const inv of activeInvoices) {
    partyTotals.set(inv.partyId, (partyTotals.get(inv.partyId) ?? 0) + inv.grandTotal);
  }
  const topCustomers = Array.from(partyTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([pid, total]) => ({
      party: parties.find((p) => p.id === pid),
      total,
    }));

  // First-time guided setup checklist for new businesses
  const setupTasks = [
    {
      label: 'Add Business GSTIN & Address',
      done: Boolean(organization.gstin && organization.city),
      actionLabel: 'Open Settings',
      view: 'settings' as NavView,
    },
    {
      label: 'Add Bank Details & UPI QR ID',
      done: Boolean(organization.bankDetails?.accountNo && organization.upiVpa && organization.upiVpa !== 'billing@okicici'),
      actionLabel: 'Add Bank / UPI',
      view: 'settings' as NavView,
    },
    {
      label: 'Add Your First Customer',
      done: parties.length > 0,
      actionLabel: 'Add Customer',
      view: 'parties' as NavView,
    },
    {
      label: 'Create Your First GST Invoice',
      done: invoices.length > 0,
      actionLabel: 'Create Invoice',
      view: 'invoice-editor' as NavView,
    },
    {
      label: 'Preview & Export GSTR-1 Report',
      done: invoices.length > 0,
      actionLabel: 'View Reports',
      view: 'reports' as NavView,
    },
  ];
  const completedTasks = setupTasks.filter((t) => t.done).length;
  const setupPct = Math.round((completedTasks / setupTasks.length) * 100);
  const showSetupChecklist = !checklistDismissed && completedTasks < setupTasks.length;

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-900 dark:text-white">{organization.legalName}</span>
            <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
            <span>
              GSTIN{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">
                {organization.gstin || 'Unregistered'}
              </span>
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => onNavigate('pos')}>
            <ShoppingCart className="h-3.5 w-3.5" />
            <span>Open POS</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => onNavigate('reports')}>
            <span>GSTR-1 / 3B</span>
          </Button>
          <Button size="sm" onClick={() => onNavigate('invoice-editor')}>
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>Create Invoice</span>
          </Button>
        </div>
      </div>

      {/* Overdue Alert Strip (Actionable) */}
      {overdueInvoices.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              <strong>{overdueInvoices.length} overdue invoice(s)</strong> totaling{' '}
              <strong className="font-mono">{formatINR(totalOverdue)}</strong> require follow-up.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {whatsappEnabled && oldestOverdueWaHref && (
              <a
                href={oldestOverdueWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>WhatsApp Reminder</span>
              </a>
            )}
            <Button size="sm" variant="outline" onClick={() => onNavigate('notifications')}>
              <span>Email Reminders</span>
            </Button>
            <Button size="sm" onClick={() => onNavigate('invoices')}>
              <span>Review Invoices</span>
            </Button>
          </div>
        </div>
      )}

      {/* Subtle Monthly Plan Limit Bar (shown when approaching or at limit) */}
      {monthlyInvoiceLimit > 0 && quotaPct >= 70 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-4 py-2.5 text-xs text-slate-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              <strong className="font-mono tabular-nums">
                {monthlyInvoicesUsed} / {monthlyInvoiceLimit}
              </strong>{' '}
              monthly invoices used on your <strong>{planMeta.name}</strong> plan ({quotaPct}%).
            </span>
            <div className="hidden sm:block h-1.5 w-28 overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-900/60">
              <div
                className={`h-full rounded-full ${quotaPct >= 95 ? 'bg-rose-600' : 'bg-indigo-600'}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </div>
          <Button size="sm" onClick={() => setUpgradeOpen(true)}>
            <Sparkles className="h-3.5 w-3.5" />
            <span>Upgrade Plan</span>
          </Button>
        </div>
      )}

      {/* First-Time Guided Setup Checklist */}
      {showSetupChecklist && (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Getting Started Checklist
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Follow these quick steps to launch your GST invoicing and direct UPI collection.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {completedTasks} / {setupTasks.length} completed ({setupPct}%)
              </span>
              <button
                type="button"
                onClick={() => {
                  setChecklistDismissed(true);
                  try {
                    localStorage.setItem(`vf-setup-dismissed-${organization.id}`, '1');
                  } catch {
                    // Ignore storage error
                  }
                }}
                className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
          <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all dark:bg-indigo-500"
              style={{ width: `${setupPct}%` }}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            {setupTasks.map((task) => (
              <button
                key={task.label}
                type="button"
                onClick={() => onNavigate(task.view)}
                className="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5 text-left hover:border-indigo-400 transition-colors cursor-pointer dark:border-slate-800 dark:hover:border-indigo-600"
              >
                <div className="flex items-start gap-2.5">
                  {task.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="h-4 w-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5" />
                  )}
                  <span
                    className={`text-xs font-medium leading-snug ${
                      task.done ? 'text-slate-500 dark:text-slate-400 line-through' : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {task.label}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  <span>{task.done ? 'View' : task.actionLabel}</span>
                  <ArrowRight className="h-3 w-3" />
                </div>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* 4 Primary Interactive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('invoices')}
          className="flex min-h-[120px] flex-col justify-between text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
        >
          <div className="flex w-full items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Receivables</span>
            <ArrowUpRight className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {formatINR(totalReceivables)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Overdue: <span className="font-mono tabular-nums font-medium text-red-600 dark:text-red-400">{formatINR(totalOverdue)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('payments')}
          className="flex min-h-[120px] flex-col justify-between text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
        >
          <div className="flex w-full items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Collected Revenue</span>
            <IndianRupee className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {formatINR(totalPaid)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Today&apos;s collections: <span className="font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">{formatINR(todayCollections)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="flex min-h-[120px] flex-col justify-between text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
        >
          <div className="flex w-full items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Net GST Payable (3B)</span>
            <ArrowDownRight className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {formatINR(netGstPayable)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            ITC Claimed: <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">{formatINR(itcCredit)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('parties')}
          className="flex min-h-[120px] flex-col justify-between text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
        >
          <div className="flex w-full items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Today&apos;s Sales</span>
            <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
            {formatINR(todaySales)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Active Customers: <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">{parties.filter((p) => p.kind !== 'vendor').length}</span>
          </div>
        </button>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-8 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Cash Flow — Invoiced vs Expenses
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Trailing 6-month billing and purchase/expense ledger (INR)
              </p>
            </div>
          </div>
          <div className="h-64 w-full text-slate-500 dark:text-slate-400">
            <ResponsiveContainer width="100%" height={256} minWidth={0}>
              <AreaChart data={cashFlowData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.18} vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'currentColor' }} axisLine={false} tickLine={false} />
                <YAxis width={52} tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                <Tooltip
                  formatter={(value) => formatINR(Number(value ?? 0))}
                  contentStyle={CHART_TOOLTIP_STYLE}
                  labelStyle={{ color: 'rgb(var(--popover-foreground))', fontWeight: 600 }}
                  itemStyle={{ color: 'rgb(var(--popover-foreground))' }}
                />
                <Area type="monotone" dataKey="income" name="Invoiced" stroke="#6366f1" strokeWidth={2} fillOpacity={1} fill="url(#incomeGrad)" />
                <Area type="monotone" dataKey="expense" name="Expenses & Bills" stroke="#94a3b8" strokeWidth={2} fillOpacity={0} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-4 p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Receivables Aging Buckets
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Outstanding balance by days past due
          </p>
          <div className="h-64 w-full text-slate-500 dark:text-slate-400">
            <ResponsiveContainer width="100%" height={256} minWidth={0}>
              <BarChart data={buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.18} vertical={false} />
                <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} />
                <YAxis width={52} tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                <Tooltip
                  formatter={(value) => formatINR(Number(value ?? 0))}
                  contentStyle={CHART_TOOLTIP_STYLE}
                  labelStyle={{ color: 'rgb(var(--popover-foreground))', fontWeight: 600 }}
                  itemStyle={{ color: 'rgb(var(--popover-foreground))' }}
                  cursor={{ fill: 'rgba(99, 102, 241, 0.1)' }}
                />
                <Bar dataKey="amount" name="Receivable" fill="#6366f1" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Bottom Tables: Recent Invoices + Top Customers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-8 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Invoices
            </h2>
            <button
              onClick={() => onNavigate('invoices')}
              className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 whitespace-nowrap cursor-pointer"
            >
              View all
            </button>
          </div>
          {invoices.length === 0 ? (
            <div className="px-5 py-10 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">No invoices created yet for this business.</p>
              <Button size="sm" onClick={() => onNavigate('invoice-editor')}>
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>Create First Tax Invoice</span>
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-5 py-3 font-medium">Invoice #</th>
                    <th className="px-5 py-3 font-medium">Customer</th>
                    <th className="px-5 py-3 font-medium">Due Date</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY}>
                  {invoices.slice(0, 6).map((inv) => {
                    const party = parties.find((p) => p.id === inv.partyId);
                    return (
                      <tr
                        key={inv.id}
                        onClick={() => onNavigate('invoice-editor', inv.id)}
                        className={`${TABLE_ROW} cursor-pointer`}
                      >
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                          {inv.invoiceNumber}
                        </td>
                        <td className="px-5 py-3 text-slate-800 dark:text-slate-200 max-w-[220px] truncate">
                          {party?.companyName || party?.name || 'Customer'}
                        </td>
                        <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {inv.dueDate}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <StatusLabel status={inv.status} />
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(inv.grandTotal, inv.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-4 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Top Customers
            </h2>
            <button
              onClick={() => onNavigate('parties')}
              className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 whitespace-nowrap cursor-pointer"
            >
              Ledger
            </button>
          </div>
          {topCustomers.length === 0 ? (
            <div className="px-5 py-10 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">Customer billing rankings appear after your first invoice.</p>
              <Button size="sm" variant="outline" onClick={() => onNavigate('parties')}>
                <span>Manage Customers</span>
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {topCustomers.map(({ party, total }) => (
                <div key={party?.id || total} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {party?.companyName || party?.name || 'Customer'}
                    </div>
                    <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {party?.gstin || 'Unregistered'}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white whitespace-nowrap shrink-0">
                    {formatINR(total)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <UpgradeModal
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        workspace={workspace}
        reason="invoices"
        onUpgraded={onRefresh}
        onOpenFullBilling={(view) => onNavigate(view)}
      />
    </div>
  );
};
