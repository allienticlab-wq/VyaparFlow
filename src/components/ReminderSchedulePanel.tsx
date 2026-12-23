import { Bell, CalendarClock, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import {
  buildUpcomingReminderForecast,
  DEFAULT_REMINDER_CONFIG,
  formatOffsetLabel,
  normalizeReminderOffsets,
  REMINDER_SCHEDULE_PRESETS,
  type ReminderRuleConfig,
} from '../shared/scheduler-utils.ts';
import type { WorkspaceData } from '../types/app.ts';
import {
  Button,
  Card,
  Input,
  Select,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

function formatHourIst(hour: number): string {
  const h = ((Math.round(hour) % 24) + 24) % 24;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:00 ${period}`;
}

export const ReminderSchedulePanel: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const orgCfg = workspace.organization.reminderConfig;
  const [config, setConfig] = useState<ReminderRuleConfig>(() => ({
    enabled: orgCfg?.enabled ?? DEFAULT_REMINDER_CONFIG.enabled,
    offsets: normalizeReminderOffsets(orgCfg?.offsets ?? DEFAULT_REMINDER_CONFIG.offsets),
    quietHoursStart: orgCfg?.quietHoursStart ?? DEFAULT_REMINDER_CONFIG.quietHoursStart,
    quietHoursEnd: orgCfg?.quietHoursEnd ?? DEFAULT_REMINDER_CONFIG.quietHoursEnd,
    maxPerMinute: orgCfg?.maxPerMinute ?? DEFAULT_REMINDER_CONFIG.maxPerMinute,
    sendHourIst: typeof orgCfg?.sendHourIst === 'number' ? orgCfg.sendHourIst : 9,
    stopOnPayment: orgCfg?.stopOnPayment ?? true,
  }));

  const [newDirection, setNewDirection] = useState<'before' | 'on' | 'after'>('after');
  const [newDays, setNewDays] = useState('5');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const next = workspace.organization.reminderConfig;
    if (!next) return;
    setConfig({
      enabled: next.enabled,
      offsets: normalizeReminderOffsets(next.offsets),
      quietHoursStart: next.quietHoursStart,
      quietHoursEnd: next.quietHoursEnd,
      maxPerMinute: next.maxPerMinute,
      sendHourIst: typeof next.sendHourIst === 'number' ? next.sendHourIst : 9,
      stopOnPayment: next.stopOnPayment ?? true,
    });
  }, [workspace.organization.id, workspace.organization.reminderConfig]);

  const addOffset = () => {
    let val = 0;
    if (newDirection === 'before') {
      const n = Math.trunc(Number(newDays));
      if (!Number.isFinite(n) || n < 1 || n > 30) {
        toast.error('Enter 1 to 30 days before the due date.');
        return;
      }
      val = -n;
    } else if (newDirection === 'after') {
      const n = Math.trunc(Number(newDays));
      if (!Number.isFinite(n) || n < 1 || n > 180) {
        toast.error('Enter 1 to 180 days after the due date.');
        return;
      }
      val = n;
    }
    if (config.offsets.includes(val)) {
      toast.error(`Rule "${formatOffsetLabel(val)}" is already in your schedule.`);
      return;
    }
    if (config.offsets.length >= 12) {
      toast.error('You can configure up to 12 reminder rules per schedule.');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      offsets: normalizeReminderOffsets([...prev.offsets, val]),
    }));
  };

  const removeOffset = (offset: number) => {
    setConfig((prev) => ({
      ...prev,
      offsets: prev.offsets.filter((o) => o !== offset),
    }));
  };

  const saveSchedule = async (resyncAfter: boolean) => {
    if (resyncAfter) {
      setSyncing(true);
    } else {
      setSaving(true);
    }
    try {
      const payload: ReminderRuleConfig = {
        ...config,
        offsets: normalizeReminderOffsets(config.offsets),
        sendHourIst: Math.max(0, Math.min(23, Math.round(config.sendHourIst ?? 9))),
        stopOnPayment: Boolean(config.stopOnPayment ?? true),
      };
      const resp = await authFetch('/api/organization', {
        method: 'PUT',
        orgId: workspace.organization.id,
        body: JSON.stringify({ reminderConfig: payload }),
      });
      const body = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(body.error || 'Failed to save reminder schedule');

      if (resyncAfter) {
        const syncResp = await authFetch('/api/reminders/resync', {
          method: 'POST',
          orgId: workspace.organization.id,
        });
        const syncData = (await syncResp.json()) as {
          error?: string;
          syncedInvoices?: number;
          scheduledJobs?: number;
          cancelledJobs?: number;
        };
        if (!syncResp.ok) throw new Error(syncData.error || 'Schedule saved, but queue sync failed');
        toast.success(
          `Schedule synced: ${syncData.scheduledJobs ?? 0} reminders queued across ${syncData.syncedInvoices ?? 0} invoice(s).`,
        );
      } else {
        toast.success('Automated reminder schedule saved.');
      }
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save schedule');
    } finally {
      setSaving(false);
      setSyncing(false);
    }
  };

  const forecast = useMemo(
    () =>
      buildUpcomingReminderForecast({
        invoices: workspace.invoices,
        parties: workspace.parties,
        config,
        limit: 20,
      }),
    [workspace.invoices, workspace.parties, config],
  );

  const optedInCustomers = useMemo(
    () => workspace.parties.filter((p) => p.remindersEnabled && p.kind !== 'vendor').length,
    [workspace.parties],
  );

  const hourOptions = Array.from({ length: 24 }, (_, h) => h);

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-5">
        {/* Header & Master Toggle */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-display text-base font-semibold text-slate-900 dark:text-white">
              <CalendarClock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Automated Due-Date Reminder Schedule</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Trigger polite email reminders automatically relative to each invoice due date. Active for{' '}
              <strong className="font-mono text-slate-700 dark:text-slate-200">{optedInCustomers}</strong> opted-in customer(s).
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 accent-indigo-600 cursor-pointer"
            />
            <span>{config.enabled ? 'Automation Enabled' : 'Automation Paused'}</span>
          </label>
        </div>

        {/* Presets */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Quick Cadence Presets</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {REMINDER_SCHEDULE_PRESETS.map((preset) => {
              const isMatch =
                preset.offsets.length === config.offsets.length &&
                preset.offsets.every((v, idx) => v === config.offsets[idx]);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, offsets: [...preset.offsets] }))}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    isMatch
                      ? 'border-indigo-600 bg-indigo-50/60 dark:border-indigo-500 dark:bg-indigo-950/30'
                      : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {preset.name}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {preset.offsets.length} rules
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {preset.description}
                  </div>
                  <div className="mt-1.5 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                    {preset.offsets.map((o) => (o > 0 ? `+${o}d` : `${o}d`)).join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Visual Offset Rules Editor */}
        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Active Due-Date Rules ({config.offsets.length}/12)
            </div>
            <div className="text-[11px] text-slate-400">
              Negative = before due · 0 = due date · Positive = overdue
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {config.offsets.length === 0 ? (
              <p className="text-xs text-slate-500">No rules added yet. Add a rule or choose a preset above.</p>
            ) : (
              config.offsets.map((offset) => (
                <span
                  key={offset}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    offset < 0
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300'
                      : offset === 0
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  <span className="font-mono">{offset > 0 ? `+${offset}d` : `${offset}d`}</span>
                  <span className="opacity-80">· {formatOffsetLabel(offset)}</span>
                  <button
                    type="button"
                    onClick={() => removeOffset(offset)}
                    className="ml-0.5 rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                    aria-label={`Remove ${formatOffsetLabel(offset)} rule`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Select
              value={newDirection}
              onChange={(e) => setNewDirection(e.target.value as 'before' | 'on' | 'after')}
              className="h-8 w-44 text-xs"
              aria-label="Reminder timing"
            >
              <option value="before">Days before due</option>
              <option value="on">On due date (0d)</option>
              <option value="after">Days overdue</option>
            </Select>
            {newDirection !== 'on' && (
              <Input
                type="number"
                min={1}
                max={newDirection === 'before' ? 30 : 180}
                value={newDays}
                onChange={(e) => setNewDays(e.target.value)}
                className="h-8 w-24 text-xs font-mono"
                aria-label="Days offset"
              />
            )}
            <Button size="sm" variant="outline" onClick={addOffset}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Rule</span>
            </Button>
          </div>
        </div>

        {/* Delivery Timing & Quiet Hours */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Preferred Send Time (IST)
            </label>
            <Select
              value={String(config.sendHourIst ?? 9)}
              onChange={(e) => setConfig((prev) => ({ ...prev, sendHourIst: Number(e.target.value) }))}
              className="mt-1 h-8 text-xs"
            >
              {hourOptions.map((h) => (
                <option key={h} value={String(h)}>{formatHourIst(h)}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Quiet Hours Start (IST)
            </label>
            <Select
              value={String(config.quietHoursStart)}
              onChange={(e) => setConfig((prev) => ({ ...prev, quietHoursStart: Number(e.target.value) }))}
              className="mt-1 h-8 text-xs"
            >
              {hourOptions.map((h) => (
                <option key={h} value={String(h)}>{formatHourIst(h)}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Quiet Hours End (IST)
            </label>
            <Select
              value={String(config.quietHoursEnd)}
              onChange={(e) => setConfig((prev) => ({ ...prev, quietHoursEnd: Number(e.target.value) }))}
              className="mt-1 h-8 text-xs"
            >
              {hourOptions.map((h) => (
                <option key={h} value={String(h)}>{formatHourIst(h)}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Max Emails / Minute
            </label>
            <Input
              type="number"
              min={1}
              max={200}
              value={String(config.maxPerMinute)}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  maxPerMinute: Math.max(1, Math.min(200, Math.trunc(Number(e.target.value) || 20))),
                }))
              }
              className="mt-1 h-8 text-xs font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.stopOnPayment ?? true)}
              onChange={(e) => setConfig((prev) => ({ ...prev, stopOnPayment: e.target.checked }))}
              className="h-3.5 w-3.5 accent-indigo-600 cursor-pointer"
            />
            <span>Automatically cancel pending reminders once an invoice is marked paid</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={saving || syncing}
              onClick={() => void saveSchedule(false)}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving...' : 'Save Rules'}</span>
            </Button>
            <Button
              size="sm"
              disabled={saving || syncing}
              onClick={() => void saveSchedule(true)}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Save & Sync Open Invoices'}</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Live Upcoming Reminder Forecast */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Upcoming Reminder Forecast
            </h3>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Live preview based on unpaid customer due dates &amp; rules above
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Trigger Date</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Rule</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Invoice #</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Customer</th>
                <th className="px-4 py-2.5 font-medium whitespace-nowrap">Due Date</th>
                <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Balance Due</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {forecast.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    {config.enabled
                      ? 'No upcoming reminders forecasted for open invoices.'
                      : 'Enable automated reminders above to forecast upcoming due-date sends.'}
                  </td>
                </tr>
              ) : (
                forecast.map((item) => (
                  <tr key={item.key} className={TABLE_ROW}>
                    <td className="px-4 py-2.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {item.triggerDate}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          item.offsetDays < 0
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : item.offsetDays === 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {item.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono whitespace-nowrap">{item.invoiceNumber}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{item.customerName}</div>
                      <div className="text-[11px] text-slate-400">{item.customerEmail || 'No email on file'}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {item.dueDate}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {formatINR(item.balanceDue, item.currency)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
