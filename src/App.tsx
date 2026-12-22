import React, { useCallback, useEffect, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { AdminPortalView } from './components/AdminPortalView.tsx';
import { AppShell } from './components/AppShell.tsx';
import { MasterActivatePage, UserSignInPage, UserSignupPage } from './components/AuthPages.tsx';
import { CommercialLandingPage } from './components/CommercialLandingPage.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { InvoiceEditorView } from './components/InvoiceEditorView.tsx';
import { InvoicesView } from './components/InvoicesView.tsx';
import { NotificationsAndEmailsView } from './components/NotificationsAndEmailsView.tsx';
import {
  ExpensesView,
  InventoryView,
  ItemsView,
  PurchasesView,
  TimeTrackingView,
} from './components/OperationsView.tsx';
import { PartiesView } from './components/PartiesView.tsx';
import { PaymentsView } from './components/PaymentsView.tsx';
import { PosView } from './components/PosView.tsx';
import {
  ClientLoginPortal,
  PublicCustomerPortal,
  PublicSharePage,
  PublicStorefront,
  StoreManagerView,
} from './components/PublicPortalsAndStoreView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import {
  CreditDebitNotesView,
  QuotesView,
  RecurringView,
} from './components/SalesModulesView.tsx';
import { ImportExportView, SettingsView } from './components/SettingsAndImportView.tsx';
import { SubscriptionBillingView } from './components/SubscriptionBillingView.tsx';
import { Button, Modal, SkeletonRows } from './components/ui/primitives.tsx';
import { authFetch, fetchSetupStatus, logOut, restoreSession, subscribeAuthState, type SessionUser } from './lib/firebase.ts';
import type { InvoiceRecord, NavView, Organization, OrgRole, WorkspaceData } from './types/app.ts';

export default function App() {
  // Public routes via URL query parameters (works cleanly in iframe/SPA without path issues)
  const params = new URLSearchParams(window.location.search);
  const publicShareToken = params.get('share');
  const publicPortalToken = params.get('portal');
  const publicStoreSlug = params.get('store');
  const isClientPortalUrl = params.get('client') === '1';

  const [clientPortalMode, setClientPortalMode] = useState(isClientPortalUrl);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('vf-theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('vf-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  if (publicShareToken) {
    return (
      <>
        <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
        <PublicSharePage token={publicShareToken} />
      </>
    );
  }
  if (publicPortalToken) {
    return (
      <>
        <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
        <PublicCustomerPortal portalToken={publicPortalToken} />
      </>
    );
  }
  if (publicStoreSlug) {
    return (
      <>
        <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
        <PublicStorefront slug={publicStoreSlug} />
      </>
    );
  }
  if (clientPortalMode) {
    return (
      <>
        <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
        <ClientLoginPortal
          onBackToLanding={() => {
            setClientPortalMode(false);
            if (window.location.search.includes('client=1')) {
              window.history.replaceState({}, '', window.location.pathname);
            }
          }}
        />
      </>
    );
  }

  return (
    <AuthenticatedApp
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      onOpenClientPortal={() => setClientPortalMode(true)}
    />
  );
}

const AuthenticatedApp: React.FC<{
  darkMode: boolean;
  onToggleDark: () => void;
  onOpenClientPortal: () => void;
}> = ({
  darkMode,
  onToggleDark,
  onOpenClientPortal,
}) => {
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [masterActivationAvailable, setMasterActivationAvailable] = useState<boolean>(false);
  const initialParams = new URLSearchParams(window.location.search);
  const initialResetToken = initialParams.get('resetToken') || '';
  const initialMasterActivate = initialParams.get('master') === '1';
  const [resetToken, setResetToken] = useState<string>(initialResetToken);
  const [authPage, setAuthPage] = useState<'landing' | 'signin' | 'signup' | 'master-activate'>(
    initialResetToken ? 'signin' : initialMasterActivate ? 'master-activate' : 'landing',
  );
  const [signupPrefillEmail, setSignupPrefillEmail] = useState('');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<number>(0);
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [editingInvoiceId, setEditingInvoiceId] = useState<number | undefined>(undefined);
  const [cloneSource, setCloneSource] = useState<InvoiceRecord | undefined>(undefined);
  const [simulatedRole, setSimulatedRole] = useState<OrgRole>('Admin');
  const [pendingPosCount, setPendingPosCount] = useState(0);
  const [planLimitModal, setPlanLimitModal] = useState<{ message: string } | null>(null);

  useEffect(() => {
    const onPlanLimit = (ev: Event) => {
      const detail = (ev as CustomEvent<{ message?: string }>).detail;
      setPlanLimitModal({
        message: detail?.message || 'You have reached your current plan limit. Upgrade your plan to continue.',
      });
    };
    window.addEventListener('vf:plan-limit', onPlanLimit);
    return () => window.removeEventListener('vf:plan-limit', onPlanLimit);
  }, []);

  useEffect(() => {
    const unsub = subscribeAuthState((u) => {
      setSessionUser(u);
    });
    Promise.all([
      restoreSession().catch(() => null),
      fetchSetupStatus()
        .then((st) => {
          const available = Boolean(st.masterActivationAvailable ?? !st.adminExists);
          setMasterActivationAvailable(available);
          if (!available) {
            setAuthPage((prev) => (prev === 'master-activate' ? 'signin' : prev));
          }
        })
        .catch(() => {
          setMasterActivationAvailable(false);
        }),
    ]).finally(() => {
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadBootstrap = useCallback(async () => {
    if (!sessionUser) return;
    setLoadingWorkspace(true);
    try {
      const resp = await authFetch('/api/bootstrap');
      if (resp.status === 401) {
        toast.error('Session expired. Please sign in again.');
        await logOut();
        return;
      }
      if (!resp.ok) throw new Error('Bootstrap failed');
      const data = (await resp.json()) as { organizations: Organization[] };
      setOrganizations(data.organizations);
      if (data.organizations.length > 0) {
        const chosen = data.organizations.find((o) => o.id === activeOrgId)?.id ?? data.organizations[0].id;
        setActiveOrgId(chosen);
      }
    } catch (err) {
      console.error(err);
      toast.error('Unable to reach server. Retrying or check your connection.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, [sessionUser, activeOrgId]);

  const loadWorkspace = useCallback(async (orgId: number) => {
    if (!sessionUser || !orgId) return;
    setLoadingWorkspace(true);
    try {
      const resp = await authFetch('/api/workspace', { orgId });
      if (resp.status === 401) {
        toast.error('Session expired. Please sign in again.');
        await logOut();
        return;
      }
      if (!resp.ok) throw new Error('Workspace fetch failed');
      const data = (await resp.json()) as WorkspaceData;
      setWorkspace(data);
      setSimulatedRole(data.role || 'Admin');
    } catch (err) {
      console.error(err);
      toast.error('Failed to load workspace data.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, [sessionUser]);

  useEffect(() => {
    if (sessionUser) {
      loadBootstrap();
    } else {
      setOrganizations([]);
      setWorkspace(null);
      setActiveOrgId(0);
      fetchSetupStatus()
        .then((st) => {
          setMasterActivationAvailable(Boolean(st.masterActivationAvailable ?? !st.adminExists));
        })
        .catch(() => {});
    }
  }, [sessionUser]);

  useEffect(() => {
    if (activeOrgId > 0) {
      loadWorkspace(activeOrgId);
    }
  }, [activeOrgId, loadWorkspace]);

  const handleNavigate = useCallback((view: NavView, invoiceId?: number, cloneFrom?: InvoiceRecord) => {
    setActiveView(view);
    setEditingInvoiceId(invoiceId);
    setCloneSource(cloneFrom);
  }, []);

  const handleMarkAllRead = async () => {
    if (!workspace) return;
    await authFetch('/api/notifications/read-all', { method: 'POST', orgId: workspace.organization.id });
    loadWorkspace(workspace.organization.id);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-64">
          <SkeletonRows rows={3} />
        </div>
      </div>
    );
  }

  if (!sessionUser) {
    if (authPage === 'master-activate') {
      return (
        <>
          <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
          <MasterActivatePage
            onBack={() => {
              if (window.location.search.includes('master=1')) {
                window.history.replaceState({}, '', window.location.pathname);
              }
              setAuthPage('landing');
            }}
            onComplete={() => {
              setMasterActivationAvailable(false);
              if (window.location.search.includes('master=1')) {
                window.history.replaceState({}, '', window.location.pathname);
              }
              setAuthPage('landing');
            }}
          />
        </>
      );
    }
    if (authPage === 'signin') {
      return (
        <>
          <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
          <UserSignInPage
            resetToken={resetToken}
            masterActivationAvailable={masterActivationAvailable}
            onClearResetToken={() => {
              setResetToken('');
              if (window.location.search.includes('resetToken')) {
                window.history.replaceState({}, '', window.location.pathname);
              }
            }}
            onBack={() => setAuthPage('landing')}
            onGoToSignup={() => setAuthPage('signup')}
            onOpenMasterActivate={() => setAuthPage('master-activate')}
            onOpenClientPortal={onOpenClientPortal}
          />
        </>
      );
    }
    if (authPage === 'signup') {
      return (
        <>
          <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
          <UserSignupPage
            initialEmail={signupPrefillEmail}
            onBack={() => setAuthPage('landing')}
            onGoToSignIn={() => setAuthPage('signin')}
          />
        </>
      );
    }
    return (
      <>
        <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
        <CommercialLandingPage
          onOpenSignIn={() => setAuthPage('signin')}
          onOpenSignup={(prefill) => {
            setSignupPrefillEmail(prefill || '');
            setAuthPage('signup');
          }}
          onOpenClientPortal={onOpenClientPortal}
        />
      </>
    );
  }

  const isPlatformAdmin = Boolean(sessionUser.isPlatformAdmin);

  return (
    <>
      <Toaster position="top-right" richColors theme={darkMode ? 'dark' : 'light'} />
      <AppShell
        organizations={organizations}
        activeOrgId={activeOrgId}
        onSwitchOrg={(id) => {
          setActiveOrgId(id);
          setActiveView('dashboard');
        }}
        workspace={workspace}
        activeView={activeView}
        onNavigate={handleNavigate}
        userEmail={sessionUser.email || ''}
        userName={sessionUser.name || sessionUser.email?.split('@')[0] || 'User'}
        isPlatformAdmin={isPlatformAdmin}
        darkMode={darkMode}
        onToggleDark={onToggleDark}
        effectiveRole={simulatedRole}
        onChangeSimulatedRole={setSimulatedRole}
        onMarkAllRead={handleMarkAllRead}
        pendingPosCount={pendingPosCount}
      >
        {!workspace || (loadingWorkspace && workspace.organization.id !== activeOrgId) ? (
          <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <SkeletonRows rows={8} />
          </div>
        ) : (
          <>
            {activeView === 'dashboard' && <DashboardView workspace={workspace} onNavigate={handleNavigate} />}
            {activeView === 'invoices' && (
              <InvoicesView
                workspace={workspace}
                onNavigate={handleNavigate}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'invoice-editor' && (
              <InvoiceEditorView
                workspace={workspace}
                invoiceId={editingInvoiceId}
                cloneFrom={cloneSource}
                onNavigate={handleNavigate}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'quotes' && (
              <QuotesView
                workspace={workspace}
                onNavigate={handleNavigate}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'recurring' && (
              <RecurringView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'payments' && (
              <PaymentsView
                workspace={workspace}
                isPlatformAdmin={isPlatformAdmin}
                onNavigateSettings={() => handleNavigate('settings')}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'notes' && (
              <CreditDebitNotesView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'parties' && (
              <PartiesView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'items' && (
              <ItemsView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'inventory' && (
              <InventoryView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'purchases' && (
              <PurchasesView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'expenses' && (
              <ExpensesView
                workspace={workspace}
                onNavigate={handleNavigate}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'time-tracking' && (
              <TimeTrackingView
                workspace={workspace}
                onNavigate={handleNavigate}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'pos' && (
              <PosView
                workspace={workspace}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
                onPendingChange={setPendingPosCount}
              />
            )}
            {activeView === 'store' && (
              <StoreManagerView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'reports' && (
              <ReportsView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'notifications' && (
              <NotificationsAndEmailsView
                workspace={workspace}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
              />
            )}
            {activeView === 'import-export' && (
              <ImportExportView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'billing' && (
              <SubscriptionBillingView workspace={workspace} onRefresh={() => loadWorkspace(workspace.organization.id)} />
            )}
            {activeView === 'admin' && isPlatformAdmin && (
              <AdminPortalView
                workspace={workspace}
                userEmail={sessionUser.email || ''}
                effectiveRole={simulatedRole}
                onChangeSimulatedRole={setSimulatedRole}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
                onReloadBootstrap={loadBootstrap}
              />
            )}
            {activeView === 'admin' && !isPlatformAdmin && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                Platform settings are restricted to the platform administrator account. To collect payments from your customers, go to <strong>Org Settings</strong> to add your Bank Details &amp; UPI QR.
              </div>
            )}
            {activeView === 'settings' && (
              <SettingsView
                workspace={workspace}
                effectiveRole={simulatedRole}
                onChangeSimulatedRole={setSimulatedRole}
                onRefresh={() => loadWorkspace(workspace.organization.id)}
                onReloadBootstrap={loadBootstrap}
              />
            )}
          </>
        )}
      </AppShell>

      <Modal
        open={Boolean(planLimitModal)}
        onOpenChange={(o) => !o && setPlanLimitModal(null)}
        title="Plan Limit Reached"
        description="Upgrade your plan to unlock higher monthly limits and keep your business moving."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {planLimitModal?.message}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPlanLimitModal(null)}>Close</Button>
            <Button
              onClick={() => {
                setPlanLimitModal(null);
                setActiveView('billing');
              }}
            >
              View Plans &amp; Upgrade
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
};
