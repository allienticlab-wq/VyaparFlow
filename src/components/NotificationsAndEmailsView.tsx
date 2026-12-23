import { Bell, Mail, Play, Send, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { DEFAULT_REMINDER_CONFIG, formatOffsetLabel } from '../shared/scheduler-utils.ts';
import type { WorkspaceData } from '../types/app.ts';
import { ReminderSchedulePanel } from './ReminderSchedulePanel.tsx';
import { Button, Card, Input, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW, Textarea } from './ui/primitives.tsx';

export const NotificationsAndEmailsView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const [tab, setTab] = useState<'schedules' | 'queue' | 'logs' | 'templates' | 'alerts'>('schedules');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [tplForm, setTplForm] = useState({ subject: '', bodyHtml: '', senderName: '', replyTo: '', cc: '', bcc: '' });
  const [cancellingJobId, setCancellingJobId] = useState<number | null>(null);

  const invoiceMap = useMemo(
    () => new Map(workspace.invoices.map((i) => [i.id, i])),
    [workspace.invoices],
  );
  const partyMap = useMemo(
    () => new Map(workspace.parties.map((p) => [p.id, p])),
    [workspace.parties],
  );
  const reminderCfg = workspace.organization.reminderConfig ?? DEFAULT_REMINDER_CONFIG;

  const simulateWebhook = async (logId: number, event: 'delivered' | 'opened' | 'bounced') => {
    const resp = await authFetch('/api/webhooks/email-events', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ logId, event }),
    });
    if (!resp.ok) {
      toast.error('Could not update delivery event');
      return;
    }
    toast.success(`Email event "${event}" recorded`);
    onRefresh();
  };

  const processQueueNow = async () => {
    const resp = await authFetch('/api/scheduler/run', {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    const d = await resp.json();
    toast.success(`Scheduler cycle: ${d.processed} sent, ${d.deferred} deferred (quiet hours), ${d.failed} failed`);
    onRefresh();
  };

  const sendDailyDigest = async () => {
    const resp = await authFetch('/api/email/daily-summary', {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Failed to dispatch summary');
      return;
    }
    toast.success('Daily owner summary email dispatched');
    onRefresh();
  };

  const saveTemplate = async (id: number) => {
    const resp = await authFetch(`/api/email-templates/${id}`, {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify(tplForm),
    });
    if (!resp.ok) {
      toast.error('Failed to update template');
      return;
    }
    toast.success('Email template saved');
    setEditingId(null);
    onRefresh();
  };

  const cancelJob = async (jobId: number) => {
    setCancellingJobId(jobId);
    try {
      const resp = await authFetch(`/api/reminders/jobs/${jobId}/cancel`, {
        method: 'POST',
        orgId: workspace.organization.id,
      });
      if (!resp.ok) throw new Error('Could not cancel reminder');
      toast.success('Pending reminder cancelled');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setCancellingJobId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { id: 'schedules', label: 'Schedules & Rules' },
            { id: 'queue', label: `Queue (${workspace.emailJobs.filter((j) => j.status === 'pending').length})` },
            { id: 'logs', label: 'Email Logs' },
            { id: 'templates', label: 'Templates' },
            { id: 'alerts', label: 'Alerts' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={sendDailyDigest}>
            <Send className="h-3.5 w-3.5" />
            <span>Send Daily Summary</span>
          </Button>
          <Button size="sm" onClick={processQueueNow}>
            <Play className="h-3.5 w-3.5" />
            <span>Run Scheduler Now</span>
          </Button>
        </div>
      </div>

      {tab === 'schedules' && (
        <ReminderSchedulePanel workspace={workspace} onRefresh={onRefresh} />
      )}

      {tab === 'logs' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Recipient</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Subject &amp; Event</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Opens / Clicks</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Delivery Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.emailLogs.map((l) => (
                  <tr key={l.id} className={TABLE_ROW}>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">{l.recipientEmail}</td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">{l.subject}</div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{l.templateEvent} · {l.provider}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap"><StatusLabel status={l.status} /></td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">{l.openCount} / {l.clickCount}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => simulateWebhook(l.id, 'delivered')}>Delivered</Button>
                        <Button size="sm" variant="ghost" onClick={() => simulateWebhook(l.id, 'opened')}>Opened</Button>
                        <Button size="sm" variant="ghost" onClick={() => simulateWebhook(l.id, 'bounced')}>Bounced</Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {workspace.emailLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No email delivery logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'queue' && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>
              {reminderCfg.enabled ? 'Active' : 'Paused'} schedule:{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">
                {reminderCfg.offsets.length > 0
                  ? reminderCfg.offsets.map((o) => (o > 0 ? `+${o}d` : `${o}d`)).join(', ')
                  : 'none'}
              </strong>{' '}
              · Quiet hours {String(reminderCfg.quietHoursStart).padStart(2, '0')}:00–
              {String(reminderCfg.quietHoursEnd).padStart(2, '0')}:00 IST.
            </span>
            <button
              type="button"
              onClick={() => setTab('schedules')}
              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
            >
              Edit Schedule
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Invoice &amp; Customer</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Rule / Offset</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Scheduled For</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Attempts</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className={`${TABLE_BODY} text-xs`}>
                {workspace.emailJobs.map((j) => {
                  const inv = j.invoiceId ? invoiceMap.get(j.invoiceId) : undefined;
                  const party = inv ? partyMap.get(inv.partyId) : undefined;
                  return (
                    <tr key={j.id} className={TABLE_ROW}>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {inv?.invoiceNumber || (j.invoiceId ? `Invoice #${j.invoiceId}` : j.jobType)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {party?.companyName || party?.name || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono">{j.offsetDays > 0 ? `+${j.offsetDays}d` : `${j.offsetDays}d`}</span>
                        <span className="text-slate-400"> · {formatOffsetLabel(j.offsetDays)}</span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                        {new Date(j.scheduledFor).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap"><StatusLabel status={j.status} /></td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{j.attempts}/3</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {j.status === 'pending' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={cancellingJobId === j.id}
                            onClick={() => void cancelJob(j.id)}
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Cancel</span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {workspace.emailJobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No scheduled payment reminders in queue. Use Schedules &amp; Rules to sync open invoices.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workspace.emailTemplates.map((t) => (
            <Card key={t.id} className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 font-display text-sm font-semibold">
                    <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>{t.name}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">Event: {t.eventKey}</div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingId(t.id);
                    setTplForm({
                      subject: t.subject,
                      bodyHtml: t.bodyHtml,
                      senderName: t.senderName,
                      replyTo: t.replyTo,
                      cc: t.cc,
                      bcc: t.bcc,
                    });
                  }}
                >
                  Edit
                </Button>
              </div>
              {editingId === t.id ? (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Input value={tplForm.subject} onChange={(e) => setTplForm({ ...tplForm, subject: e.target.value })} placeholder="Subject" className="h-8 text-xs" />
                  <Textarea value={tplForm.bodyHtml} onChange={(e) => setTplForm({ ...tplForm, bodyHtml: e.target.value })} className="text-xs" />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>Cancel</Button>
                    <Button size="sm" onClick={() => saveTemplate(t.id)}>Save</Button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <div className="font-medium">Subject: {t.subject}</div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Variables: {'{{customer}} {{invoice_no}} {{amount}} {{due_date}} {{pay_link}} {{business_name}}'}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {tab === 'alerts' && (
        <Card className="divide-y divide-slate-100 dark:divide-slate-800">
          {workspace.notifications.map((n) => (
            <div key={n.id} className="flex items-start gap-3 px-5 py-3.5">
              <Bell className="h-4 w-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">{n.title}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{n.message}</div>
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                {new Date(n.createdAt).toLocaleDateString()}
              </div>
            </div>
          ))}
          {workspace.notifications.length === 0 && (
            <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No notifications or system alerts yet.
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
