import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import type { GstnSettingsResponse } from '../shared/gstn-gstr1.ts';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  Input,
  Select,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

interface AuthTestReceipt {
  ok: boolean;
  mode: 'sandbox' | 'live';
  status: string;
  httpStatus: number | null;
  latencyMs: number;
  endpointUsed: string;
  tokenMasked?: string;
  sekMasked?: string;
  tokenExpiresAt?: string | null;
  message: string;
}

const PRESET_ENDPOINTS = [
  { label: 'Select a preset endpoint…', value: '' },
  { label: 'GSTN Dev Sandbox (devapi.gstsystem.co.in)', value: 'https://devapi.gstsystem.co.in' },
  { label: 'NIC GST Sandbox (gsp.adaequare.com)', value: 'https://gsp.adaequare.com/test/enriched' },
  { label: 'ClearTax GSP Sandbox', value: 'https://einvoicing-sandbox.cleartax.in' },
];

export const GstnSandboxSettingsPanel: React.FC<{
  orgId: number;
  orgRole: string;
}> = ({ orgId, orgRole }) => {
  const isAdmin = orgRole === 'Admin';
  const [settings, setSettings] = useState<GstnSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [busyAuth, setBusyAuth] = useState<'otp' | 'token' | 'revoke' | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [lastResult, setLastResult] = useState<AuthTestReceipt | null>(null);

  const [form, setForm] = useState({
    gstnEnabled: true,
    gstnMode: 'sandbox' as 'sandbox' | 'live',
    gstnBaseUrl: '',
    gstnUsername: '',
    gstnClientId: '',
    gstnClientSecret: '',
    gstnAppKey: '',
  });

  const applySettings = useCallback((data: GstnSettingsResponse) => {
    setSettings(data);
    setForm({
      gstnEnabled: data.gstnEnabled,
      gstnMode: data.gstnMode,
      gstnBaseUrl: data.gstnBaseUrl,
      gstnUsername: data.gstnUsername,
      gstnClientId: data.gstnClientId,
      gstnClientSecret: '',
      gstnAppKey: '',
    });
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const resp = await authFetch('/api/settings/gstn', { orgId });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        setLoadError(d.error || (resp.status === 403 ? 'Admin access required to manage GSTN credentials.' : 'Unable to load GSTN settings.'));
        return;
      }
      applySettings((await resp.json()) as GstnSettingsResponse);
    } catch {
      setLoadError('Network error while loading GSTN settings.');
    } finally {
      setLoading(false);
    }
  }, [orgId, applySettings]);

  useEffect(() => {
    setLastResult(null);
    loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        gstnEnabled: form.gstnEnabled,
        gstnMode: form.gstnMode,
        gstnBaseUrl: form.gstnBaseUrl.trim(),
        gstnUsername: form.gstnUsername.trim(),
        gstnClientId: form.gstnClientId.trim(),
      };
      if (form.gstnClientSecret.trim()) payload['gstnClientSecret'] = form.gstnClientSecret.trim();
      if (form.gstnAppKey.trim()) payload['gstnAppKey'] = form.gstnAppKey.trim();

      const resp = await authFetch('/api/settings/gstn', {
        method: 'PUT',
        orgId,
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        toast.error(data.error || 'Failed to save GSTN credentials');
        return;
      }
      applySettings(data as GstnSettingsResponse);
      toast.success('GSTN sandbox credentials saved securely');
    } catch {
      toast.error('Unable to save GSTN credentials');
    } finally {
      setSaving(false);
    }
  };

  const handleClearSecret = async (field: 'clientSecret' | 'appKey') => {
    setSaving(true);
    try {
      const resp = await authFetch('/api/settings/gstn', {
        method: 'PUT',
        orgId,
        body: JSON.stringify(field === 'clientSecret' ? { clearClientSecret: true } : { clearAppKey: true }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        toast.error(data.error || 'Failed to clear secret');
        return;
      }
      applySettings(data as GstnSettingsResponse);
      toast.success(field === 'clientSecret' ? 'Client Secret removed' : 'App Key removed');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestOtp = async () => {
    setBusyAuth('otp');
    try {
      const resp = await authFetch('/api/settings/gstn/request-otp', {
        method: 'POST',
        orgId,
        body: JSON.stringify({
          username: form.gstnUsername.trim() || undefined,
          useLive: form.gstnMode === 'live',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (data.settings) applySettings(data.settings as GstnSettingsResponse);
      setLastResult({
        ok: Boolean(data.ok),
        mode: data.mode === 'live' ? 'live' : 'sandbox',
        status: String(data.status || (resp.ok ? 'pending_otp' : 'failed')),
        httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : null,
        latencyMs: Number(data.latencyMs || 0),
        endpointUsed: String(data.endpointUsed || ''),
        message: String(data.message || data.error || 'OTP request completed'),
      });
      if (resp.ok) {
        toast.success(data.mode === 'live' ? 'Live OTP requested from GSTN endpoint' : 'Sandbox OTP step ready — enter any 6 digits');
      } else {
        toast.error(data.message || data.error || 'OTP request failed');
      }
    } catch {
      toast.error('Unable to send OTP request');
    } finally {
      setBusyAuth(null);
    }
  };

  const handleAuthTokenTest = async () => {
    setBusyAuth('token');
    try {
      const resp = await authFetch('/api/settings/gstn/auth-token', {
        method: 'POST',
        orgId,
        body: JSON.stringify({
          username: form.gstnUsername.trim() || undefined,
          otp: otpInput.trim() || undefined,
          useLive: form.gstnMode === 'live',
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (data.settings) applySettings(data.settings as GstnSettingsResponse);
      setLastResult({
        ok: Boolean(data.ok),
        mode: data.mode === 'live' ? 'live' : 'sandbox',
        status: String(data.status || (resp.ok ? 'ok' : 'failed')),
        httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : null,
        latencyMs: Number(data.latencyMs || 0),
        endpointUsed: String(data.endpointUsed || ''),
        tokenMasked: String(data.tokenMasked || ''),
        sekMasked: String(data.sekMasked || ''),
        tokenExpiresAt: data.tokenExpiresAt || null,
        message: String(data.message || data.error || 'Token authentication check finished'),
      });
      if (resp.ok) {
        toast.success(data.mode === 'live' ? 'Live GSTN auth token issued' : 'Sandbox auth token verified & cached');
        setOtpInput('');
      } else {
        toast.error(data.message || data.error || 'Token authentication failed');
      }
    } catch {
      toast.error('Unable to complete token authentication');
    } finally {
      setBusyAuth(null);
    }
  };

  const handleRevokeToken = async () => {
    setBusyAuth('revoke');
    try {
      const resp = await authFetch('/api/settings/gstn/auth-token', {
        method: 'DELETE',
        orgId,
      });
      if (resp.ok) {
        applySettings((await resp.json()) as GstnSettingsResponse);
        setLastResult(null);
        toast.success('Stored GSTN auth token revoked');
      } else {
        toast.error('Failed to revoke token');
      }
    } finally {
      setBusyAuth(null);
    }
  };

  if (loading) {
    return (
      <Card className="p-8 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading GSTN API configuration…</span>
      </Card>
    );
  }

  if (loadError) {
    return (
      <Card className="p-6 flex items-start gap-3 text-sm text-amber-800 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900">
        <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
        <div>
          <p className="font-medium">{loadError}</p>
          {!isAdmin && (
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Switch to an Admin account to view or update GSTN sandbox API credentials.
            </p>
          )}
        </div>
      </Card>
    );
  }

  if (!settings) return null;

  const expiresLabel = settings.gstnTokenExpiresAt
    ? new Date(settings.gstnTokenExpiresAt).toLocaleString()
    : null;

  const statusTone =
    settings.gstnTokenActive
      ? 'text-emerald-700 dark:text-emerald-400'
      : settings.gstnLastAuthStatus === 'failed'
        ? 'text-rose-700 dark:text-rose-400'
        : 'text-slate-600 dark:text-slate-300';

  return (
    <div className="space-y-5">
      {/* Status Overview Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Filing Environment</div>
          <div className="mt-1 flex items-center gap-2 font-display text-sm font-semibold">
            <ShieldCheck className={`h-4 w-4 ${settings.gstnMode === 'live' ? 'text-indigo-600 dark:text-indigo-400' : 'text-amber-600 dark:text-amber-400'}`} />
            <span>{settings.gstnMode === 'live' ? 'Direct GSP / GSTN Endpoint' : 'GSTN Sandbox Simulator'}</span>
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {settings.gstnBaseUrl || 'Built-in Taxpayer API v1.1 Simulator'}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Credential Vault</div>
          <div className="mt-1 flex items-center gap-2 font-display text-sm font-semibold">
            <Lock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>
              {settings.gstnClientId && settings.hasGstnClientSecret ? 'AES-256 Encrypted' : 'Optional (Simulator Ready)'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            GSTIN: <span className="font-mono">{settings.orgGstin || '—'}</span> · State <span className="font-mono">{settings.orgStateCode}</span>
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Filing Auth Token</div>
          <div className={`mt-1 flex items-center gap-2 font-display text-sm font-semibold ${statusTone}`}>
            {settings.gstnTokenActive ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            <span>
              {settings.gstnTokenActive
                ? `Active (${settings.gstnAuthTokenMasked})`
                : settings.gstnLastAuthStatus === 'failed'
                  ? 'Last Check Failed'
                  : 'Not Authenticated'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {settings.gstnTokenActive && expiresLabel
              ? `Valid until ${expiresLabel}`
              : settings.gstnLastAuthMessage || 'Run a token check below to verify auth.'}
          </div>
        </Card>
      </div>

      {/* Credentials Form */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 font-display text-base font-semibold">
              <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Direct GSTN Sandbox &amp; GSP Credentials</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Secrets are encrypted on the server before storage and never returned to the browser. Used for direct GSTR-1 return filing sync.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowSecrets((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              {showSecrets ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showSecrets ? 'Hide inputs' : 'Show inputs'}</span>
            </button>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                className={CHECKBOX_CLASS}
                checked={form.gstnEnabled}
                onChange={(e) => setForm({ ...form, gstnEnabled: e.target.checked })}
              />
              <span>Enabled</span>
            </label>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Connection Mode</label>
              <Select
                value={form.gstnMode}
                onChange={(e) => setForm({ ...form, gstnMode: e.target.value as 'sandbox' | 'live' })}
                className="mt-1"
              >
                <option value="sandbox">Built-in Sandbox Simulator</option>
                <option value="live">Direct GSP / GSTN Endpoint (HTTPS)</option>
              </Select>
            </div>

            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">GSTN API Username</label>
              <Input
                value={form.gstnUsername}
                onChange={(e) => setForm({ ...form, gstnUsername: e.target.value })}
                placeholder="e.g. taxpayer_api_user"
                className="mt-1 font-mono text-xs"
              />
            </div>

            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Preset Sandbox Host</label>
              <Select
                value=""
                onChange={(e) => {
                  if (e.target.value) setForm({ ...form, gstnBaseUrl: e.target.value, gstnMode: 'live' });
                }}
                className="mt-1"
              >
                {PRESET_ENDPOINTS.map((p) => (
                  <option key={p.label} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                GSTN / GSP Base URL (HTTPS only)
              </label>
              <Input
                value={form.gstnBaseUrl}
                onChange={(e) => setForm({ ...form, gstnBaseUrl: e.target.value })}
                placeholder="https://devapi.gstsystem.co.in"
                className="mt-1 font-mono text-xs"
              />
            </div>

            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                Client ID {settings.usingEnvFallback && !settings.gstnClientId ? '(env/IRP fallback)' : ''}
              </label>
              <Input
                value={form.gstnClientId}
                onChange={(e) => setForm({ ...form, gstnClientId: e.target.value })}
                placeholder="GSP Client ID"
                className="mt-1 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <label>Client Secret</label>
                {settings.hasGstnClientSecret && (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      {settings.gstnClientSecretMasked}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleClearSecret('clientSecret')}
                      className="text-[10px] text-rose-600 hover:underline dark:text-rose-400 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
              <Input
                type={showSecrets ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.gstnClientSecret}
                onChange={(e) => setForm({ ...form, gstnClientSecret: e.target.value })}
                placeholder={settings.hasGstnClientSecret ? 'Leave blank to keep stored secret' : 'Enter GSP Client Secret'}
                className="mt-1 font-mono text-xs"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <label>GSTN App Key (Optional)</label>
                {settings.hasGstnAppKey && (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      {settings.gstnAppKeyMasked}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleClearSecret('appKey')}
                      className="text-[10px] text-rose-600 hover:underline dark:text-rose-400 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
              <Input
                type={showSecrets ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.gstnAppKey}
                onChange={(e) => setForm({ ...form, gstnAppKey: e.target.value })}
                placeholder={settings.hasGstnAppKey ? 'Leave blank to keep stored key' : 'Base64 AES App Key for encrypted handshake'}
                className="mt-1 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {settings.usingEnvFallback
                ? 'Fallback active: unfilled fields inherit IRP or server environment variables.'
                : 'Tip: Save changes before testing live endpoint authentication below.'}
            </span>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save GSTN Credentials</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Live Token Authentication Tester */}
      <Card className="p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 font-display text-base font-semibold">
              <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Return Filing Token Authentication Test</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Test the GSTN Taxpayer API <span className="font-mono">OTPREQUEST</span> &rarr; <span className="font-mono">AUTHTOKEN</span> handshake. Active tokens are encrypted and automatically attached during GSTR-1 filing sync.
            </p>
          </div>
          {settings.hasGstnAuthToken && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAuth === 'revoke'}
              onClick={handleRevokeToken}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Revoke Token</span>
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-3 items-end">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">
              6-Digit GSTN OTP {form.gstnMode === 'sandbox' ? '(optional in simulator mode)' : '(from registered mobile/email)'}
            </label>
            <Input
              value={otpInput}
              maxLength={6}
              inputMode="numeric"
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={form.gstnMode === 'sandbox' ? 'e.g. 575757' : 'Enter 6-digit OTP'}
              className="mt-1 font-mono tracking-widest text-sm"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={busyAuth !== null}
            onClick={handleRequestOtp}
          >
            {busyAuth === 'otp' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span>Request OTP</span>
          </Button>

          <Button
            type="button"
            disabled={busyAuth !== null}
            onClick={handleAuthTokenTest}
          >
            {busyAuth === 'token' ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            <span>Test Token Auth</span>
          </Button>
        </div>

        {lastResult && (
          <div
            className={`rounded-lg border p-4 text-xs space-y-2 ${
              lastResult.ok
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-200'
                : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/30 dark:text-rose-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {lastResult.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                <span>{lastResult.message}</span>
              </div>
              <span className="font-mono text-[11px] opacity-80">
                {lastResult.mode.toUpperCase()}
                {lastResult.httpStatus ? ` · HTTP ${lastResult.httpStatus}` : ''}
                {` · ${lastResult.latencyMs}ms`}
              </span>
            </div>
            {(lastResult.tokenMasked || lastResult.sekMasked || lastResult.endpointUsed) && (
              <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] opacity-90">
                {lastResult.endpointUsed && <span>HOST: {lastResult.endpointUsed}</span>}
                {lastResult.tokenMasked && <span>TOKEN: {lastResult.tokenMasked}</span>}
                {lastResult.sekMasked && <span>SEK: {lastResult.sekMasked}</span>}
                {lastResult.tokenExpiresAt && (
                  <span>EXPIRES: {new Date(lastResult.tokenExpiresAt).toLocaleString()}</span>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Authentication History */}
      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="font-display text-sm font-semibold">Authentication &amp; Credential Log</span>
          <Button type="button" size="sm" variant="ghost" onClick={loadSettings}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Timestamp</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Event</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Mode</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Status</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Latency</th>
                <th className="px-4 py-2.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className={`${TABLE_BODY} tabular-nums`}>
              {settings.authHistory.map((h) => (
                <tr key={h.id} className={TABLE_ROW}>
                  <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                    {new Date(h.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-medium whitespace-nowrap">{h.action}</td>
                  <td className="px-4 py-2.5 font-mono uppercase whitespace-nowrap">{h.mode}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span
                      className={`font-medium ${
                        h.status === 'ok' || h.status === 'simulated'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : h.status === 'failed'
                            ? 'text-rose-600 dark:text-rose-400'
                            : h.status === 'pending_otp'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {h.status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                    {h.latencyMs > 0 ? `${h.latencyMs}ms` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 max-w-md truncate">
                    {h.message}
                    {h.tokenMasked ? ` (${h.tokenMasked})` : ''}
                  </td>
                </tr>
              ))}
              {settings.authHistory.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    No GSTN credential updates or token authentication checks recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
