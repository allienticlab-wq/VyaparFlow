import {
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  Warehouse,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch, updateAccountCredentials } from '../lib/firebase.ts';
import { validateGSTIN } from '../shared/gst.ts';
import type { OrgIntegrationsInfo, OrgMember, OrgRole, WorkspaceData } from '../types/app.ts';
import { AdminSaasCustomersPanel } from './AdminSaasCustomersPanel.tsx';
import { SubscriptionBillingView } from './SubscriptionBillingView.tsx';
import { Button, Card, CHECKBOX_CLASS, Input, Modal, Select, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

type AdminTab = 'customers' | 'apis' | 'users' | 'business' | 'series' | 'billing' | 'audit';

export const AdminPortalView: React.FC<{
  workspace: WorkspaceData;
  userEmail?: string;
  effectiveRole: OrgRole;
  onChangeSimulatedRole: (role: OrgRole) => void;
  onRefresh: () => void;
  onReloadBootstrap: () => void;
}> = ({ workspace, userEmail = '', effectiveRole, onChangeSimulatedRole, onRefresh, onReloadBootstrap }) => {
  const isAdmin = workspace.role === 'Admin';
  const [tab, setTab] = useState<AdminTab>(isAdmin ? 'customers' : 'users');
  const [integrations, setIntegrations] = useState<OrgIntegrationsInfo>(
    workspace.integrations ?? {
      payuEnabled: true,
      payuMode: 'sandbox',
      zohoEnabled: true,
      zohoMode: 'sandbox',
      emailProvider: 'sandbox',
      irpEnabled: true,
      irpMode: 'sandbox',
    },
  );

  // Secret input fields stay empty unless the admin explicitly enters a new value
  const [apiForm, setApiForm] = useState({
    payuEnabled: true,
    payuMode: 'sandbox' as 'sandbox' | 'live',
    payuMerchantKey: '',
    payuMerchantSalt: '',
    zohoEnabled: true,
    zohoMode: 'sandbox' as 'sandbox' | 'live',
    zohoAccountId: '',
    zohoApiKey: '',
    zohoWebhookSecret: '',
    payglocalEnabled: true,
    payglocalMode: 'sandbox' as 'sandbox' | 'live',
    payglocalMerchantId: '',
    payglocalApiKey: '',
    payglocalWebhookSecret: '',
    emailProvider: 'sandbox' as 'sandbox' | 'smtp' | 'resend' | 'zoho_cpaas',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    smtpFrom: '',
    resendApiKey: '',
    zohoCpaasRegion: 'in' as 'in' | 'com' | 'zeptomail_com' | 'eu' | 'au' | 'ca' | 'jp',
    zohoCpaasApiKey: '',
    zohoCpaasFromEmail: '',
    zohoCpaasFromName: '',
    irpEnabled: true,
    irpMode: 'sandbox' as 'sandbox' | 'live',
    irpClientId: '',
    irpClientSecret: '',
  });
  const [savingApis, setSavingApis] = useState(false);
  const [testingTarget, setTestingTarget] = useState<string | null>(null);
  const [showSecrets, setShowSecrets] = useState(false);

  // Users & Password Management
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    displayName: '',
    email: '',
    password: '',
    role: 'Accountant' as OrgRole,
  });
  const [resetMember, setResetMember] = useState<OrgMember | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [myPwdForm, setMyPwdForm] = useState({
    currentPassword: '',
    newEmail: userEmail || workspace.organization.email || '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showMyPwd, setShowMyPwd] = useState(false);
  const [savingMyPwd, setSavingMyPwd] = useState(false);

  // Business, Branches, Warehouses
  const [orgForm, setOrgForm] = useState({
    name: workspace.organization.name,
    legalName: workspace.organization.legalName,
    gstin: workspace.organization.gstin,
    address: workspace.organization.address,
    city: workspace.organization.city,
    pincode: workspace.organization.pincode,
    phone: workspace.organization.phone,
    email: workspace.organization.email,
    upiVpa: workspace.organization.upiVpa,
    upiPayeeName: workspace.organization.upiPayeeName,
    brandColor: workspace.organization.brandColor,
    signatureName: workspace.organization.signatureName,
    isComposition: workspace.organization.isComposition,
    eInvoiceEnabled: workspace.organization.eInvoiceEnabled,
    eInvoiceThresholdCr: workspace.organization.eInvoiceThresholdCr,
    bankDetails: workspace.organization.bankDetails ?? {
      bankName: '',
      accountNo: '',
      ifsc: '',
      branch: '',
    },
  });
  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newOrgForm, setNewOrgForm] = useState({ name: '', legalName: '', gstin: '', city: 'Bengaluru', upiVpa: '' });
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [branchForm, setBranchForm] = useState({ name: '', gstin: '', city: '', seriesPrefix: 'BR' });
  const [newWarehouseOpen, setNewWarehouseOpen] = useState(false);
  const [warehouseForm, setWarehouseForm] = useState({ name: '', code: 'WH-02', address: '' });

  // Series & Currencies
  const [seriesDrafts, setSeriesDrafts] = useState<Record<number, { prefix: string; nextNumber: number }>>({});
  const [currencies, setCurrencies] = useState(workspace.organization.currenciesConfig ?? []);
  const [auditFilter, setAuditFilter] = useState('');
  const [payuIpnPanelOpen, setPayuIpnPanelOpen] = useState(false);
  const [loadingPayuEvents, setLoadingPayuEvents] = useState(false);
  const [payuWebhookEvents, setPayuWebhookEvents] = useState<
    Array<{
      id: number;
      eventId: string;
      eventType: string;
      status: string;
      payloadHashPrefix: string;
      createdAt: string;
    }>
  >([]);

  const loadPayuWebhookEvents = async () => {
    setLoadingPayuEvents(true);
    try {
      const resp = await authFetch('/api/admin/integrations/payu/webhooks', {
        orgId: workspace.organization.id,
      });
      if (!resp.ok) {
        throw new Error('Could not load PayU IPN log');
      }
      const data = (await resp.json()) as {
        recentEvents?: Array<{
          id: number;
          eventId: string;
          eventType: string;
          status: string;
          payloadHashPrefix: string;
          createdAt: string;
        }>;
      };
      setPayuWebhookEvents(data.recentEvents ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load PayU IPN deliveries');
    } finally {
      setLoadingPayuEvents(false);
    }
  };

  useEffect(() => {
    const intg = workspace.integrations;
    if (intg) {
      setIntegrations(intg);
      setApiForm((prev) => ({
        ...prev,
        payuEnabled: intg.payuEnabled,
        payuMode: intg.payuMode,
        payuMerchantKey: intg.payuMerchantKey ?? '',
        payuMerchantSalt: '',
        zohoEnabled: intg.zohoEnabled,
        zohoMode: intg.zohoMode,
        zohoAccountId: intg.zohoAccountId ?? '',
        zohoApiKey: '',
        zohoWebhookSecret: '',
        payglocalEnabled: intg.payglocalEnabled ?? true,
        payglocalMode: intg.payglocalMode ?? 'sandbox',
        payglocalMerchantId: intg.payglocalMerchantId ?? '',
        payglocalApiKey: '',
        payglocalWebhookSecret: '',
        emailProvider: intg.emailProvider,
        smtpHost: intg.smtpHost ?? '',
        smtpPort: intg.smtpPort ?? 587,
        smtpUser: intg.smtpUser ?? '',
        smtpPass: '',
        smtpFrom: intg.smtpFrom ?? '',
        resendApiKey: '',
        zohoCpaasRegion: intg.zohoCpaasRegion ?? 'in',
        zohoCpaasApiKey: '',
        zohoCpaasFromEmail: intg.zohoCpaasFromEmail ?? '',
        zohoCpaasFromName: intg.zohoCpaasFromName ?? '',
        irpEnabled: intg.irpEnabled,
        irpMode: intg.irpMode,
        irpClientId: intg.irpClientId ?? '',
        irpClientSecret: '',
      }));
    }
    const nextSeries: Record<number, { prefix: string; nextNumber: number }> = {};
    for (const s of workspace.numberSeries) {
      nextSeries[s.id] = { prefix: s.prefix, nextNumber: s.nextNumber };
    }
    setSeriesDrafts(nextSeries);
    setCurrencies(workspace.organization.currenciesConfig ?? []);
  }, [workspace]);

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingApis(true);
    try {
      const payload: Record<string, unknown> = {
        payuEnabled: apiForm.payuEnabled,
        payuMode: apiForm.payuMode,
        payuMerchantKey: apiForm.payuMerchantKey,
        zohoEnabled: apiForm.zohoEnabled,
        zohoMode: apiForm.zohoMode,
        zohoAccountId: apiForm.zohoAccountId,
        payglocalEnabled: apiForm.payglocalEnabled,
        payglocalMode: apiForm.payglocalMode,
        payglocalMerchantId: apiForm.payglocalMerchantId,
        emailProvider: apiForm.emailProvider,
        smtpHost: apiForm.smtpHost,
        smtpPort: Number(apiForm.smtpPort) || 587,
        smtpUser: apiForm.smtpUser,
        smtpFrom: apiForm.smtpFrom,
        zohoCpaasRegion: apiForm.zohoCpaasRegion,
        zohoCpaasFromEmail: apiForm.zohoCpaasFromEmail,
        zohoCpaasFromName: apiForm.zohoCpaasFromName,
        irpEnabled: apiForm.irpEnabled,
        irpMode: apiForm.irpMode,
        irpClientId: apiForm.irpClientId,
      };
      if (apiForm.payuMerchantSalt.trim()) payload['payuMerchantSalt'] = apiForm.payuMerchantSalt.trim();
      if (apiForm.zohoApiKey.trim()) payload['zohoApiKey'] = apiForm.zohoApiKey.trim();
      if (apiForm.zohoWebhookSecret.trim()) payload['zohoWebhookSecret'] = apiForm.zohoWebhookSecret.trim();
      if (apiForm.payglocalApiKey.trim()) payload['payglocalApiKey'] = apiForm.payglocalApiKey.trim();
      if (apiForm.payglocalWebhookSecret.trim()) payload['payglocalWebhookSecret'] = apiForm.payglocalWebhookSecret.trim();
      if (apiForm.smtpPass.trim()) payload['smtpPass'] = apiForm.smtpPass.trim();
      if (apiForm.resendApiKey.trim()) payload['resendApiKey'] = apiForm.resendApiKey.trim();
      if (apiForm.zohoCpaasApiKey.trim()) payload['zohoCpaasApiKey'] = apiForm.zohoCpaasApiKey.trim();
      if (apiForm.irpClientSecret.trim()) payload['irpClientSecret'] = apiForm.irpClientSecret.trim();

      const resp = await authFetch('/api/admin/integrations', {
        method: 'PUT',
        orgId: workspace.organization.id,
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const d = (await resp.json()) as { error?: string };
        throw new Error(d.error || 'Failed to save API settings');
      }
      const updated = (await resp.json()) as OrgIntegrationsInfo;
      setIntegrations(updated);
      toast.success('All SDK & API keys encrypted and saved');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingApis(false);
    }
  };

  const handleTestSdk = async (target: 'payu' | 'zoho_payments' | 'payglocal' | 'email' | 'irp') => {
    setTestingTarget(target);
    try {
      const resp = await authFetch('/api/admin/integrations/test-sdk', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ target }),
      });
      const d = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
      if (!resp.ok || d.ok === false) {
        throw new Error(d.message || d.error || 'SDK verification failed');
      }
      toast.success(d.message || 'SDK verified successfully');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setTestingTarget(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/admin/users', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(newUserForm),
    });
    if (!resp.ok) {
      const d = (await resp.json()) as { error?: string };
      toast.error(d.error || 'Failed to create user');
      return;
    }
    toast.success(`User ${newUserForm.email} created with Email & Password login`);
    setAddUserOpen(false);
    setNewUserForm({ displayName: '', email: '', password: '', role: 'Accountant' });
    onRefresh();
  };

  const handleUpdateMember = async (
    memberId: number,
    patch: { role?: OrgRole; status?: 'active' | 'disabled'; newPassword?: string },
  ) => {
    const resp = await authFetch(`/api/admin/users/${memberId}`, {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify(patch),
    });
    if (!resp.ok) {
      const d = (await resp.json()) as { error?: string };
      toast.error(d.error || 'Failed to update user');
      return;
    }
    toast.success(
      patch.newPassword
        ? 'User password reset successfully'
        : patch.status
          ? `User ${patch.status === 'active' ? 'activated' : 'disabled'}`
          : 'User role updated',
    );
    setResetMember(null);
    setResetPasswordVal('');
    onRefresh();
  };

  const handleChangeMyCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = myPwdForm.newEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      toast.error('Enter a valid Email ID.');
      return;
    }
    if (myPwdForm.newPassword && myPwdForm.newPassword.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    if (myPwdForm.newPassword !== myPwdForm.confirmPassword) {
      toast.error('New passwords do not match.');
      return;
    }
    setSavingMyPwd(true);
    try {
      const updatedUser = await updateAccountCredentials({
        currentPassword: myPwdForm.currentPassword || undefined,
        newEmail: cleanEmail,
        newPassword: myPwdForm.newPassword || undefined,
      });
      toast.success(`Login credentials updated (${updatedUser.email})`);
      setMyPwdForm({
        currentPassword: '',
        newEmail: updatedUser.email,
        newPassword: '',
        confirmPassword: '',
      });
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Credentials update failed');
    } finally {
      setSavingMyPwd(false);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orgForm.gstin.trim()) {
      const check = validateGSTIN(orgForm.gstin);
      if (!check.valid) {
        toast.error(check.error);
        return;
      }
    }
    const resp = await authFetch('/api/organization', {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify(orgForm),
    });
    if (!resp.ok) {
      toast.error('Failed to save business settings');
      return;
    }
    toast.success('Business profile & banking details updated');
    onRefresh();
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/organizations', {
      method: 'POST',
      body: JSON.stringify(newOrgForm),
    });
    if (!resp.ok) {
      const d = (await resp.json()) as { error?: string };
      toast.error(d.error || 'Failed to add business');
      return;
    }
    toast.success('New business workspace added');
    setNewOrgOpen(false);
    setNewOrgForm({ name: '', legalName: '', gstin: '', city: 'Bengaluru', upiVpa: '' });
    onReloadBootstrap();
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/branches', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(branchForm),
    });
    if (!resp.ok) {
      const d = (await resp.json()) as { error?: string };
      toast.error(d.error || 'Invalid branch GSTIN');
      return;
    }
    toast.success('Branch GSTIN added');
    setNewBranchOpen(false);
    setBranchForm({ name: '', gstin: '', city: '', seriesPrefix: 'BR' });
    onRefresh();
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/warehouses', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(warehouseForm),
    });
    if (!resp.ok) {
      toast.error('Failed to add warehouse');
      return;
    }
    toast.success('Warehouse added');
    setNewWarehouseOpen(false);
    setWarehouseForm({ name: '', code: 'WH-02', address: '' });
    onRefresh();
  };

  const handleSaveSeries = async (id: number) => {
    const draft = seriesDrafts[id];
    if (!draft) return;
    const resp = await authFetch(`/api/admin/number-series/${id}`, {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        prefix: draft.prefix.trim().toUpperCase(),
        nextNumber: Number(draft.nextNumber) || 1,
      }),
    });
    if (!resp.ok) {
      toast.error('Failed to update invoice series');
      return;
    }
    toast.success('Number series updated');
    onRefresh();
  };

  const handleSaveCurrencies = async () => {
    const resp = await authFetch('/api/organization', {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify({ currenciesConfig: currencies }),
    });
    if (!resp.ok) {
      toast.error('Failed to save currency rates');
      return;
    }
    toast.success('Currency exchange rates saved');
    onRefresh();
  };

  const webhookBase = window.location.origin;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Admin Control Center
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Set up and manage PayU, Zoho Payments &amp; PayGlocal SDKs, Email &amp; GST IRP APIs, Email/Password user logins, businesses, branches, series, and audit logs.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-slate-500 dark:text-slate-400">Your Access Role:</span>
          <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            {workspace.role}
          </span>
        </div>
      </Card>

      {isAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            {
              title: 'PayU India Payments',
              ready: integrations.payuMode === 'live' && Boolean(integrations.payuMerchantKey && integrations.hasPayuSalt),
              sub: integrations.payuMode === 'live' ? (integrations.hasPayuSalt ? 'Live Key & Salt Saved' : 'Live Mode — Add Salt') : 'Test Mode Active',
            },
            {
              title: 'Zoho Payments',
              ready: integrations.zohoMode === 'live' && Boolean(integrations.zohoAccountId && integrations.hasZohoApiKey),
              sub: integrations.zohoMode === 'live' ? (integrations.hasZohoApiKey ? 'Live Account Connected' : 'Live Mode — Add API Key') : 'Test Mode Active',
            },
            {
              title: 'PayGlocal',
              ready: integrations.payglocalMode === 'live' && Boolean(integrations.payglocalMerchantId && integrations.hasPayglocalApiKey),
              sub: integrations.payglocalMode === 'live' ? (integrations.hasPayglocalApiKey ? 'Live MID & Key Saved' : 'Live Mode — Add Key') : 'Test Mode Active',
            },
            {
              title: 'Email Delivery',
              ready: integrations.emailProvider !== 'sandbox',
              sub:
                integrations.emailProvider === 'zoho_cpaas'
                  ? 'Zoho CPaaS API Configured'
                  : integrations.emailProvider === 'smtp'
                    ? 'Custom SMTP Configured'
                    : integrations.emailProvider === 'resend'
                      ? 'Resend API Configured'
                      : 'Default Cloud Mailer',
            },
            {
              title: 'NIC IRP E-Invoicing',
              ready: integrations.irpMode === 'live' && Boolean(integrations.irpClientId && integrations.hasIrpClientSecret),
              sub: integrations.irpMode === 'live' ? (integrations.hasIrpClientSecret ? 'Live GSP Connected' : 'Live Mode — Add Secret') : 'IRP Test Mode Active',
            },
          ].map((item) => (
            <Card key={item.title} className="p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{item.title}</span>
                <span className={`text-[11px] font-semibold ${item.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {item.ready ? 'Live Ready' : 'Test Mode'}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{item.sub}</div>
            </Card>
          ))}
        </div>
      )}

      {!isAdmin && (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            You are signed in as <strong>{workspace.role}</strong>. API key configuration, user creation, and organization edits require an <strong>Admin</strong> role, though you can update your own password below.
          </span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { id: 'customers', label: 'SaaS Customers & Mail', icon: Users, adminOnly: true },
            { id: 'apis', label: 'SDKs & API Keys', icon: KeyRound, adminOnly: true },
            { id: 'users', label: 'Users, Login & Roles', icon: Users, adminOnly: false },
            { id: 'business', label: 'Business, Branches & Warehouses', icon: Building2, adminOnly: true },
            { id: 'series', label: 'Number Series & Currencies', icon: FileSpreadsheet, adminOnly: true },
            { id: 'billing', label: 'Plan & Subscription', icon: Sparkles, adminOnly: false },
            { id: 'audit', label: 'Audit Log', icon: ShieldCheck, adminOnly: false },
          ]
            .filter((t) => !t.adminOnly || isAdmin)
            .map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as AdminTab)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    tab === t.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
        </div>

        {isAdmin && (
          <Button size="sm" variant="outline" onClick={() => setNewOrgOpen(true)}>
            <Building2 className="h-3.5 w-3.5" />
            <span>Add New Business</span>
          </Button>
        )}
      </div>

      {/* TAB 0: SAAS CUSTOMERS & RENEWAL INVOICING */}
      {tab === 'customers' && isAdmin && (
        <AdminSaasCustomersPanel onRefresh={onRefresh} />
      )}

      {/* TAB 1: SDKs & API KEYS */}
      {tab === 'apis' && isAdmin && (
        <form onSubmit={handleSaveIntegrations} className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All API secrets are encrypted with AES-256-GCM before storage and masked on reload. Leave a secret blank to keep the existing saved key.
            </p>
            <button
              type="button"
              onClick={() => setShowSecrets((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              {showSecrets ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showSecrets ? 'Hide Secret Inputs' : 'Reveal Secret Inputs'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* PayU India SDK Card */}
            <Card className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display text-base font-semibold">
                    <CreditCard className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>PayU India Payment SDK</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Easy UPI, Cards &amp; NetBanking checkout with encrypted payment verification.
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={apiForm.payuEnabled}
                    onChange={(e) => setApiForm({ ...apiForm, payuEnabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Environment Mode</label>
                  <Select
                    value={apiForm.payuMode}
                    onChange={(e) => setApiForm({ ...apiForm, payuMode: e.target.value as 'sandbox' | 'live' })}
                    className="mt-1"
                  >
                    <option value="sandbox">Test Mode</option>
                    <option value="live">Live Production</option>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Merchant Key</label>
                  <Input
                    value={apiForm.payuMerchantKey}
                    onChange={(e) => setApiForm({ ...apiForm, payuMerchantKey: e.target.value })}
                    placeholder="e.g. gtKFFx"
                    className="mt-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <label>Merchant Salt</label>
                  {integrations.hasPayuSalt && (
                    <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                      Saved: {integrations.payuMerchantSaltMasked}
                    </span>
                  )}
                </div>
                <Input
                  type={showSecrets ? 'text' : 'password'}
                  value={apiForm.payuMerchantSalt}
                  onChange={(e) => setApiForm({ ...apiForm, payuMerchantSalt: e.target.value })}
                  placeholder={integrations.hasPayuSalt ? 'Leave blank to keep existing salt' : 'Enter PayU Merchant Salt'}
                  className="mt-1 font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] dark:bg-slate-800/70">
                  <span className="truncate font-mono text-slate-500 dark:text-slate-400">
                    Webhook / SURL / FURL: {webhookBase}/api/webhooks/payu
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`${webhookBase}/api/webhooks/payu`);
                      toast.success('PayU webhook URL copied');
                    }}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer flex items-center gap-1"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] dark:bg-slate-800/70">
                  <span className="truncate font-mono text-slate-500 dark:text-slate-400">
                    IPN Endpoint: {webhookBase}/api/webhooks/payu/ipn
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`${webhookBase}/api/webhooks/payu/ipn`);
                      toast.success('PayU IPN URL copied');
                    }}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer flex items-center gap-1"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !payuIpnPanelOpen;
                    setPayuIpnPanelOpen(next);
                    if (next) void loadPayuWebhookEvents();
                  }}
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {payuIpnPanelOpen ? 'Hide IPN Deliveries' : 'View Recent IPN Deliveries'}
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingTarget === 'payu'}
                  onClick={() => handleTestSdk('payu')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingTarget === 'payu' ? 'animate-spin' : ''}`} />
                  <span>Test PayU SDK</span>
                </Button>
              </div>

              {payuIpnPanelOpen && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2 text-[11px] dark:border-slate-700 dark:bg-slate-800/50">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Recent PayU IPN / Webhook Events
                    </span>
                    <button
                      type="button"
                      disabled={loadingPayuEvents}
                      onClick={() => void loadPayuWebhookEvents()}
                      className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingPayuEvents ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                  {payuWebhookEvents.length === 0 ? (
                    <div className="text-slate-500 dark:text-slate-400 py-1">
                      {loadingPayuEvents ? 'Loading IPN deliveries...' : 'No PayU webhook/IPN deliveries recorded yet.'}
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-700/70">
                      {payuWebhookEvents.map((ev) => (
                        <div key={ev.id} className="flex items-center justify-between gap-2 py-1.5">
                          <div className="min-w-0">
                            <div className="font-mono text-slate-700 dark:text-slate-200 truncate">
                              {ev.eventId}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {ev.eventType} · {new Date(ev.createdAt).toLocaleString()}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              ev.status === 'processed'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : ev.status === 'failed'
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {ev.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Card>

            {/* Zoho Payments SDK Card */}
            <Card className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display text-base font-semibold">
                    <CreditCard className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Zoho Payments SDK</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Simple 1-click Zoho Payments session &amp; JS checkout widget integration.
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={apiForm.zohoEnabled}
                    onChange={(e) => setApiForm({ ...apiForm, zohoEnabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Environment Mode</label>
                  <Select
                    value={apiForm.zohoMode}
                    onChange={(e) => setApiForm({ ...apiForm, zohoMode: e.target.value as 'sandbox' | 'live' })}
                    className="mt-1"
                  >
                    <option value="sandbox">Test Mode</option>
                    <option value="live">Live Production</option>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Zoho Account ID</label>
                  <Input
                    value={apiForm.zohoAccountId}
                    onChange={(e) => setApiForm({ ...apiForm, zohoAccountId: e.target.value })}
                    placeholder="e.g. 60012345678"
                    className="mt-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <label>API / OAuth Token</label>
                    {integrations.hasZohoApiKey && (
                      <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                        {integrations.zohoApiKeyMasked}
                      </span>
                    )}
                  </div>
                  <Input
                    type={showSecrets ? 'text' : 'password'}
                    value={apiForm.zohoApiKey}
                    onChange={(e) => setApiForm({ ...apiForm, zohoApiKey: e.target.value })}
                    placeholder={integrations.hasZohoApiKey ? 'Keep existing' : 'Enter API Key'}
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <label>Webhook Secret</label>
                    {integrations.hasZohoWebhookSecret && (
                      <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                        {integrations.zohoWebhookSecretMasked}
                      </span>
                    )}
                  </div>
                  <Input
                    type={showSecrets ? 'text' : 'password'}
                    value={apiForm.zohoWebhookSecret}
                    onChange={(e) => setApiForm({ ...apiForm, zohoWebhookSecret: e.target.value })}
                    placeholder={integrations.hasZohoWebhookSecret ? 'Keep existing' : 'Optional Signing Secret'}
                    className="mt-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] dark:bg-slate-800/70">
                <span className="truncate font-mono text-slate-500 dark:text-slate-400">
                  Webhook: {webhookBase}/api/webhooks/zoho-payments
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(`${webhookBase}/api/webhooks/zoho-payments`);
                    toast.success('Zoho Payments webhook URL copied');
                  }}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer flex items-center gap-1"
                >
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </button>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingTarget === 'zoho_payments'}
                  onClick={() => handleTestSdk('zoho_payments')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingTarget === 'zoho_payments' ? 'animate-spin' : ''}`} />
                  <span>Test Zoho Payments SDK</span>
                </Button>
              </div>
            </Card>

            {/* PayGlocal PayCollect Card */}
            <Card className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display text-base font-semibold">
                    <CreditCard className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>PayGlocal Payment Gateway</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    PayCollect hosted checkout with HMAC-SHA256 digest &amp; webhook verification.
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={apiForm.payglocalEnabled}
                    onChange={(e) => setApiForm({ ...apiForm, payglocalEnabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Environment Mode</label>
                  <Select
                    value={apiForm.payglocalMode}
                    onChange={(e) => setApiForm({ ...apiForm, payglocalMode: e.target.value as 'sandbox' | 'live' })}
                    className="mt-1"
                  >
                    <option value="sandbox">Sandbox / UAT</option>
                    <option value="live">Live Production</option>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Merchant ID (MID)</label>
                  <Input
                    value={apiForm.payglocalMerchantId ?? ''}
                    onChange={(e) => setApiForm({ ...apiForm, payglocalMerchantId: e.target.value })}
                    placeholder="e.g. testmerchant"
                    className="mt-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <label>API Key / Auth Secret</label>
                    {integrations.hasPayglocalApiKey && (
                      <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                        {integrations.payglocalApiKeyMasked}
                      </span>
                    )}
                  </div>
                  <Input
                    type={showSecrets ? 'text' : 'password'}
                    value={apiForm.payglocalApiKey ?? ''}
                    onChange={(e) => setApiForm({ ...apiForm, payglocalApiKey: e.target.value })}
                    placeholder={integrations.hasPayglocalApiKey ? 'Keep existing' : 'Enter API Key'}
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <label>Webhook Secret</label>
                    {integrations.hasPayglocalWebhookSecret && (
                      <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                        {integrations.payglocalWebhookSecretMasked}
                      </span>
                    )}
                  </div>
                  <Input
                    type={showSecrets ? 'text' : 'password'}
                    value={apiForm.payglocalWebhookSecret ?? ''}
                    onChange={(e) => setApiForm({ ...apiForm, payglocalWebhookSecret: e.target.value })}
                    placeholder={integrations.hasPayglocalWebhookSecret ? 'Keep existing' : 'Optional Signing Secret'}
                    className="mt-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] dark:bg-slate-800/70">
                <span className="truncate font-mono text-slate-500 dark:text-slate-400">
                  Webhook: {webhookBase}/api/webhooks/payglocal
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(`${webhookBase}/api/webhooks/payglocal`);
                    toast.success('PayGlocal webhook URL copied');
                  }}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer flex items-center gap-1"
                >
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </button>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingTarget === 'payglocal'}
                  onClick={() => handleTestSdk('payglocal')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingTarget === 'payglocal' ? 'animate-spin' : ''}`} />
                  <span>Test PayGlocal SDK</span>
                </Button>
              </div>
            </Card>

            {/* Email API (SMTP / Resend) Card */}
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-display text-base font-semibold">
                  <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Email Notification API</span>
                </div>
                <Select
                  value={apiForm.emailProvider}
                  onChange={(e) =>
                    setApiForm({ ...apiForm, emailProvider: e.target.value as 'sandbox' | 'smtp' | 'resend' | 'zoho_cpaas' })
                  }
                  className="w-52 h-8 text-xs"
                >
                  <option value="sandbox">Server Default Mailer (Zoho CPaaS SMTP)</option>
                  <option value="smtp">Zoho CPaaS / Custom SMTP</option>
                  <option value="zoho_cpaas">Zoho CPaaS (ZeptoMail API)</option>
                  <option value="resend">Resend API</option>
                </Select>
              </div>

              {apiForm.emailProvider === 'zoho_cpaas' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Zoho CPaaS Region</label>
                    <Select
                      value={apiForm.zohoCpaasRegion}
                      onChange={(e) =>
                        setApiForm({
                          ...apiForm,
                          zohoCpaasRegion: e.target.value as 'in' | 'com' | 'zeptomail_com' | 'eu' | 'au' | 'ca' | 'jp',
                        })
                      }
                      className="mt-1 text-xs"
                    >
                      <option value="in">India (api.zeptomail.in)</option>
                      <option value="com">Global CPaaS (cpaas.zoho.com)</option>
                      <option value="zeptomail_com">US ZeptoMail (api.zeptomail.com)</option>
                      <option value="eu">Europe (api.zeptomail.eu)</option>
                      <option value="au">Australia (api.zeptomail.com.au)</option>
                      <option value="ca">Canada (api.zeptomail.ca)</option>
                      <option value="jp">Japan (api.zeptomail.jp)</option>
                    </Select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <label>Send Mail Token</label>
                      {integrations.hasZohoCpaasApiKey && (
                        <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">{integrations.zohoCpaasApiKeyMasked}</span>
                      )}
                    </div>
                    <Input
                      type={showSecrets ? 'text' : 'password'}
                      value={apiForm.zohoCpaasApiKey}
                      onChange={(e) => setApiForm({ ...apiForm, zohoCpaasApiKey: e.target.value })}
                      placeholder={integrations.hasZohoCpaasApiKey ? 'Keep existing token' : 'Zoho-enczapikey ...'}
                      className="mt-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Verified From Email</label>
                    <Input
                      type="email"
                      value={apiForm.zohoCpaasFromEmail}
                      onChange={(e) => setApiForm({ ...apiForm, zohoCpaasFromEmail: e.target.value })}
                      placeholder="no-reply@vyaparflow.allienticlab.in"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Sender Name</label>
                    <Input
                      value={apiForm.zohoCpaasFromName}
                      onChange={(e) => setApiForm({ ...apiForm, zohoCpaasFromName: e.target.value })}
                      placeholder="VyaparFlow GST"
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
              )}

              {apiForm.emailProvider === 'smtp' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">SMTP Host</label>
                    <Input
                      value={apiForm.smtpHost}
                      onChange={(e) => setApiForm({ ...apiForm, smtpHost: e.target.value })}
                      placeholder="smtp.zeptomail.in"
                      className="mt-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">SMTP Port</label>
                    <Input
                      type="number"
                      value={apiForm.smtpPort}
                      onChange={(e) => setApiForm({ ...apiForm, smtpPort: Number(e.target.value) })}
                      className="mt-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">SMTP Username</label>
                    <Input
                      value={apiForm.smtpUser}
                      onChange={(e) => setApiForm({ ...apiForm, smtpUser: e.target.value })}
                      placeholder="emailapikey"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <label>SMTP Password / Token</label>
                      {integrations.hasSmtpPass && (
                        <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">{integrations.smtpPassMasked}</span>
                      )}
                    </div>
                    <Input
                      type={showSecrets ? 'text' : 'password'}
                      value={apiForm.smtpPass}
                      onChange={(e) => setApiForm({ ...apiForm, smtpPass: e.target.value })}
                      placeholder={integrations.hasSmtpPass ? 'Keep existing' : 'Zoho CPaaS SMTP Token'}
                      className="mt-1 font-mono text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-xs text-slate-500 dark:text-slate-400">Verified Sender Address</label>
                    <Input
                      value={apiForm.smtpFrom}
                      onChange={(e) => setApiForm({ ...apiForm, smtpFrom: e.target.value })}
                      placeholder="VyaparFlow GST <no-reply@vyaparflow.allienticlab.in>"
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
              )}

              {apiForm.emailProvider === 'resend' && (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <label>Resend API Key</label>
                      {integrations.hasResendApiKey && (
                        <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">{integrations.resendApiKeyMasked}</span>
                      )}
                    </div>
                    <Input
                      type={showSecrets ? 'text' : 'password'}
                      value={apiForm.resendApiKey}
                      onChange={(e) => setApiForm({ ...apiForm, resendApiKey: e.target.value })}
                      placeholder={integrations.hasResendApiKey ? 'Keep existing key' : 're_...'}
                      className="mt-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">Verified From Email</label>
                    <Input
                      value={apiForm.smtpFrom}
                      onChange={(e) => setApiForm({ ...apiForm, smtpFrom: e.target.value })}
                      placeholder="billing@yourdomain.in"
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
              )}

              {apiForm.emailProvider === 'sandbox' && (
                <p className="text-xs text-slate-500 dark:text-slate-400 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                  Emails are delivered through the default cloud outbox with tracking logs. Switch to Custom SMTP or Resend anytime to send from your own domain.
                </p>
              )}

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingTarget === 'email'}
                  onClick={() => handleTestSdk('email')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingTarget === 'email' ? 'animate-spin' : ''}`} />
                  <span>Send Test Email</span>
                </Button>
              </div>
            </Card>

            {/* NIC IRP E-Invoicing API Card */}
            <Card className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-display text-base font-semibold">
                    <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>NIC GST IRP E-Invoicing API</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure GSP / NIC IRP credentials for IRN &amp; signed QR code generation.
                  </p>
                </div>
                <label className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={apiForm.irpEnabled}
                    onChange={(e) => setApiForm({ ...apiForm, irpEnabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">IRP Mode</label>
                  <Select
                    value={apiForm.irpMode}
                    onChange={(e) => setApiForm({ ...apiForm, irpMode: e.target.value as 'sandbox' | 'live' })}
                    className="mt-1"
                  >
                    <option value="sandbox">IRP Test Mode</option>
                    <option value="live">IRP Production</option>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">IRP Client ID</label>
                  <Input
                    value={apiForm.irpClientId}
                    onChange={(e) => setApiForm({ ...apiForm, irpClientId: e.target.value })}
                    placeholder="Optional GSP Client ID"
                    className="mt-1 font-mono text-xs"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <label>IRP Client Secret</label>
                  {integrations.hasIrpClientSecret && (
                    <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      {integrations.irpClientSecretMasked}
                    </span>
                  )}
                </div>
                <Input
                  type={showSecrets ? 'text' : 'password'}
                  value={apiForm.irpClientSecret}
                  onChange={(e) => setApiForm({ ...apiForm, irpClientSecret: e.target.value })}
                  placeholder={integrations.hasIrpClientSecret ? 'Leave blank to keep existing' : 'Optional GSP Secret'}
                  className="mt-1 font-mono text-xs"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingTarget === 'irp'}
                  onClick={() => handleTestSdk('irp')}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingTarget === 'irp' ? 'animate-spin' : ''}`} />
                  <span>Verify IRP API</span>
                </Button>
              </div>
            </Card>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={savingApis}>
              <CheckCircle2 className="h-4 w-4" />
              <span>{savingApis ? 'Encrypting & Saving...' : 'Save All SDK & API Settings'}</span>
            </Button>
          </div>
        </form>
      )}

      {/* TAB 2: USERS, EMAIL/PASSWORD LOGIN & RBAC */}
      {tab === 'users' && (
        <div className="space-y-6">
          {isAdmin && (
            <>
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Preview Workspace as Role:</span>
                  <Select
                    value={effectiveRole}
                    onChange={(e) => onChangeSimulatedRole(e.target.value as OrgRole)}
                    className="w-36 h-8 text-xs"
                  >
                    {(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer'] as const).map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </Select>
                </div>
                <Button size="sm" onClick={() => setAddUserOpen(true)}>
                  <UserPlus className="h-4 w-4" />
                  <span>Create User (Email &amp; Password)</span>
                </Button>
              </Card>

              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
                  Team Access &amp; Login Credentials
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className={TABLE_HEAD_ROW}>
                        <th className="px-4 py-3 font-medium whitespace-nowrap">User</th>
                        <th className="px-4 py-3 font-medium whitespace-nowrap">Email ID</th>
                        <th className="px-4 py-3 font-medium whitespace-nowrap">Auth Method</th>
                        <th className="px-4 py-3 font-medium whitespace-nowrap">Role</th>
                        <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                        <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className={TABLE_BODY}>
                      {workspace.members.map((m) => (
                        <tr key={m.id} className={TABLE_ROW}>
                          <td className="px-4 py-3 font-medium whitespace-nowrap">{m.displayName}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {m.email}
                          </td>
                          <td className="px-4 py-3 text-xs whitespace-nowrap">
                            {m.hasPassword ? (
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Email &amp; Password
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">Google / Invite</span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <Select
                              value={m.role}
                              onChange={(e) =>
                                handleUpdateMember(m.id, { role: e.target.value as OrgRole })
                              }
                              className="w-32 h-8 text-xs"
                            >
                              {(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer'] as const).map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </Select>
                          </td>
                          <td className="px-4 py-3 text-xs whitespace-nowrap">
                            <span
                              className={
                                m.status === 'active'
                                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                  : 'text-rose-600 dark:text-rose-400 font-semibold'
                              }
                            >
                              {m.status === 'active' ? 'Active' : 'Disabled'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setResetMember(m);
                                  setResetPasswordVal('');
                                }}
                              >
                                <Lock className="h-3.5 w-3.5" />
                                <span>Set Password</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleUpdateMember(m.id, {
                                    status: m.status === 'active' ? 'disabled' : 'active',
                                  })
                                }
                              >
                                {m.status === 'active' ? 'Disable' : 'Activate'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {/* Self-service Change Email & Password */}
          <Card className="p-5 max-w-xl space-y-4">
            <div>
              <div className="flex items-center gap-2 font-display text-sm font-semibold">
                <Lock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Account Login Credentials (Change Email ID &amp; Password)</span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Update your sign-in Email ID, Password, or both. Leave the new password fields blank to keep your existing password.
              </p>
            </div>
            <form onSubmit={handleChangeMyCredentials} className="space-y-3">
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Login Email ID *</label>
                <div className="relative mt-1">
                  <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    type="email"
                    required
                    value={myPwdForm.newEmail}
                    onChange={(e) => setMyPwdForm({ ...myPwdForm, newEmail: e.target.value })}
                    placeholder="you@yourdomain.in"
                    className="pl-9"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">
                  Current Password *
                </label>
                <div className="relative mt-1">
                  <Input
                    type={showMyPwd ? 'text' : 'password'}
                    required
                    value={myPwdForm.currentPassword}
                    onChange={(e) => setMyPwdForm({ ...myPwdForm, currentPassword: e.target.value })}
                    placeholder="Verify current password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMyPwd((v) => !v)}
                    aria-label={showMyPwd ? 'Hide passwords' : 'Show passwords'}
                    className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showMyPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">New Password (optional, min 6 chars)</label>
                  <Input
                    type={showMyPwd ? 'text' : 'password'}
                    minLength={6}
                    value={myPwdForm.newPassword}
                    onChange={(e) => setMyPwdForm({ ...myPwdForm, newPassword: e.target.value })}
                    placeholder="Leave blank to keep current"
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Confirm New Password</label>
                  <Input
                    type={showMyPwd ? 'text' : 'password'}
                    minLength={6}
                    value={myPwdForm.confirmPassword}
                    onChange={(e) => setMyPwdForm({ ...myPwdForm, confirmPassword: e.target.value })}
                    placeholder="Re-enter new password"
                    className="mt-1"
                  />
                </div>
              </div>
              <Button type="submit" size="sm" disabled={savingMyPwd}>
                {savingMyPwd ? 'Saving Credentials...' : 'Save Email & Password'}
              </Button>
            </form>
          </Card>
        </div>
      )}

      {/* TAB 3: BUSINESS PROFILE, BRANCHES & WAREHOUSES */}
      {tab === 'business' && isAdmin && (
        <div className="space-y-6">
          <Card className="p-6">
            <h3 className="font-display text-base font-semibold mb-4">
              Business Profile, GST Compliance &amp; Settlement Bank
            </h3>
            <form onSubmit={handleSaveOrg} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Trade Name</label>
                  <Input value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} className="mt-1" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Legal Entity Name</label>
                  <Input value={orgForm.legalName} onChange={(e) => setOrgForm({ ...orgForm, legalName: e.target.value })} className="mt-1" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Primary GSTIN</label>
                  <Input value={orgForm.gstin} onChange={(e) => setOrgForm({ ...orgForm, gstin: e.target.value.toUpperCase() })} className="mt-1 font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">City</label>
                  <Input value={orgForm.city} onChange={(e) => setOrgForm({ ...orgForm, city: e.target.value })} className="mt-1" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Pincode</label>
                  <Input value={orgForm.pincode} onChange={(e) => setOrgForm({ ...orgForm, pincode: e.target.value })} className="mt-1 font-mono" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Business Phone</label>
                  <Input value={orgForm.phone} onChange={(e) => setOrgForm({ ...orgForm, phone: e.target.value })} className="mt-1 font-mono" />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Registered Address</label>
                <Input value={orgForm.address} onChange={(e) => setOrgForm({ ...orgForm, address: e.target.value })} className="mt-1" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">UPI VPA (for QR Codes)</label>
                  <Input value={orgForm.upiVpa} onChange={(e) => setOrgForm({ ...orgForm, upiVpa: e.target.value })} className="mt-1 font-mono" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Authorised Signatory</label>
                  <Input value={orgForm.signatureName} onChange={(e) => setOrgForm({ ...orgForm, signatureName: e.target.value })} className="mt-1" />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Invoice Brand Color</label>
                  <div className="mt-1 flex items-center gap-2">
                    <input type="color" value={orgForm.brandColor} onChange={(e) => setOrgForm({ ...orgForm, brandColor: e.target.value })} className="h-10 w-12 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900 cursor-pointer" />
                    <Input value={orgForm.brandColor} onChange={(e) => setOrgForm({ ...orgForm, brandColor: e.target.value })} className="font-mono" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Bank Name</label>
                  <Input
                    value={orgForm.bankDetails.bankName}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, bankDetails: { ...orgForm.bankDetails, bankName: e.target.value } })
                    }
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Account No.</label>
                  <Input
                    value={orgForm.bankDetails.accountNo}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, bankDetails: { ...orgForm.bankDetails, accountNo: e.target.value } })
                    }
                    className="mt-1 font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">IFSC Code</label>
                  <Input
                    value={orgForm.bankDetails.ifsc}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, bankDetails: { ...orgForm.bankDetails, ifsc: e.target.value.toUpperCase() } })
                    }
                    className="mt-1 font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Branch Name</label>
                  <Input
                    value={orgForm.bankDetails.branch}
                    onChange={(e) =>
                      setOrgForm({ ...orgForm, bankDetails: { ...orgForm.bankDetails, branch: e.target.value } })
                    }
                    className="mt-1"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-6 pt-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" className={CHECKBOX_CLASS} checked={orgForm.isComposition} onChange={(e) => setOrgForm({ ...orgForm, isComposition: e.target.checked })} />
                  <span>Composition Scheme (Issue Bill of Supply)</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" className={CHECKBOX_CLASS} checked={orgForm.eInvoiceEnabled} onChange={(e) => setOrgForm({ ...orgForm, eInvoiceEnabled: e.target.checked })} />
                  <span>Enable IRP e-Invoicing (&ge; ₹{orgForm.eInvoiceThresholdCr} Cr turnover)</span>
                </label>
              </div>

              <div className="flex justify-end">
                <Button type="submit">Save Business Profile</Button>
              </div>
            </form>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Branches */}
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
                <span className="font-display text-sm font-semibold">Branches &amp; Additional GSTINs</span>
                <Button size="sm" variant="outline" onClick={() => setNewBranchOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Branch</span>
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={TABLE_HEAD_ROW}>
                      <th className="px-4 py-2.5 font-medium whitespace-nowrap">Branch</th>
                      <th className="px-4 py-2.5 font-medium whitespace-nowrap">GSTIN</th>
                      <th className="px-4 py-2.5 font-medium whitespace-nowrap">Prefix</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY}>
                    {workspace.branches.map((b) => (
                      <tr key={b.id} className={TABLE_ROW}>
                        <td className="px-4 py-2.5 font-medium whitespace-nowrap">{b.name}</td>
                        <td className="px-4 py-2.5 font-mono whitespace-nowrap">{b.gstin}</td>
                        <td className="px-4 py-2.5 font-mono whitespace-nowrap">{b.seriesPrefix}</td>
                      </tr>
                    ))}
                    {workspace.branches.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          No additional branches configured.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Warehouses */}
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
                <span className="font-display text-sm font-semibold flex items-center gap-2">
                  <Warehouse className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Warehouses</span>
                </span>
                <Button size="sm" variant="outline" onClick={() => setNewWarehouseOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Warehouse</span>
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={TABLE_HEAD_ROW}>
                      <th className="px-4 py-2.5 font-medium whitespace-nowrap">Code</th>
                      <th className="px-4 py-2.5 font-medium whitespace-nowrap">Name</th>
                      <th className="px-4 py-2.5 font-medium whitespace-nowrap">Address</th>
                    </tr>
                  </thead>
                  <tbody className={TABLE_BODY}>
                    {workspace.warehouses.map((w) => (
                      <tr key={w.id} className={TABLE_ROW}>
                        <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{w.code}</td>
                        <td className="px-4 py-2.5 font-medium whitespace-nowrap">{w.name}</td>
                        <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">{w.address || '—'}</td>
                      </tr>
                    ))}
                    {workspace.warehouses.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          No warehouses added yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 4: NUMBER SERIES & CURRENCIES */}
      {tab === 'series' && isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
              Sequential Document Number Series
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">Type / FY</th>
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">Prefix</th>
                    <th className="px-4 py-2.5 font-medium whitespace-nowrap">Next #</th>
                    <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Save</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY}>
                  {workspace.numberSeries.map((s) => {
                    const draft = seriesDrafts[s.id] ?? { prefix: s.prefix, nextNumber: s.nextNumber };
                    return (
                      <tr key={s.id} className={TABLE_ROW}>
                        <td className="px-4 py-2.5 font-medium uppercase whitespace-nowrap">
                          {s.docType} <span className="font-mono text-slate-500 dark:text-slate-400">({s.financialYear})</span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <Input
                            value={draft.prefix}
                            maxLength={8}
                            onChange={(e) =>
                              setSeriesDrafts({
                                ...seriesDrafts,
                                [s.id]: { ...draft, prefix: e.target.value.toUpperCase() },
                              })
                            }
                            className="h-8 w-24 font-mono text-xs"
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <Input
                            type="number"
                            min={1}
                            value={draft.nextNumber}
                            onChange={(e) =>
                              setSeriesDrafts({
                                ...seriesDrafts,
                                [s.id]: { ...draft, nextNumber: Number(e.target.value) },
                              })
                            }
                            className="h-8 w-24 font-mono text-xs"
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <Button size="sm" variant="outline" onClick={() => handleSaveSeries(s.id)}>
                            Save
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="font-display text-sm font-semibold">Multi-Currency Exchange Rates (to INR)</div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCurrencies([...currencies, { code: 'GBP', symbol: '£', rateToInr: 106 }])}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Currency</span>
              </Button>
            </div>
            <div className="space-y-2">
              {currencies.map((c, idx) => (
                <div key={`${c.code}-${idx}`} className="grid grid-cols-3 gap-2">
                  <Input
                    value={c.code}
                    maxLength={4}
                    onChange={(e) =>
                      setCurrencies(currencies.map((x, i) => (i === idx ? { ...x, code: e.target.value.toUpperCase() } : x)))
                    }
                    className="h-9 font-mono text-xs"
                    placeholder="USD"
                  />
                  <Input
                    value={c.symbol}
                    maxLength={4}
                    onChange={(e) =>
                      setCurrencies(currencies.map((x, i) => (i === idx ? { ...x, symbol: e.target.value } : x)))
                    }
                    className="h-9 font-mono text-xs"
                    placeholder="$"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    value={c.rateToInr}
                    onChange={(e) =>
                      setCurrencies(currencies.map((x, i) => (i === idx ? { ...x, rateToInr: Number(e.target.value) } : x)))
                    }
                    className="h-9 font-mono text-xs"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={handleSaveCurrencies}>Save Currency Rates</Button>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 5: PLAN & COMMERCIAL SUBSCRIPTION */}
      {tab === 'billing' && <SubscriptionBillingView workspace={workspace} onRefresh={onRefresh} />}

      {/* TAB 6: AUDIT LOG */}
      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <span className="font-display text-sm font-semibold">Immutable Security &amp; Billing Audit Trail</span>
            <Input
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter by action or actor email..."
              className="w-full sm:w-64 h-8 text-xs"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Timestamp</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Actor &amp; Role</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Action</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Entity</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Details</th>
                </tr>
              </thead>
              <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                {workspace.auditLogs
                  .filter(
                    (a) =>
                      !auditFilter.trim() ||
                      a.action.toLowerCase().includes(auditFilter.toLowerCase()) ||
                      a.actorEmail.toLowerCase().includes(auditFilter.toLowerCase()),
                  )
                  .map((a) => (
                    <tr key={a.id} className={TABLE_ROW}>
                      <td className="px-4 py-2.5 whitespace-nowrap">{new Date(a.createdAt).toLocaleString()}</td>
                      <td className="px-4 py-2.5 font-sans whitespace-nowrap">{a.actorEmail} ({a.actorRole})</td>
                      <td className="px-4 py-2.5 font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">{a.action}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">{a.entityType} #{a.entityId}</td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-md truncate">{JSON.stringify(a.details)}</td>
                    </tr>
                  ))}
                {workspace.auditLogs.filter(
                  (a) =>
                    !auditFilter.trim() ||
                    a.action.toLowerCase().includes(auditFilter.toLowerCase()) ||
                    a.actorEmail.toLowerCase().includes(auditFilter.toLowerCase()),
                ).length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
                      No audit events match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create User Modal */}
      <Modal open={addUserOpen} onOpenChange={setAddUserOpen} title="Create User with Email & Password">
        <form onSubmit={handleCreateUser} className="space-y-3">
          <Input
            required
            placeholder="Full Name"
            value={newUserForm.displayName}
            onChange={(e) => setNewUserForm({ ...newUserForm, displayName: e.target.value })}
          />
          <Input
            required
            type="email"
            placeholder="Login Email ID"
            value={newUserForm.email}
            onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
          />
          <Input
            required
            type="password"
            minLength={6}
            placeholder="Initial Password (min 6 characters)"
            value={newUserForm.password}
            onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
          />
          <Select
            value={newUserForm.role}
            onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value as OrgRole })}
          >
            {(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer'] as const).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddUserOpen(false)}>Cancel</Button>
            <Button type="submit">Create User Login</Button>
          </div>
        </form>
      </Modal>

      {/* Reset User Password Modal */}
      <Modal
        open={Boolean(resetMember)}
        onOpenChange={(o) => !o && setResetMember(null)}
        title={`Set Password for ${resetMember?.displayName || ''}`}
      >
        {resetMember && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdateMember(resetMember.id, { newPassword: resetPasswordVal });
            }}
            className="space-y-3"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Email ID: <strong className="font-mono text-slate-900 dark:text-white">{resetMember.email}</strong>
            </p>
            <Input
              required
              type="password"
              minLength={6}
              placeholder="New Password (min 6 characters)"
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setResetMember(null)}>Cancel</Button>
              <Button type="submit">Save New Password</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add Business Modal */}
      <Modal open={newOrgOpen} onOpenChange={setNewOrgOpen} title="Add Business Entity">
        <form onSubmit={handleCreateOrg} className="space-y-3">
          <Input required placeholder="Business Trade Name" value={newOrgForm.name} onChange={(e) => setNewOrgForm({ ...newOrgForm, name: e.target.value })} />
          <Input required placeholder="Legal Name" value={newOrgForm.legalName} onChange={(e) => setNewOrgForm({ ...newOrgForm, legalName: e.target.value })} />
          <Input required maxLength={15} placeholder="15-Char GSTIN" value={newOrgForm.gstin} onChange={(e) => setNewOrgForm({ ...newOrgForm, gstin: e.target.value.toUpperCase() })} className="font-mono" />
          <Input placeholder="UPI VPA (e.g. name@okicici)" value={newOrgForm.upiVpa} onChange={(e) => setNewOrgForm({ ...newOrgForm, upiVpa: e.target.value })} className="font-mono" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewOrgOpen(false)}>Cancel</Button>
            <Button type="submit">Create Business</Button>
          </div>
        </form>
      </Modal>

      {/* Add Branch Modal */}
      <Modal open={newBranchOpen} onOpenChange={setNewBranchOpen} title="Add Branch GSTIN">
        <form onSubmit={handleCreateBranch} className="space-y-3">
          <Input required placeholder="Branch Name" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} />
          <Input required maxLength={15} placeholder="Branch 15-Char GSTIN" value={branchForm.gstin} onChange={(e) => setBranchForm({ ...branchForm, gstin: e.target.value.toUpperCase() })} className="font-mono" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input placeholder="City" value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} />
            <Input placeholder="Invoice Prefix" value={branchForm.seriesPrefix} onChange={(e) => setBranchForm({ ...branchForm, seriesPrefix: e.target.value.toUpperCase() })} className="font-mono" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewBranchOpen(false)}>Cancel</Button>
            <Button type="submit">Save Branch</Button>
          </div>
        </form>
      </Modal>

      {/* Add Warehouse Modal */}
      <Modal open={newWarehouseOpen} onOpenChange={setNewWarehouseOpen} title="Add Warehouse">
        <form onSubmit={handleCreateWarehouse} className="space-y-3">
          <Input required placeholder="Warehouse Name" value={warehouseForm.name} onChange={(e) => setWarehouseForm({ ...warehouseForm, name: e.target.value })} />
          <Input required placeholder="Code (e.g. WH-02)" value={warehouseForm.code} onChange={(e) => setWarehouseForm({ ...warehouseForm, code: e.target.value.toUpperCase() })} className="font-mono" />
          <Input placeholder="Address" value={warehouseForm.address} onChange={(e) => setWarehouseForm({ ...warehouseForm, address: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNewWarehouseOpen(false)}>Cancel</Button>
            <Button type="submit">Save Warehouse</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
