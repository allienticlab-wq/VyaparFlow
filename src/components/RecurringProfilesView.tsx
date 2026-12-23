import {
  AlertCircle,
  CalendarClock,
  Mail,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR, GST_SLABS } from '../shared/gst.ts';
import {
  DEFAULT_SUBJECT_TEMPLATE,
  estimateMonthlyEquivalent,
  estimateRecurringProfileTotal,
  formatDispatchModeLabel,
  formatFrequencyLabel,
  isValidEmailList,
  parseRecurringTemplatePayload,
  previewUpcomingRunDates,
  RECURRING_FREQUENCIES,
  type RecurringDispatchMode,
  type RecurringFrequency,
  type RecurringRuleLineItem,
} from '../shared/recurring.ts';
import type { WorkspaceData } from '../types/app.ts';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  EmptyState,
  Input,
  Modal,
  Select,
  StatusLabel,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
  Textarea,
} from './ui/primitives.tsx';

type FilterTab = 'all' | 'active' | 'due' | 'paused';

interface EditableRecurringLine {
  _key: string;
  itemId: number | null;
  name: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountValue: number;
  gstRate: number;
}

let recurringLineSeq = 0;
function nextRecurringLineKey(): string {
  recurringLineSeq += 1;
  return `rec-line-${recurringLineSeq}`;
}

const SUBJECT_TOKENS = [
  '{{invoiceNumber}}',
  '{{businessName}}',
  '{{customerName}}',
  '{{amount}}',
  '{{dueDate}}',
];

const PAYMENT_TERM_PRESETS = [
  { label: 'Due on receipt', days: 0 },
  { label: 'Net 7', days: 7 },
  { label: 'Net 15', days: 15 },
  { label: 'Net 30', days: 30 },
  { label: 'Net 45', days: 45 },
];

export const RecurringView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const customers = workspace.parties.filter((p) => p.kind !== 'vendor');
  const today = new Date().toISOString().slice(0, 10);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [processingDue, setProcessingDue] = useState(false);
  const [runningRuleId, setRunningRuleId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const buildDefaultLine = (): EditableRecurringLine => {
    const firstItem = workspace.items[0];
    return {
      _key: nextRecurringLineKey(),
      itemId: firstItem?.id ?? null,
      name: firstItem?.name ?? 'Monthly Retainer Fee',
      hsnSac: firstItem?.hsnSac ?? '998314',
      quantity: 1,
      unit: firstItem?.unit ?? 'NOS',
      unitPrice: firstItem?.salePrice ?? 15000,
      discountValue: 0,
      gstRate: firstItem?.gstRate ?? 18,
    };
  };

  const [form, setForm] = useState({
    profileName: 'Monthly Retainer Billing',
    partyId: customers[0]?.id ?? 0,
    frequency: 'monthly' as RecurringFrequency,
    intervalCount: 1,
    nextRunDate: today,
    endDate: '',
    maxRuns: '',
    dispatchMode: 'finalize_and_email' as RecurringDispatchMode,
    paymentTermsDays: 15,
    autoScheduleReminders: true,
    ccEmails: '',
    bccEmails: '',
    subjectTemplate: DEFAULT_SUBJECT_TEMPLATE,
    seriesPrefix: 'VF',
    currency: 'INR',
    pricingMode: 'exclusive' as 'exclusive' | 'inclusive',
    notes: '',
    terms: '',
  });
  const [lines, setLines] = useState<EditableRecurringLine[]>(() => [buildDefaultLine()]);

  const enrichedRules = useMemo(() => {
    return workspace.recurringRules.map((r) => {
      const parsed = parseRecurringTemplatePayload(r);
      const party = workspace.parties.find((p) => p.id === r.partyId);
      const totals = estimateRecurringProfileTotal(parsed.items, parsed.dispatch.pricingMode);
      const isDue = r.status === 'active' && Boolean(r.nextRunDate) && r.nextRunDate <= today;
      const monthlyEq =
        r.status === 'active'
          ? estimateMonthlyEquivalent(totals.grandTotal, parsed.schedule.frequency, parsed.schedule.intervalCount)
          : 0;
      const needsEmail =
        parsed.dispatch.mode === 'finalize_and_email' && !String(party?.email || '').trim();
      return {
        raw: r,
        parsed,
        party,
        totals,
        isDue,
        monthlyEq,
        needsEmail,
      };
    });
  }, [workspace.recurringRules, workspace.parties, today]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let dueCount = 0;
    let pausedCount = 0;
    let monthlyRunRate = 0;
    for (const row of enrichedRules) {
      if (row.raw.status === 'active') {
        activeCount += 1;
        monthlyRunRate += row.monthlyEq;
        if (row.isDue) dueCount += 1;
      } else {
        pausedCount += 1;
      }
    }
    return { activeCount, dueCount, pausedCount, monthlyRunRate };
  }, [enrichedRules]);

  const visibleRules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRules.filter((row) => {
      if (filterTab === 'active' && row.raw.status !== 'active') return false;
      if (filterTab === 'paused' && row.raw.status !== 'paused') return false;
      if (filterTab === 'due' && !row.isDue) return false;
      if (!q) return true;
      const customerLabel = `${row.party?.companyName || ''} ${row.party?.name || ''}`.toLowerCase();
      return (
        row.raw.profileName.toLowerCase().includes(q) ||
        customerLabel.includes(q) ||
        (row.parsed.meta.lastRunInvoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedRules, filterTab, searchQuery]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm({
      profileName: '',
      partyId: customers[0]?.id ?? 0,
      frequency: 'monthly',
      intervalCount: 1,
      nextRunDate: today,
      endDate: '',
      maxRuns: '',
      dispatchMode: 'finalize_and_email',
      paymentTermsDays: customers[0]?.paymentTermsDays ?? 15,
      autoScheduleReminders: true,
      ccEmails: '',
      bccEmails: '',
      subjectTemplate: DEFAULT_SUBJECT_TEMPLATE,
      seriesPrefix: 'VF',
      currency: 'INR',
      pricingMode: 'exclusive',
      notes: '',
      terms: '',
    });
    setLines([buildDefaultLine()]);
    setModalOpen(true);
  };

  const openEditModal = (row: (typeof enrichedRules)[number]) => {
    setEditingId(row.raw.id);
    setForm({
      profileName: row.raw.profileName,
      partyId: row.raw.partyId,
      frequency: row.parsed.schedule.frequency,
      intervalCount: row.parsed.schedule.intervalCount,
      nextRunDate: row.raw.nextRunDate || today,
      endDate: row.parsed.schedule.endDate ?? '',
      maxRuns: row.parsed.schedule.maxRuns ? String(row.parsed.schedule.maxRuns) : '',
      dispatchMode: row.parsed.dispatch.mode,
      paymentTermsDays: row.parsed.dispatch.paymentTermsDays,
      autoScheduleReminders: row.parsed.dispatch.autoScheduleReminders,
      ccEmails: row.parsed.dispatch.ccEmails,
      bccEmails: row.parsed.dispatch.bccEmails,
      subjectTemplate: row.parsed.dispatch.subjectTemplate || DEFAULT_SUBJECT_TEMPLATE,
      seriesPrefix: row.parsed.dispatch.seriesPrefix || 'VF',
      currency: row.parsed.dispatch.currency || 'INR',
      pricingMode: row.parsed.dispatch.pricingMode,
      notes: row.parsed.dispatch.notes,
      terms: row.parsed.dispatch.terms,
    });
    setLines(
      row.parsed.items.length > 0
        ? row.parsed.items.map((it) => ({
            _key: nextRecurringLineKey(),
            itemId: it.itemId ?? null,
            name: it.name,
            hsnSac: it.hsnSac || '9983',
            quantity: Number(it.quantity) || 1,
            unit: it.unit || 'NOS',
            unitPrice: Number(it.unitPrice) || 0,
            discountValue: Number(it.discountValue ?? it.discountPct ?? 0) || 0,
            gstRate: Number(it.gstRate) || 0,
          }))
        : [buildDefaultLine()],
    );
    setModalOpen(true);
  };

  const updateLine = (key: string, patch: Partial<Omit<EditableRecurringLine, '_key'>>) => {
    setLines((prev) => prev.map((l) => (l._key === key ? { ...l, ...patch } : l)));
  };

  const handleCatalogSelect = (key: string, itemId: number) => {
    if (!itemId) {
      updateLine(key, { itemId: null });
      return;
    }
    const found = workspace.items.find((i) => i.id === itemId);
    if (!found) return;
    updateLine(key, {
      itemId: found.id,
      name: found.name,
      hsnSac: found.hsnSac || '9983',
      unit: found.unit || 'NOS',
      unitPrice: found.salePrice ?? 0,
      gstRate: found.gstRate ?? 18,
    });
  };

  const formTotals = useMemo(() => {
    const items: RecurringRuleLineItem[] = lines.map((l) => ({
      itemId: l.itemId,
      name: l.name || 'Item',
      hsnSac: l.hsnSac || '9983',
      quantity: Number(l.quantity) || 1,
      unit: l.unit || 'NOS',
      unitPrice: Number(l.unitPrice) || 0,
      discountType: 'percent',
      discountValue: Number(l.discountValue) || 0,
      gstRate: Number(l.gstRate) || 0,
    }));
    return estimateRecurringProfileTotal(items, form.pricingMode);
  }, [lines, form.pricingMode]);

  const previewDates = useMemo(() => {
    const maxRunsNum = form.maxRuns.trim() ? Number(form.maxRuns) : null;
    return previewUpcomingRunDates(
      form.nextRunDate,
      form.frequency,
      form.intervalCount,
      form.endDate.trim() || null,
      maxRunsNum && Number.isInteger(maxRunsNum) && maxRunsNum > 0 ? maxRunsNum : null,
      0,
      3,
    );
  }, [form.nextRunDate, form.frequency, form.intervalCount, form.endDate, form.maxRuns]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.profileName.trim()) {
      toast.error('Enter a profile name');
      return;
    }
    if (!form.partyId) {
      toast.error('Select a customer');
      return;
    }
    if (lines.length === 0 || lines.some((l) => !l.name.trim())) {
      toast.error('Enter a name for every line item');
      return;
    }
    if (!isValidEmailList(form.ccEmails) || !isValidEmailList(form.bccEmails)) {
      toast.error('Please enter valid comma-separated CC/BCC email addresses');
      return;
    }
    if (form.endDate && form.endDate < form.nextRunDate) {
      toast.error('End date must be on or after the next run date');
      return;
    }

    const maxRunsNum = form.maxRuns.trim() ? Math.floor(Number(form.maxRuns)) : null;
    const payload = {
      partyId: form.partyId,
      profileName: form.profileName.trim(),
      frequency: form.frequency,
      intervalCount: Math.max(1, Math.min(365, Math.floor(Number(form.intervalCount) || 1))),
      nextRunDate: form.nextRunDate,
      endDate: form.endDate.trim() || null,
      maxRuns: maxRunsNum && maxRunsNum > 0 ? maxRunsNum : null,
      dispatchMode: form.dispatchMode,
      paymentTermsDays: Math.max(0, Math.min(180, Math.round(Number(form.paymentTermsDays) || 0))),
      autoScheduleReminders: form.autoScheduleReminders,
      ccEmails: form.ccEmails.trim(),
      bccEmails: form.bccEmails.trim(),
      subjectTemplate: form.subjectTemplate.trim() || DEFAULT_SUBJECT_TEMPLATE,
      seriesPrefix: form.seriesPrefix.trim().toUpperCase() || 'VF',
      currency: form.currency,
      pricingMode: form.pricingMode,
      notes: form.notes,
      terms: form.terms,
      items: lines.map((l) => ({
        itemId: l.itemId,
        name: l.name.trim(),
        hsnSac: l.hsnSac.trim() || '9983',
        quantity: Math.max(0.01, Number(l.quantity) || 1),
        unit: l.unit.trim() || 'NOS',
        unitPrice: Math.max(0, Number(l.unitPrice) || 0),
        discountType: 'percent' as const,
        discountValue: Math.max(0, Number(l.discountValue) || 0),
        gstRate: Number(l.gstRate) || 0,
      })),
    };

    setSaving(true);
    try {
      const url = editingId ? `/api/recurring/${editingId}` : '/api/recurring';
      const method = editingId ? 'PUT' : 'POST';
      const resp = await authFetch(url, {
        method,
        orgId: workspace.organization.id,
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || 'Could not save recurring profile');
      }
      toast.success(editingId ? 'Recurring profile updated' : 'Recurring invoice profile created');
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (id: number) => {
    const resp = await authFetch(`/api/recurring/${id}/toggle`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Could not update schedule status');
      return;
    }
    toast.success('Schedule updated');
    onRefresh();
  };

  const runNow = async (id: number) => {
    setRunningRuleId(id);
    try {
      const resp = await authFetch(`/api/recurring/${id}/run-now`, {
        method: 'POST',
        orgId: workspace.organization.id,
      });
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || 'Failed to generate invoice');
      }
      const inv = (await resp.json()) as {
        invoiceNumber: string;
        _meta?: { emailDispatched?: boolean; remindersScheduled?: number; nextStatus?: string };
      };
      const parts = [`Generated ${inv.invoiceNumber}`];
      if (inv._meta?.emailDispatched) parts.push('emailed customer');
      if (inv._meta?.remindersScheduled) parts.push(`${inv._meta.remindersScheduled} reminder(s) queued`);
      if (inv._meta?.nextStatus === 'paused') parts.push('schedule completed');
      toast.success(parts.join(' · '));
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setRunningRuleId(null);
    }
  };

  const handleProcessDue = async () => {
    setProcessingDue(true);
    try {
      const resp = await authFetch('/api/recurring/process-due', {
        method: 'POST',
        orgId: workspace.organization.id,
      });
      if (!resp.ok) throw new Error('Could not process due schedules');
      const out = (await resp.json()) as { checked: number; generated: number; paused: number; failed: number };
      if (out.generated === 0 && out.paused === 0 && out.failed === 0) {
        toast.info('No recurring profiles are due right now');
      } else {
        toast.success(
          `Processed ${out.checked} due profile(s): ${out.generated} generated${out.paused ? `, ${out.paused} completed` : ''}${out.failed ? `, ${out.failed} failed` : ''}`,
        );
      }
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sweep failed');
    } finally {
      setProcessingDue(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const resp = await authFetch(`/api/recurring/${deleteTarget.id}`, {
        method: 'DELETE',
        orgId: workspace.organization.id,
      });
      if (!resp.ok) throw new Error('Could not delete profile');
      toast.success(`Deleted "${deleteTarget.name}"`);
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  const selectedCustomer = customers.find((c) => c.id === form.partyId);

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Automate retainer and subscription billing with custom frequencies, stop limits, and auto-dispatch rules.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={processingDue || stats.dueCount === 0}
            onClick={() => void handleProcessDue()}
          >
            <CalendarClock className={`h-4 w-4 ${processingDue ? 'animate-spin' : ''}`} />
            <span>{processingDue ? 'Processing...' : `Run Due (${stats.dueCount})`}</span>
          </Button>
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            <span>New Recurring Profile</span>
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Profiles</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.activeCount}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Due Now</div>
          <div
            className={`mt-1 font-display text-2xl font-bold tabular-nums ${
              stats.dueCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {stats.dueCount}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Paused / Completed</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {stats.pausedCount}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Est. Monthly Run-Rate</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
            {formatINR(stats.monthlyRunRate)}
          </div>
        </Card>
      </div>

      {/* Filter & Search bar */}
      {workspace.recurringRules.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            {(
              [
                { id: 'all', label: `All (${enrichedRules.length})` },
                { id: 'active', label: `Active (${stats.activeCount})` },
                { id: 'due', label: `Due (${stats.dueCount})` },
                { id: 'paused', label: `Paused (${stats.pausedCount})` },
              ] as Array<{ id: FilterTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  filterTab === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search profile or customer..."
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
      )}

      {/* Table or Empty state */}
      {workspace.recurringRules.length === 0 ? (
        <EmptyState
          title="No recurring billing profiles yet"
          description="Set up daily, weekly, bi-weekly, monthly, quarterly, yearly, or custom-interval profiles with automated issue, email, and reminder rules."
          actionLabel="New Recurring Profile"
          onAction={openCreateModal}
        />
      ) : visibleRules.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No recurring profiles match your current filter.
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium">Profile</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Schedule</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Dispatch Rule</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Est. Total</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Next Run</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {visibleRules.map((row) => {
                  const { raw: r, parsed, party, totals, isDue, needsEmail } = row;
                  const runsLabel = parsed.schedule.maxRuns
                    ? `${parsed.schedule.runCount}/${parsed.schedule.maxRuns} runs`
                    : `${parsed.schedule.runCount} run${parsed.schedule.runCount === 1 ? '' : 's'}`;
                  const completedText =
                    parsed.meta.completedReason === 'max_runs'
                      ? 'Max runs reached'
                      : parsed.meta.completedReason === 'end_date'
                        ? 'Ended'
                        : '';
                  return (
                    <tr key={r.id} className={TABLE_ROW}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {r.profileName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {parsed.items.length} item{parsed.items.length === 1 ? '' : 's'} · {runsLabel}
                          {parsed.meta.lastRunInvoiceNumber ? ` · Last: ${parsed.meta.lastRunInvoiceNumber}` : ''}
                        </div>
                        {parsed.meta.lastRunStatus === 'failed' && parsed.meta.lastRunError && (
                          <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
                            <AlertCircle className="h-3 w-3 shrink-0" />
                            <span className="truncate max-w-[220px]">{parsed.meta.lastRunError}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-700 dark:text-slate-200">
                          {party?.companyName || party?.name || '—'}
                        </div>
                        {needsEmail && (
                          <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
                            <Mail className="h-3 w-3" />
                            <span>No customer email on file</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div className="font-medium">
                          {formatFrequencyLabel(parsed.schedule.frequency, parsed.schedule.intervalCount)}
                        </div>
                        {parsed.schedule.endDate && (
                          <div className="text-[10px] text-slate-400">Ends {parsed.schedule.endDate}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div className="font-medium">{formatDispatchModeLabel(parsed.dispatch.mode)}</div>
                        <div className="text-[10px] text-slate-400">
                          Net {parsed.dispatch.paymentTermsDays}d · {parsed.dispatch.seriesPrefix}
                          {parsed.dispatch.mode !== 'draft_only' && parsed.dispatch.autoScheduleReminders
                            ? ' · Reminders'
                            : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                        {formatINR(totals.grandTotal, parsed.dispatch.currency)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-xs whitespace-nowrap">
                        <span
                          className={
                            isDue
                              ? 'font-semibold text-amber-600 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }
                        >
                          {r.nextRunDate}
                        </span>
                        {isDue && (
                          <div className="text-[10px] font-sans font-medium text-amber-600 dark:text-amber-400">
                            Due now
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusLabel status={completedText ? 'completed' : r.status} />
                        {completedText && (
                          <div className="mt-0.5 text-[10px] text-slate-400">{completedText}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 cursor-pointer dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
                            title="Edit profile"
                            aria-label="Edit profile"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <Button size="sm" variant="outline" onClick={() => void toggleRule(r.id)}>
                            {r.status === 'active' ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            <span>{r.status === 'active' ? 'Pause' : 'Resume'}</span>
                          </Button>
                          <Button
                            size="sm"
                            disabled={runningRuleId === r.id}
                            onClick={() => void runNow(r.id)}
                          >
                            <Zap className="h-3.5 w-3.5" />
                            <span>{runningRuleId === r.id ? 'Running...' : 'Run Now'}</span>
                          </Button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ id: r.id, name: r.profileName })}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer dark:hover:bg-red-950/40"
                            title="Delete profile"
                            aria-label="Delete profile"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create / Edit Profile Modal */}
      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editingId ? 'Edit Recurring Invoice Profile' : 'New Recurring Invoice Profile'}
        description="Configure the schedule frequency, line items, and automated dispatch behavior."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
          {/* Section 1: Basics */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              1. Profile Basics
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Profile Name *
                </label>
                <Input
                  required
                  value={form.profileName}
                  onChange={(e) => setForm({ ...form, profileName: e.target.value })}
                  placeholder="e.g. Monthly SaaS Retainer"
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Customer *
                </label>
                <Select
                  value={form.partyId}
                  onChange={(e) => setForm({ ...form, partyId: Number(e.target.value) })}
                  className="mt-1"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName || c.name}
                    </option>
                  ))}
                </Select>
                {form.dispatchMode === 'finalize_and_email' && selectedCustomer && !selectedCustomer.email && (
                  <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                    This customer has no email saved. Invoices will still be issued, but auto-email will be skipped.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Frequency Schedule */}
          <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              2. Frequency Schedule
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Frequency
                </label>
                <Select
                  value={form.frequency}
                  onChange={(e) =>
                    setForm({ ...form, frequency: e.target.value as RecurringFrequency })
                  }
                  className="mt-1"
                >
                  {RECURRING_FREQUENCIES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {form.frequency === 'custom' ? 'Repeat Every (Days)' : 'Repeat Every (Cycles)'}
                </label>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={form.intervalCount}
                  onChange={(e) =>
                    setForm({ ...form, intervalCount: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="mt-1 font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Next Run Date *
                </label>
                <Input
                  type="date"
                  required
                  value={form.nextRunDate}
                  onChange={(e) => setForm({ ...form, nextRunDate: e.target.value })}
                  className="mt-1"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  End Date (Optional)
                </label>
                <Input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Stop After Max Invoices (Optional)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={form.maxRuns}
                  onChange={(e) => setForm({ ...form, maxRuns: e.target.value })}
                  placeholder="Unlimited"
                  className="mt-1 font-mono"
                />
              </div>
            </div>
            {previewDates.length > 0 && (
              <div className="rounded-lg bg-indigo-50/70 px-3 py-2 text-xs text-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-200 flex flex-wrap items-center gap-x-2 gap-y-1">
                <Repeat className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold">
                  {formatFrequencyLabel(form.frequency, form.intervalCount)}
                </span>
                <span className="text-indigo-600/80 dark:text-indigo-300/80">
                  · Next {previewDates.length} run{previewDates.length === 1 ? '' : 's'}:{' '}
                  <span className="font-mono">{previewDates.join('  →  ')}</span>
                </span>
              </div>
            )}
          </div>

          {/* Section 3: Line Items */}
          <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                3. Invoice Line Items
              </h3>
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    pricingMode: form.pricingMode === 'exclusive' ? 'inclusive' : 'exclusive',
                  })
                }
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
              >
                Prices {form.pricingMode === 'exclusive' ? 'exclude' : 'include'} GST
              </button>
            </div>

            <div className="space-y-2.5">
              {lines.map((line) => (
                <div
                  key={line._key}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2 dark:border-slate-700 dark:bg-slate-900/50"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5">
                      <Input
                        placeholder="Item or service description"
                        value={line.name}
                        onChange={(e) => updateLine(line._key, { name: e.target.value })}
                        className="h-8 bg-white text-xs dark:bg-slate-950"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <Select
                        value={line.itemId ?? 0}
                        onChange={(e) => handleCatalogSelect(line._key, Number(e.target.value))}
                        className="h-8 bg-white text-xs dark:bg-slate-950"
                      >
                        <option value={0}>Custom / Pick from catalog...</option>
                        {workspace.items.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} ({formatINR(it.salePrice, form.currency)})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-2 flex justify-end">
                      <button
                        type="button"
                        disabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((l) => l._key !== line._key))}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 cursor-pointer dark:hover:bg-red-950/40"
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div>
                      <label className="text-[10px] text-slate-500">HSN / SAC</label>
                      <Input
                        value={line.hsnSac}
                        onChange={(e) => updateLine(line._key, { hsnSac: e.target.value })}
                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Qty</label>
                      <Input
                        type="number"
                        min={0.01}
                        step="any"
                        value={line.quantity}
                        onChange={(e) => updateLine(line._key, { quantity: Number(e.target.value) })}
                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Rate ({form.currency})</label>
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={line.unitPrice}
                        onChange={(e) => updateLine(line._key, { unitPrice: Number(e.target.value) })}
                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Disc (%)</label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={line.discountValue}
                        onChange={(e) =>
                          updateLine(line._key, { discountValue: Number(e.target.value) })
                        }
                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">GST</label>
                      <Select
                        value={line.gstRate}
                        onChange={(e) => updateLine(line._key, { gstRate: Number(e.target.value) })}
                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                      >
                        {GST_SLABS.map((s) => (
                          <option key={s} value={s}>
                            {s}%
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setLines((prev) => [...prev, buildDefaultLine()])}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Line Item</span>
              </Button>
              <div className="text-right text-xs">
                <span className="text-slate-500 dark:text-slate-400">
                  Taxable {formatINR(formTotals.taxableSubtotal, form.currency)} + GST{' '}
                  {formatINR(formTotals.totalTax, form.currency)} ={' '}
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                  {formatINR(formTotals.grandTotal, form.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* Section 4: Auto-Dispatch Rules */}
          <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              4. Auto-Dispatch Rules
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'draft_only',
                    title: 'Save Draft Only',
                    desc: 'Review manually before issuing',
                  },
                  {
                    id: 'finalize_only',
                    title: 'Issue Only',
                    desc: 'Finalize invoice, no auto-email',
                  },
                  {
                    id: 'finalize_and_email',
                    title: 'Issue & Email',
                    desc: 'Finalize and email customer automatically',
                  },
                ] as Array<{ id: RecurringDispatchMode; title: string; desc: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setForm({ ...form, dispatchMode: opt.id })}
                  className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    form.dispatchMode === opt.id
                      ? 'border-indigo-600 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/30'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    {opt.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Payment Terms (Days)
                  </label>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={180}
                  value={form.paymentTermsDays}
                  onChange={(e) =>
                    setForm({ ...form, paymentTermsDays: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="mt-1 font-mono"
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  {PAYMENT_TERM_PRESETS.map((p) => (
                    <button
                      key={p.days}
                      type="button"
                      onClick={() => setForm({ ...form, paymentTermsDays: p.days })}
                      className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-indigo-100 hover:text-indigo-700 cursor-pointer dark:bg-slate-800 dark:text-slate-300"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Invoice Series Prefix
                </label>
                <Input
                  maxLength={10}
                  value={form.seriesPrefix}
                  onChange={(e) =>
                    setForm({ ...form, seriesPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })
                  }
                  placeholder="VF"
                  className="mt-1 font-mono uppercase"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Currency
                </label>
                <Select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="mt-1"
                >
                  {(workspace.organization.currenciesConfig ?? [{ code: 'INR', symbol: '₹', rateToInr: 1 }]).map(
                    (c) => (
                      <option key={c.code} value={c.code}>
                        {c.code}
                      </option>
                    ),
                  )}
                </Select>
              </div>
            </div>

            {form.dispatchMode !== 'draft_only' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={form.autoScheduleReminders}
                  onChange={(e) => setForm({ ...form, autoScheduleReminders: e.target.checked })}
                />
                <span>Automatically schedule due-date payment reminders for each generated invoice</span>
              </label>
            )}

            {form.dispatchMode === 'finalize_and_email' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3 dark:border-slate-700 dark:bg-slate-900/40">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Email Subject Template
                  </label>
                  <Input
                    value={form.subjectTemplate}
                    onChange={(e) => setForm({ ...form, subjectTemplate: e.target.value })}
                    className="mt-1 text-xs"
                  />
                  <div className="mt-1 flex flex-wrap gap-1">
                    {SUBJECT_TOKENS.map((tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            subjectTemplate: `${form.subjectTemplate.trim()} ${tok}`.trim(),
                          })
                        }
                        className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:border-indigo-400 hover:text-indigo-700 cursor-pointer dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300"
                      >
                        {tok}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      CC Emails (comma-separated)
                    </label>
                    <Input
                      value={form.ccEmails}
                      onChange={(e) => setForm({ ...form, ccEmails: e.target.value })}
                      placeholder="accounts@client.com"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      BCC Emails (comma-separated)
                    </label>
                    <Input
                      value={form.bccEmails}
                      onChange={(e) => setForm({ ...form, bccEmails: e.target.value })}
                      placeholder="billing@yourcompany.com"
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Invoice Notes (Optional)
                </label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Auto-filled on every generated invoice"
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Terms &amp; Conditions (Optional)
                </label>
                <Textarea
                  value={form.terms}
                  onChange={(e) => setForm({ ...form, terms: e.target.value })}
                  placeholder="Leave blank to use workspace default terms"
                  className="mt-1 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Profile'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Recurring Profile?"
        description="Already-generated invoices will remain intact. Future scheduled runs will stop."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Are you sure you want to remove <strong>{deleteTarget?.name}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={deleting}
              onClick={() => void confirmDelete()}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deleting ? 'Deleting...' : 'Delete Profile'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
