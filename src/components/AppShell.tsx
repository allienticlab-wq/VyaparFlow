import { Command } from 'cmdk';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  Clock,
  CreditCard,
  Download,
  FileCheck2,
  FileMinus2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Repeat,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Sun,
  Upload,
  Users,
  Warehouse,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';
import { isFeatureEnabled, isFeatureGloballyDisabled, VIEW_TO_FEATURE_KEY } from '../lib/features.ts';
import { authFetch, logOut } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import type { NavView, Organization, OrgRole, WorkspaceData } from '../types/app.ts';
import { PersonalSettingsModal } from './PersonalSettingsModal.tsx';
import { Button, Modal } from './ui/primitives.tsx';

interface NavGroup {
  label: string;
  items: Array<{ id: NavView; label: string; icon: React.FC<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Sales & Billing',
    items: [
      { id: 'invoices', label: 'Invoices', icon: FileText },
      { id: 'quotes', label: 'Quotes & Challans', icon: FileCheck2 },
      { id: 'recurring', label: 'Recurring Invoices', icon: Repeat },
      { id: 'payments', label: 'Payments & Links', icon: CreditCard },
      { id: 'notes', label: 'Credit & Debit Notes', icon: FileMinus2 },
    ],
  },
  {
    label: 'Operations',
    items: [
      { id: 'parties', label: 'Customers & Vendors', icon: Users },
      { id: 'items', label: 'Items & Services', icon: Package },
      { id: 'inventory', label: 'Inventory & Stock', icon: Warehouse },
      { id: 'purchases', label: 'Purchases & ITC', icon: ShoppingBag },
      { id: 'expenses', label: 'Expenses', icon: Receipt },
      { id: 'time-tracking', label: 'Time Tracking', icon: Clock },
    ],
  },
  {
    label: 'Channels & Compliance',
    items: [
      { id: 'pos', label: 'POS Fast Billing', icon: ShoppingCart },
      { id: 'store', label: 'Online Storefront', icon: Store },
      { id: 'reports', label: 'Reports & GSTR-1/3B', icon: BarChart3 },
      { id: 'notifications', label: 'Emails & Alerts', icon: Mail },
      { id: 'import-export', label: 'Import & Backup', icon: Upload },
      { id: 'billing', label: 'Plans & Billing', icon: Sparkles },
      { id: 'admin', label: 'Admin Portal', icon: ShieldCheck },
      { id: 'super-admin', label: 'Super Admin Console', icon: ShieldCheck },
      { id: 'settings', label: 'Org Settings', icon: Settings },
    ],
  },
];

const VIEW_TITLES: Record<NavView, string> = {
  dashboard: 'Executive Dashboard',
  invoices: 'Tax Invoices',
  'invoice-editor': 'Invoice Studio',
  quotes: 'Quotes, Proforma & Challans',
  recurring: 'Recurring Billing',
  payments: 'Payments & UPI Links',
  notes: 'Credit & Debit Notes',
  parties: 'Customers & Vendors',
  items: 'Items & HSN Catalog',
  inventory: 'Multi-Warehouse Inventory',
  purchases: 'Purchases & Input Tax Credit',
  expenses: 'Expenses & Billables',
  'time-tracking': 'Projects & Time Tracking',
  pos: 'POS Fast Billing',
  store: 'Online Catalog & Storefront',
  reports: 'Reports & GST Returns',
  notifications: 'Email Logs & Notification Center',
  'import-export': 'Bulk Import & Full Backup',
  billing: 'Plans & Commercial Billing',
  admin: 'Admin Portal & API Setup',
  'super-admin': 'Super Admin Console',
  settings: 'Organization, GSTINs & Team',
};

const VIEW_TITLES_HI: Record<NavView, string> = {
  dashboard: 'कार्यकारी डैशबोर्ड',
  invoices: 'GST टैक्स इनवॉइस',
  'invoice-editor': 'इनवॉइस स्टूडियो',
  quotes: 'कोटेशन, प्रोफॉर्मा और चालान',
  recurring: 'आवर्ती बिलिंग',
  payments: 'भुगतान और UPI लिंक',
  notes: 'क्रेडिट और डेबिट नोट',
  parties: 'ग्राहक और विक्रेता',
  items: 'आइटम और HSN कैटलॉग',
  inventory: 'मल्टी-वेयरहाउस स्टॉक',
  purchases: 'खरीद और इनपुट टैक्स क्रेडिट',
  expenses: 'खर्च और बिलिंग',
  'time-tracking': 'प्रोजेक्ट और समय ट्रैकिंग',
  pos: 'POS तेज़ बिलिंग',
  store: 'ऑनलाइन कैटलॉग और स्टोर',
  reports: 'रिपोर्ट और GSTR रिटर्न',
  notifications: 'ईमेल लॉग और सूचनाएं',
  'import-export': 'बल्क इम्पोर्ट और बैकअप',
  billing: 'प्लान और बिलिंग',
  admin: 'एडमिन पोर्टल और API',
  'super-admin': 'सुपर एडमिन कंसोल',
  settings: 'संगठन, GSTIN और टीम',
};

const NAV_LABELS_HI: Record<NavView, string> = {
  dashboard: 'डैशबोर्ड',
  invoices: 'इनवॉइस',
  'invoice-editor': 'नया इनवॉइस',
  quotes: 'कोटेशन व चालान',
  recurring: 'आवर्ती इनवॉइस',
  payments: 'भुगतान व लिंक',
  notes: 'क्रेडिट/डेबिट नोट',
  parties: 'ग्राहक व विक्रेता',
  items: 'आइटम व सेवाएं',
  inventory: 'इन्वेंटरी व स्टॉक',
  purchases: 'खरीद व ITC',
  expenses: 'खर्च',
  'time-tracking': 'टाइम ट्रैकिंग',
  pos: 'POS तेज़ बिलिंग',
  store: 'ऑनलाइन स्टोर',
  reports: 'रिपोर्ट व GSTR',
  notifications: 'ईमेल व अलर्ट',
  'import-export': 'इम्पोर्ट व बैकअप',
  billing: 'प्लान व बिलिंग',
  admin: 'एडमिन पोर्टल',
  'super-admin': 'सुपर एडमिन',
  settings: 'सेटिंग्स',
};

const GROUP_LABELS_HI: Record<string, string> = {
  Overview: 'सारांश',
  'Sales & Billing': 'बिक्री और बिलिंग',
  Operations: 'संचालन',
  'Channels & Compliance': 'चैनल और अनुपालन',
};

export const AppShell: React.FC<{
  organizations: Organization[];
  activeOrgId: number;
  onSwitchOrg: (id: number) => void;
  workspace: WorkspaceData | null;
  activeView: NavView;
  onNavigate: (view: NavView, invoiceId?: number) => void;
  userEmail: string;
  userName: string;
  isPlatformAdmin?: boolean;
  darkMode: boolean;
  onToggleDark: () => void;
  effectiveRole: OrgRole;
  onChangeSimulatedRole: (role: OrgRole) => void;
  onMarkAllRead: () => void;
  pendingPosCount: number;
  children: React.ReactNode;
}> = ({
  organizations,
  activeOrgId,
  onSwitchOrg,
  workspace,
  activeView,
  onNavigate,
  userEmail,
  userName,
  isPlatformAdmin = false,
  darkMode,
  onToggleDark,
  effectiveRole,
  onChangeSimulatedRole,
  onMarkAllRead,
  pendingPosCount,
  children,
}) => {
  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if ((item.id === 'admin' || item.id === 'super-admin') && !isPlatformAdmin) return false;
      const fKey = VIEW_TO_FEATURE_KEY[item.id];
      if (fKey && isFeatureGloballyDisabled(workspace, fKey)) return false;
      return true;
    }),
  })).filter((g) => g.items.length > 0);
  const platformName = workspace?.platform?.platformName?.trim() || 'VyaparFlow GST';
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const [personalSettingsOpen, setPersonalSettingsOpen] = useState(false);
  const [announcementsList, setAnnouncementsList] = useState<Array<{ id: number; title: string; message: string; severity: string }>>([]);
  const [dismissedIds, setDismissedIds] = useState<number[]>([]);
  const [lang, setLang] = useState<'en' | 'hi'>(() => (localStorage.getItem('vf-lang') === 'hi' ? 'hi' : 'en'));
  const impersonationNotice = typeof window !== 'undefined' ? sessionStorage.getItem('vf_impersonation_notice') : null;

  useEffect(() => {
    if (!workspace?.organization?.id) return;
    let active = true;
    authFetch('/api/saas/announcements', { orgId: workspace.organization.id })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { announcements?: Array<{ id: number; title: string; message: string; severity: string }> } | null) => {
        if (active && d?.announcements) setAnnouncementsList(d.announcements);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [workspace?.organization?.id]);

  const toggleLang = () => {
    setLang((prev) => {
      const next = prev === 'en' ? 'hi' : 'en';
      localStorage.setItem('vf-lang', next);
      return next;
    });
  };

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const unreadCount = (workspace?.notifications ?? []).filter((n) => !n.isRead).length;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        onNavigate('invoice-editor');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onNavigate]);

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="flex flex-col overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-4 border-b border-slate-100 dark:border-slate-800">
          <button
            onClick={() => {
              onNavigate('dashboard');
              setSidebarOpen(false);
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white font-display font-bold text-sm shrink-0">
              {platformName.slice(0, 2).toUpperCase()}
            </div>
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate max-w-[165px]">
              {platformName}
            </span>
          </button>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Business Switcher */}
        <div className="px-3 pt-3 pb-2">
          <label className="sr-only" htmlFor="org-switcher">Active Business</label>
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <select
              id="org-switcher"
              value={activeOrgId}
              onChange={(e) => onSwitchOrg(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}{o.gstin ? ` (${o.gstin.slice(0, 2)})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav className="flex-1 space-y-5 px-3 py-2" aria-label="Primary Navigation">
          {visibleNavGroups.map((group) => (
            <div key={group.label}>
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 dark:text-slate-500">
                {lang === 'hi' ? (GROUP_LABELS_HI[group.label] || group.label) : group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activeView === item.id ||
                    (item.id === 'invoices' && activeView === 'invoice-editor');
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onNavigate(item.id);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{lang === 'hi' ? NAV_LABELS_HI[item.id] : item.label}</span>
                      </span>
                      {item.id === 'pos' && pendingPosCount > 0 && (
                        <span className="font-mono text-xs text-amber-600 dark:text-amber-400">
                          {pendingPosCount}
                        </span>
                      )}
                      {(() => {
                        const fKey = VIEW_TO_FEATURE_KEY[item.id];
                        if (!fKey || isFeatureEnabled(workspace, fKey)) return null;
                        return <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
                      })()}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* User & Role Footer */}
      <div className="border-t border-slate-100 p-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-700 dark:bg-indigo-950/70 dark:border-indigo-800 dark:text-indigo-300 shrink-0">
            {userName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {userName}
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {effectiveRole} · {userEmail}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPersonalSettingsOpen(true)}
            title="Personal Settings"
            aria-label="Personal Settings"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <Settings className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              sessionStorage.removeItem('vf_impersonation_notice');
              void logOut();
            }}
            title="Sign Out"
            aria-label="Sign Out"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-10 w-64 max-w-[80vw] h-full">{SidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract) */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 sm:px-6 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 no-print">
          {/* Zone 1: Menu + Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 truncate max-w-[180px]">
                {workspace?.organization?.name || 'Workspace'}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {lang === 'hi' ? VIEW_TITLES_HI[activeView] : VIEW_TITLES[activeView]}
              </h1>
            </div>
          </div>

          {/* Zone 2: Global Cmd+K Search */}
          <div className="hidden md:flex flex-1 max-w-md justify-center">
            <button
              onClick={() => setCmdOpen(true)}
              className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 hover:border-slate-300 hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/80 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                <span>Search invoices, GSTINs, items, modules...</span>
              </span>
              <kbd className="font-mono text-[11px] text-slate-400">⌘K</kbd>
            </button>
          </div>

          {/* Zone 3: Quick Actions, Bell, Theme, Primary CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setCmdOpen(true)}
              className="md:hidden rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Global Search"
            >
              <Search className="h-4 w-4" />
            </button>

            {!isInstalled && (isInstallable || isIOS) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => (isInstallable ? install() : setIosModalOpen(true))}
                className="hidden sm:inline-flex"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install App</span>
              </Button>
            )}

            {/* Quick Create (+) */}
            <div className="relative">
              <button
                onClick={() => setQuickOpen((v) => !v)}
                aria-label="Quick Create"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
              {quickOpen && (
                <div
                  className="absolute right-0 mt-2 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900 z-50"
                  onMouseLeave={() => setQuickOpen(false)}
                >
                  <button
                    onClick={() => {
                      setQuickOpen(false);
                      onNavigate('invoice-editor');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FilePlus2 className="h-4 w-4 text-indigo-600" />
                    <span>New Tax Invoice</span>
                  </button>
                  <button
                    onClick={() => {
                      setQuickOpen(false);
                      onNavigate('quotes');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileCheck2 className="h-4 w-4 text-indigo-600" />
                    <span>New Estimate / Proforma</span>
                  </button>
                  <button
                    onClick={() => {
                      setQuickOpen(false);
                      onNavigate('pos');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ShoppingCart className="h-4 w-4 text-indigo-600" />
                    <span>Open POS Terminal</span>
                  </button>
                  <button
                    onClick={() => {
                      setQuickOpen(false);
                      onNavigate('parties');
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Users className="h-4 w-4 text-indigo-600" />
                    <span>Add Customer / Vendor</span>
                  </button>
                </div>
              )}
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 font-mono text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Notifications
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          onMarkAllRead();
                        }}
                        className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                      >
                        Mark all read
                      </button>
                      <button
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate('notifications');
                        }}
                        className="text-[11px] font-medium text-slate-500 hover:underline cursor-pointer"
                      >
                        View all
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                    {(workspace?.notifications ?? []).slice(0, 5).map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          setNotifOpen(false);
                          onNavigate((n.linkView as NavView) || 'notifications');
                        }}
                        className={`w-full rounded-lg p-2 text-left text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                          n.isRead ? 'opacity-65' : 'bg-indigo-50/40 dark:bg-indigo-950/30'
                        }`}
                      >
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</div>
                        <div className="mt-0.5 text-slate-500 dark:text-slate-400">{n.message}</div>
                      </button>
                    ))}
                    {(workspace?.notifications ?? []).length === 0 && (
                      <p className="py-4 text-center text-xs text-slate-400">No notifications yet.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Language Toggle (English / Hindi) */}
            <button
              type="button"
              onClick={toggleLang}
              title="Switch English / Hindi"
              aria-label="Switch Language"
              className="flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'en' ? 'EN / हिं' : 'हिं / EN'}
            </button>

            {/* Theme Toggle */}
            <button
              onClick={onToggleDark}
              aria-label="Toggle Light/Dark Theme"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Button size="sm" onClick={() => onNavigate('invoice-editor')}>
              <FilePlus2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{lang === 'hi' ? 'नया इनवॉइस' : 'New Invoice'}</span>
            </Button>
          </div>
        </header>

        {/* Role Preview Strip when simulating non-Admin role */}
        {effectiveRole !== (workspace?.role || 'Admin') && (
          <div className="flex items-center justify-between bg-amber-50 px-6 py-1.5 text-xs text-amber-800 border-b border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900 no-print">
            <span>Previewing workspace with <strong>{effectiveRole}</strong> permissions.</span>
            <button
              onClick={() => onChangeSimulatedRole(workspace?.role || 'Admin')}
              className="font-semibold underline cursor-pointer"
            >
              Restore {workspace?.role || 'Admin'}
            </button>
          </div>
        )}

        {/* Audited Support Access Banner */}
        {impersonationNotice && (
          <div className="flex items-center justify-between bg-indigo-600 px-6 py-2 text-xs text-white no-print">
            <span><strong>Support Mode:</strong> {impersonationNotice}</span>
            <button
              onClick={() => {
                sessionStorage.removeItem('vf_impersonation_notice');
                void logOut();
              }}
              className="font-semibold underline cursor-pointer"
            >
              Exit Session
            </button>
          </div>
        )}

        {/* Grace / Expired Subscription Status Banner */}
        {workspace?.subscription && ['grace_period', 'past_due', 'expired'].includes(workspace.subscription.status) && (
          <div className="flex items-center justify-between bg-amber-50 px-6 py-2 text-xs text-amber-900 border-b border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900 no-print">
            <span>
              Your subscription status is <strong>{workspace.subscription.status.replace('_', ' ')}</strong>. Renew now to avoid service interruption.
            </span>
            <button onClick={() => onNavigate('billing')} className="font-semibold underline cursor-pointer">
              Manage Billing
            </button>
          </div>
        )}

        {/* Targeted Platform Announcements */}
        {announcementsList
          .filter((a) => !dismissedIds.includes(a.id))
          .slice(0, 1)
          .map((a) => (
            <div
              key={a.id}
              className={`flex items-center justify-between gap-4 px-6 py-2 text-xs border-b no-print ${
                a.severity === 'critical'
                  ? 'bg-red-50 text-red-900 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-900'
                  : a.severity === 'warning'
                    ? 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900'
                    : 'bg-indigo-50 text-indigo-900 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-900'
              }`}
            >
              <span><strong>{a.title}:</strong> {a.message}</span>
              <button
                onClick={() => setDismissedIds((prev) => [...prev, a.id])}
                className="opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss announcement"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

        {/* Admin Maintenance Mode Banner */}
        {workspace?.platform?.maintenanceMode && (
          <div className="flex items-center gap-2.5 bg-amber-100 px-6 py-2.5 text-xs text-amber-950 border-b border-amber-300 dark:bg-amber-950/60 dark:text-amber-100 dark:border-amber-800 no-print">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Maintenance Notice:</strong>{' '}
              {workspace.platform.maintenanceMessage?.trim() ||
                'Scheduled platform maintenance is in progress. Some actions may be temporarily limited.'}
            </span>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 pb-20 sm:p-6 lg:pb-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
        <PersonalSettingsModal open={personalSettingsOpen} onOpenChange={setPersonalSettingsOpen} />
      </div>

      {/* Responsive Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Quick Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 no-print"
      >
        <div className="grid grid-cols-5 h-14">
          {[
            { id: 'dashboard' as NavView, icon: LayoutDashboard, en: 'Home', hi: 'होम' },
            { id: 'invoices' as NavView, icon: FileText, en: 'Invoices', hi: 'बिल' },
            { id: 'pos' as NavView, icon: ShoppingCart, en: 'POS', hi: 'POS' },
            { id: 'parties' as NavView, icon: Users, en: 'Parties', hi: 'पार्टी' },
            { id: 'reports' as NavView, icon: BarChart3, en: 'GST', hi: 'रिपोर्ट' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeView === tab.id || (tab.id === 'invoices' && activeView === 'invoice-editor');
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onNavigate(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                  active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{lang === 'hi' ? tab.hi : tab.en}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-16 lg:bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg no-print">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Offline Mode — POS bills will queue locally and sync automatically on reconnect.</span>
        </div>
      )}

      {/* Global Cmd+K Command Palette */}
      <Modal
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        title="Quick Search & Navigation"
        description="Jump to any module, invoice, customer, or catalog item (⌘K)"
        maxWidth="max-w-lg"
      >
        <Command className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="flex items-center border-b border-slate-200 px-3 dark:border-slate-800">
            <Search className="mr-2 h-4 w-4 text-slate-400" />
            <Command.Input
              placeholder="Type invoice number, customer name, HSN, or module..."
              className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
            />
          </div>
          <Command.List className="max-h-80 overflow-y-auto p-2 space-y-2">
            <Command.Empty className="py-6 text-center text-sm text-slate-400">
              No matching records found.
            </Command.Empty>
            <Command.Group heading="Modules" className="text-xs font-semibold text-slate-400 px-2">
              {visibleNavGroups.flatMap((g) => g.items).map((nav) => (
                <Command.Item
                  key={nav.id}
                  onSelect={() => {
                    onNavigate(nav.id);
                    setCmdOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-700 aria-selected:bg-indigo-50 aria-selected:text-indigo-700 dark:text-slate-200 dark:aria-selected:bg-indigo-950/60 cursor-pointer"
                >
                  <nav.icon className="h-4 w-4" />
                  <span>{nav.label}</span>
                </Command.Item>
              ))}
            </Command.Group>
            {workspace && workspace.invoices.length > 0 && (
              <Command.Group heading="Invoices" className="text-xs font-semibold text-slate-400 px-2">
                {workspace.invoices.slice(0, 8).map((inv) => (
                  <Command.Item
                    key={inv.id}
                    onSelect={() => {
                      onNavigate('invoice-editor', inv.id);
                      setCmdOpen(false);
                    }}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-sm text-slate-700 aria-selected:bg-indigo-50 dark:text-slate-200 dark:aria-selected:bg-indigo-950/60 cursor-pointer"
                  >
                    <span className="font-mono">{inv.invoiceNumber}</span>
                    <span className="font-mono text-xs text-slate-500">
                      {formatINR(inv.grandTotal, inv.currency)}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {workspace && workspace.parties.length > 0 && (
              <Command.Group heading="Customers & Vendors" className="text-xs font-semibold text-slate-400 px-2">
                {workspace.parties.slice(0, 8).map((p) => (
                  <Command.Item
                    key={p.id}
                    onSelect={() => {
                      onNavigate('parties');
                      setCmdOpen(false);
                    }}
                    className="flex items-center justify-between rounded-lg px-2.5 py-2 text-sm text-slate-700 aria-selected:bg-indigo-50 dark:text-slate-200 dark:aria-selected:bg-indigo-950/60 cursor-pointer"
                  >
                    <span>{p.companyName || p.name}</span>
                    <span className="font-mono text-xs text-slate-400">{p.gstin || 'Unregistered'}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </Modal>

      {/* iOS Install Guide */}
      <Modal
        open={iosModalOpen}
        onOpenChange={setIosModalOpen}
        title="Install VyaparFlow on iOS"
        maxWidth="max-w-sm"
      >
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          1. Tap the <strong>Share</strong> icon in your Safari toolbar.<br />
          2. Scroll down and select <strong>Add to Home Screen</strong> for instant offline POS access.
        </p>
      </Modal>
    </div>
  );
};
