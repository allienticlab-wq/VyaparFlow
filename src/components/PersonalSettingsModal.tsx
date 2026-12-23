import { KeyRound, Laptop, Save, Trash2, User } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { Button, Input, Modal, SkeletonRows } from './ui/primitives.tsx';

interface ProfileData {
  id: number;
  name: string;
  email: string;
  avatarUrl: string;
  alertPrefs: {
    billingAlerts?: boolean;
    quotaAlerts?: boolean;
    securityAlerts?: boolean;
    productUpdates?: boolean;
  };
}

interface SessionItem {
  id: number;
  sessionId: string;
  ipAddress: string;
  userAgent: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent?: boolean;
}

export const PersonalSettingsModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProfileSaved?: () => void;
}> = ({ open, onOpenChange, onProfileSaved }) => {
  const [tab, setTab] = useState<'profile' | 'sessions'>('profile');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pResp, sResp] = await Promise.all([
        authFetch('/api/me/profile'),
        authFetch('/api/me/sessions'),
      ]);
      if (pResp.ok) {
        const d = await pResp.json();
        setProfile(d.user ?? d);
      }
      if (sResp.ok) {
        const s = await sResp.json();
        setSessions(s.sessions ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void loadData();
  }, [open, loadData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const resp = await authFetch('/api/me/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name: profile.name,
          avatarUrl: profile.avatarUrl,
          alertPrefs: profile.alertPrefs,
        }),
      });
      if (!resp.ok) throw new Error('Failed to update profile');
      toast.success('Personal settings saved.');
      onProfileSaved?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    const resp = await authFetch(`/api/me/sessions/${sessionId}`, { method: 'DELETE' });
    if (!resp.ok) {
      toast.error('Failed to revoke session');
      return;
    }
    toast.success('Session revoked.');
    void loadData();
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Personal Settings" description="Manage your profile, alert preferences, and active login sessions." maxWidth="max-w-xl">
      <div className="space-y-4">
        <div className="flex border-b border-slate-200 dark:border-slate-800 gap-4">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              tab === 'profile' ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400' : 'border-transparent text-slate-500'
            }`}
          >
            <User className="h-4 w-4" />
            <span>Profile &amp; Alerts</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('sessions')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              tab === 'sessions' ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400' : 'border-transparent text-slate-500'
            }`}
          >
            <KeyRound className="h-4 w-4" />
            <span>Active Sessions ({sessions.length})</span>
          </button>
        </div>

        {loading ? (
          <SkeletonRows rows={4} />
        ) : tab === 'profile' && profile ? (
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Full Name</label>
                <Input required value={profile.name || ''} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Email (Read-only)</label>
                <Input disabled value={profile.email || ''} />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Avatar Image URL (Optional)</label>
              <Input value={profile.avatarUrl || ''} onChange={(e) => setProfile({ ...profile, avatarUrl: e.target.value })} placeholder="https://..." />
            </div>
            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Notification Preferences</div>
              {[
                { key: 'billingAlerts' as const, label: 'Billing receipts & renewal reminders' },
                { key: 'quotaAlerts' as const, label: 'Usage limit warnings (80% / 90% / 100%)' },
                { key: 'securityAlerts' as const, label: 'Security & login alerts' },
                { key: 'productUpdates' as const, label: 'Product updates & announcements' },
              ].map((item) => (
                <label key={item.key} className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={profile.alertPrefs?.[item.key] !== false}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        alertPrefs: { ...(profile.alertPrefs ?? {}), [item.key]: e.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-indigo-600"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
              <Button type="submit" disabled={saving}>
                <Save className="h-4 w-4" />
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-2.5">
            {sessions.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No tracked sessions yet.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.sessionId} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Laptop className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {s.userAgent || 'Web Browser'} {s.isCurrent && <span className="ml-1 font-mono text-[10px] text-emerald-600">CURRENT</span>}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        IP: {s.ipAddress || '—'} · Active {new Date(s.lastSeenAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <Button variant="outline" size="sm" onClick={() => handleRevokeSession(s.sessionId)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Revoke</span>
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
