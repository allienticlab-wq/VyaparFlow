import {
  Activity,
  AlertTriangle,
  Building2,
  CreditCard,
  FileBarChart2,
  Inbox,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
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
import { authFetch, logOut } from '../../lib/firebase.ts';
import { formatINR } from '../../shared/gst.ts';
import { PersonalSettingsModal } from '../PersonalSettingsModal.tsx';
import { Card, SkeletonRows, StatusLabel } from '../ui/primitives.tsx';
import { GatewaysTab, ReportsTab, RequestsTab } from './AdminOperationsTabs.tsx';
import { AddonsAndCouponsTab, AnnouncementsTab, FinanceTab, GlobalSettingsTab, LogsTab, SupportTicketsTab } from './FinanceAndCommsTabs.tsx';
import { FeaturesMatrixTab, PlansTab } from './PlansAndFeaturesTabs.tsx';
import { TenantsTab, UsersTab } from './TenantsAndUsersTabs.tsx';

type AdminTabId =
  | 'overview'
  | 'tenants'
  | 'users'
  | 'plans'
  | 'features'
  | 'addons'
  | 'gateways'
  | 'finance'
  | 'tickets'
  | 'requests'
  | 'announcements'
  | 'reports'
  | 'audit'
  | 'errors'
  | 'settings';

interface AnalyticsPayload {
  kpis: {
    totalBusinesses: number;
    activeBusinesses: number;
    suspendedAccounts: number;
    totalUsers: number;
    activeSubscriptions: number;
    paidActiveCount: number;
    freeCount: number;
    trialingCount: number;
    expiredCount: number;
    cancelledCount: number;
    mrrInr: number;
    arrInr: number;
    totalCollectedInr: number;
    outstandingInr: number;
    failedPaymentsCount: number;
    refundedInr: number;
    churnRate: number;
    trialConversionRate: number;
    openTicketsCount: number;
    totalPlatformInvoicesIssued: number;
  };
  monthlyTrend: Array<{ month: string; revenue: number; signups: number }>;
  planDistribution: Array<{ name: string; count: number; mrr: number }>;
  recentRegistrations: Array<{ id: number; name: string; city: string; status: string; createdAt: string }>;
  upcomingRenewals: Array<{ orgId: number; orgName: string; planId: string; billingCycle: string; priceInr: number; renewsAt: string }>;
}

const ADMIN_GROUPS: Array<{ label: string; items: Array<{ id: AdminTabId; label: string; icon: React.FC<{ className?: string }> }> }> = [
  { label: 'Overview', items: [{ id: 'overview', label: 'Admin Dashboard', icon: LayoutDashboard }] },
  {
    label: 'Customers',
    items: [
      { id: 'tenants', label: 'Customer Plans & Orgs', icon: Building2 },
      { id: 'users', label: 'Users & Flagged', icon: Users },
    ],
  },
  {
    label: 'Subscriptions',
    items: [
      { id: 'plans', label: 'Plan Builder', icon: Layers },
      { id: 'features', label: 'Feature Flags', icon: SlidersHorizontal },
      { id: 'addons', label: 'Add-Ons & Coupons', icon: Tag },
    ],
  },
  {
    label: 'Billing & Gateways',
    items: [
      { id: 'gateways', label: 'Payment Gateways', icon: Wallet },
      { id: 'finance', label: 'Transactions & Refunds', icon: CreditCard },
    ],
  },
  {
    label: 'Support & Requests',
    items: [
      { id: 'tickets', label: 'User Queries / Support', icon: MessageSquare },
      { id: 'requests', label: 'Request Management', icon: Inbox },
      { id: 'announcements', label: 'Announcements', icon: Megaphone },
    ],
  },
  {
    label: 'Reports & System',
    items: [
      { id: 'reports', label: 'Platform Reports', icon: FileBarChart2 },
      { id: 'audit', label: 'Audit Logs', icon: Activity },
      { id: 'errors', label: 'Error Logs', icon: AlertTriangle },
      { id: 'settings', label: 'Global Settings', icon: Settings },
    ],
  },
];

export const SuperAdminConsole: React.FC<{
  adminName: string;
  adminEmail: string;
  darkMode: boolean;
  onToggleDark: () => void;
}> = ({ adminName, adminEmail, darkMode, onToggleDark }) => {
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [personalSettingsOpen, setPersonalSettingsOpen] = useState(false);
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const resp = await authFetch('/api/super-admin/analytics');
      if (resp.ok) setAnalytics(await resp.json());
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'overview') void loadAnalytics();
  }, [activeTab, loadAnalytics]);

  const currentTitle = ADMIN_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeTab)?.label || 'Admin Console';

  const Sidebar = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 dark:bg-slate-900 dark:border-slate-800">
      <div className="flex items-center justify-between px-4 py-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-indigo-600">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="font-display text-sm font-bold text-slate-900 dark:text-white">VyaparFlow Admin</div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Platform Control Only</div>
          </div>
        </div>
        <button onClick={() => setSidebarOpen(false)} className="lg:hidden rounded-lg p-1 text-slate-500">
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {ADMIN_GROUPS.map((g) => (
          <div key={g.label}>
            <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400">{g.label}</div>
            <div className="space-y-0.5">
              {g.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Admin-only profile & sign-out footer */}
      <div className="border-t border-slate-100 p-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-700 dark:bg-indigo-950/70 dark:border-indigo-800 dark:text-indigo-300 shrink-0">
            {adminName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{adminName}</div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">Admin · {adminEmail}</div>
          </div>
          <button
            type="button"
            onClick={() => setPersonalSettingsOpen(true)}
            title="Admin Profile & Sessions"
            aria-label="Admin Profile & Sessions"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void logOut()}
            title="Sign Out"
            aria-label="Sign Out"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">{Sidebar}</aside>
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-10 w-64 max-w-[80vw] h-full">{Sidebar}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 sm:px-6 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 no-print">
          <div className="flex items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden rounded-lg p-2 text-slate-600 dark:text-slate-300">
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">{currentTitle}</h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleDark}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle color theme"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => void logOut()}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {activeTab === 'overview' && (
            loadingOverview || !analytics ? (
              <Card><SkeletonRows rows={6} /></Card>
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {[
                    { label: 'MRR', value: formatINR(analytics.kpis.mrrInr), sub: `ARR ${formatINR(analytics.kpis.arrInr)}` },
                    { label: 'Total Collected', value: formatINR(analytics.kpis.totalCollectedInr), sub: `Due ${formatINR(analytics.kpis.outstandingInr)}` },
                    { label: 'Customer Businesses', value: String(analytics.kpis.totalBusinesses), sub: `${analytics.kpis.activeBusinesses} active · ${analytics.kpis.suspendedAccounts} suspended` },
                    { label: 'Registered Users', value: String(analytics.kpis.totalUsers), sub: `${analytics.kpis.openTicketsCount} open queries` },
                    { label: 'Paid Plans', value: String(analytics.kpis.paidActiveCount), sub: `${analytics.kpis.freeCount} free · ${analytics.kpis.trialingCount} trialing` },
                    { label: 'Trial Conversion', value: `${analytics.kpis.trialConversionRate}%`, sub: `Churn ${analytics.kpis.churnRate}%` },
                    { label: 'Failed Payments', value: String(analytics.kpis.failedPaymentsCount), sub: `${analytics.kpis.cancelledCount} cancelled` },
                    { label: 'Refunds', value: formatINR(analytics.kpis.refundedInr), sub: `${analytics.kpis.expiredCount} expired` },
                  ].map((k) => (
                    <Card key={k.label} className="p-4">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{k.label}</div>
                      <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{k.value}</div>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{k.sub}</div>
                    </Card>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <Card className="p-5 lg:col-span-2">
                    <h3 className="font-display text-sm font-semibold mb-4">Subscription Revenue Trend</h3>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={analytics.monthlyTrend}>
                          <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                          <XAxis dataKey="month" tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#64748b' }} />
                          <YAxis tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#64748b' }} />
                          <Tooltip />
                          <Area type="monotone" dataKey="revenue" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.14} strokeWidth={2} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </Card>

                  <Card className="p-5">
                    <h3 className="font-display text-sm font-semibold mb-4">Plan Distribution</h3>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analytics.planDistribution}>
                          <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#64748b' }} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#64748b' }} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </Card>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card className="p-5">
                    <h3 className="font-display text-sm font-semibold mb-3">Recent Registrations</h3>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {analytics.recentRegistrations.map((r) => (
                        <div key={r.id} className="py-2.5 flex items-center justify-between text-xs">
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">{r.name}</div>
                            <div className="text-slate-500">{r.city || 'India'} · {new Date(r.createdAt).toLocaleDateString()}</div>
                          </div>
                          <StatusLabel status={r.status} />
                        </div>
                      ))}
                    </div>
                  </Card>
                  <Card className="p-5">
                    <h3 className="font-display text-sm font-semibold mb-3">Upcoming Renewals</h3>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {analytics.upcomingRenewals.length === 0 ? (
                        <p className="py-4 text-xs text-slate-400">No upcoming paid renewals.</p>
                      ) : (
                        analytics.upcomingRenewals.map((r) => (
                          <div key={r.orgId} className="py-2.5 flex items-center justify-between text-xs">
                            <div>
                              <div className="font-medium text-slate-900 dark:text-white">{r.orgName}</div>
                              <div className="text-slate-500 uppercase">{r.planId} · {r.billingCycle} · {new Date(r.renewsAt).toLocaleDateString()}</div>
                            </div>
                            <span className="font-mono font-semibold tabular-nums">{formatINR(r.priceInr)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </Card>
                </div>
              </div>
            )
          )}

          {activeTab === 'tenants' && <TenantsTab />}
          {activeTab === 'users' && <UsersTab />}
          {activeTab === 'plans' && <PlansTab />}
          {activeTab === 'features' && <FeaturesMatrixTab />}
          {activeTab === 'addons' && <AddonsAndCouponsTab />}
          {activeTab === 'gateways' && <GatewaysTab />}
          {activeTab === 'finance' && <FinanceTab />}
          {activeTab === 'tickets' && <SupportTicketsTab />}
          {activeTab === 'requests' && <RequestsTab onOpenTickets={() => setActiveTab('tickets')} />}
          {activeTab === 'announcements' && <AnnouncementsTab />}
          {activeTab === 'reports' && <ReportsTab />}
          {activeTab === 'audit' && <LogsTab mode="audit" />}
          {activeTab === 'errors' && <LogsTab mode="errors" />}
          {activeTab === 'settings' && <GlobalSettingsTab />}
        </main>
        <PersonalSettingsModal open={personalSettingsOpen} onOpenChange={setPersonalSettingsOpen} />
      </div>
    </div>
  );
};
