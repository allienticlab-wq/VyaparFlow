import { ArrowRightLeft, Pause, Play, Plus, Repeat, Share2, Zap } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import type { NavView, WorkspaceData } from '../types/app.ts';
import { ShareModal } from './ShareModal.tsx';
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
} from './ui/primitives.tsx';

export const QuotesView: React.FC<{
  workspace: WorkspaceData;
  onNavigate: (view: NavView, invoiceId?: number) => void;
  onRefresh: () => void;
}> = ({ workspace, onNavigate, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [shareQuote, setShareQuote] = useState<(typeof workspace.quotes)[0] | null>(null);
  const customers = workspace.parties.filter((p) => p.kind !== 'vendor');

  const [form, setForm] = useState({
    partyId: customers[0]?.id ?? 0,
    kind: 'estimate' as 'estimate' | 'proforma' | 'delivery_challan' | 'purchase_order',
    issueDate: new Date().toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
    itemId: workspace.items[0]?.id ?? 0,
    qty: 1,
    notes: 'Valid for 15 days.',
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = workspace.items.find((i) => i.id === form.itemId) ?? workspace.items[0];
    const party = workspace.parties.find((c) => c.id === form.partyId);
    const resp = await authFetch('/api/quotes', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        partyId: form.partyId,
        kind: form.kind,
        issueDate: form.issueDate,
        expiryDate: form.expiryDate,
        placeOfSupplyCode: party?.stateCode || workspace.organization.stateCode,
        notes: form.notes,
        items: [
          {
            itemId: item?.id ?? null,
            name: item?.name || 'Service Package',
            hsnSac: item?.hsnSac || '998314',
            quantity: form.qty,
            unit: item?.unit || 'PCS',
            unitPrice: item?.salePrice || 10000,
            gstRate: item?.gstRate ?? 18,
          },
        ],
      }),
    });
    if (!resp.ok) {
      toast.error('Failed to create quote');
      return;
    }
    toast.success('Estimate / Proforma created');
    setModalOpen(false);
    onRefresh();
  };

  const handleConvert = async (quoteId: number) => {
    const resp = await authFetch(`/api/quotes/${quoteId}/convert`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Failed to convert quote');
      return;
    }
    const inv = await resp.json();
    toast.success(`Converted to Invoice ${inv.invoiceNumber}`);
    onRefresh();
    onNavigate('invoice-editor', inv.id);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Create Estimates, Proforma Invoices, Delivery Challans, and Purchase Orders — convert any document into a GST Tax Invoice in one click.
        </p>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>New Quote / Challan</span>
        </Button>
      </div>

      {workspace.quotes.length === 0 ? (
        <EmptyState
          title="No estimates or challans yet"
          description="Create a quotation, proforma invoice, or delivery challan and convert it to a GST invoice in one click."
          actionLabel="New Quote / Challan"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Quote #</th>
                  <th className="px-5 py-3 font-medium">Customer</th>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Expiry</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Amount</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.quotes.map((q) => {
                  const p = workspace.parties.find((x) => x.id === q.partyId);
                  return (
                    <tr key={q.id} className={TABLE_ROW}>
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {q.quoteNumber}
                      </td>
                      <td className="px-5 py-3 text-slate-900 dark:text-slate-100">{p?.companyName || p?.name}</td>
                      <td className="px-5 py-3 capitalize text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {q.kind.replace('_', ' ')}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {q.expiryDate}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap"><StatusLabel status={q.status} /></td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(q.grandTotal)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Button size="sm" variant="ghost" onClick={() => setShareQuote(q)} title="Share Document">
                            <Share2 className="h-3.5 w-3.5" />
                          </Button>
                          {q.status !== 'converted' && (
                            <Button size="sm" variant="outline" onClick={() => handleConvert(q.id)}>
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                              <span>Convert to Invoice</span>
                            </Button>
                          )}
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

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="New Quote, Proforma, Challan or PO">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Customer / Party</label>
              <Select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: Number(e.target.value) })} className="mt-1">
                {workspace.parties.map((c) => <option key={c.id} value={c.id}>{c.companyName || c.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Document Type</label>
              <Select
                value={form.kind}
                onChange={(e) =>
                  setForm({
                    ...form,
                    kind: e.target.value as 'estimate' | 'proforma' | 'delivery_challan' | 'purchase_order',
                  })
                }
                className="mt-1"
              >
                <option value="estimate">Estimate / Quote</option>
                <option value="proforma">Proforma Invoice</option>
                <option value="delivery_challan">Delivery Challan</option>
                <option value="purchase_order">Purchase Order</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Item</label>
              <Select value={form.itemId} onChange={(e) => setForm({ ...form, itemId: Number(e.target.value) })} className="mt-1">
                {workspace.items.map((it) => <option key={it.id} value={it.id}>{it.name} ({formatINR(it.salePrice)})</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Quantity</label>
              <Input type="number" min={1} value={form.qty} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Create Document</Button>
          </div>
        </form>
      </Modal>

      {shareQuote && (
        <ShareModal
          open={Boolean(shareQuote)}
          onOpenChange={(o) => !o && setShareQuote(null)}
          workspace={workspace}
          docType="quote"
          docId={shareQuote.id}
          docNumber={shareQuote.quoteNumber}
          partyId={shareQuote.partyId}
          amount={shareQuote.grandTotal}
          dueDate={shareQuote.expiryDate}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
};

export const RecurringView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const customers = workspace.parties.filter((p) => p.kind !== 'vendor');
  const [form, setForm] = useState({
    partyId: customers[0]?.id ?? 0,
    profileName: 'Monthly Retainer Billing',
    frequency: 'monthly' as 'weekly' | 'monthly' | 'quarterly' | 'yearly',
    nextRunDate: new Date().toISOString().slice(0, 10),
    autoSend: true,
    itemId: workspace.items[0]?.id ?? 0,
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = workspace.items.find((i) => i.id === form.itemId) ?? workspace.items[0];
    const resp = await authFetch('/api/recurring', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        partyId: form.partyId,
        profileName: form.profileName,
        frequency: form.frequency,
        nextRunDate: form.nextRunDate,
        autoSend: form.autoSend,
        items: [
          {
            itemId: item?.id ?? null,
            name: item?.name || 'Retainer Fee',
            hsnSac: item?.hsnSac || '998314',
            quantity: 1,
            unit: item?.unit || 'YR',
            unitPrice: item?.salePrice || 15000,
            gstRate: item?.gstRate ?? 18,
          },
        ],
      }),
    });
    if (!resp.ok) {
      toast.error('Failed to create recurring schedule');
      return;
    }
    toast.success('Recurring invoice schedule saved');
    setModalOpen(false);
    onRefresh();
  };

  const toggleRule = async (id: number) => {
    await authFetch(`/api/recurring/${id}/toggle`, { method: 'POST', orgId: workspace.organization.id });
    toast.success('Schedule updated');
    onRefresh();
  };

  const runNow = async (id: number) => {
    const resp = await authFetch(`/api/recurring/${id}/run-now`, { method: 'POST', orgId: workspace.organization.id });
    if (!resp.ok) {
      toast.error('Failed to generate invoice');
      return;
    }
    const inv = await resp.json();
    toast.success(`Generated ${inv.invoiceNumber}`);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Automate subscription retainers with auto-create and auto-email triggers.
        </p>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Repeat className="h-4 w-4" />
          <span>New Recurring Schedule</span>
        </Button>
      </div>

      {workspace.recurringRules.length === 0 ? (
        <EmptyState
          title="No recurring billing rules yet"
          description="Set up weekly, monthly, quarterly, or annual retainers that auto-generate and email GST invoices."
          actionLabel="New Recurring Schedule"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium">Profile Name</th>
                  <th className="px-5 py-3 font-medium">Customer</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Frequency</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Next Run</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.recurringRules.map((r) => {
                  const p = workspace.parties.find((x) => x.id === r.partyId);
                  return (
                    <tr key={r.id} className={TABLE_ROW}>
                      <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{r.profileName}</td>
                      <td className="px-5 py-3 text-slate-700 dark:text-slate-200">{p?.companyName || p?.name}</td>
                      <td className="px-5 py-3 capitalize text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {r.frequency} · {r.autoSend ? 'Auto-Send' : 'Draft'}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {r.nextRunDate}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap"><StatusLabel status={r.status} /></td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <Button size="sm" variant="outline" onClick={() => toggleRule(r.id)}>
                            {r.status === 'active' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                            <span>{r.status === 'active' ? 'Pause' : 'Resume'}</span>
                          </Button>
                          <Button size="sm" onClick={() => runNow(r.id)}>
                            <Zap className="h-3.5 w-3.5" />
                            <span>Run Now</span>
                          </Button>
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

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Create Recurring Invoice Schedule">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Profile Name</label>
            <Input required value={form.profileName} onChange={(e) => setForm({ ...form, profileName: e.target.value })} className="mt-1" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Customer</label>
              <Select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: Number(e.target.value) })} className="mt-1">
                {customers.map((c) => <option key={c.id} value={c.id}>{c.companyName || c.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Frequency</label>
              <Select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value as 'monthly' })} className="mt-1">
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Next Run Date</label>
              <Input type="date" value={form.nextRunDate} onChange={(e) => setForm({ ...form, nextRunDate: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Billed Item</label>
              <Select value={form.itemId} onChange={(e) => setForm({ ...form, itemId: Number(e.target.value) })} className="mt-1">
                {workspace.items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </Select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" className={CHECKBOX_CLASS} checked={form.autoSend} onChange={(e) => setForm({ ...form, autoSend: e.target.checked })} />
            <span>Automatically email customer on generation</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Schedule</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const CreditDebitNotesView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [shareNote, setShareNote] = useState<(typeof workspace.creditDebitNotes)[0] | null>(null);
  const [form, setForm] = useState({
    partyId: workspace.parties[0]?.id ?? 0,
    invoiceId: workspace.invoices[0]?.id ?? 0,
    kind: 'credit_note' as 'credit_note' | 'debit_note',
    reason: 'Sales Return / Rate Difference',
    settlementType: 'adjust' as 'adjust' | 'refund' | 'open',
    amount: 5000,
    gstRate: 18,
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const party = workspace.parties.find((p) => p.id === form.partyId);
    const resp = await authFetch('/api/notes', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        partyId: form.partyId,
        invoiceId: form.invoiceId || null,
        kind: form.kind,
        reason: form.reason,
        issueDate: new Date().toISOString().slice(0, 10),
        placeOfSupplyCode: party?.stateCode || workspace.organization.stateCode,
        settlementType: form.settlementType,
        items: [
          {
            name: form.reason,
            hsnSac: '8483',
            quantity: 1,
            unit: 'PCS',
            unitPrice: form.amount,
            gstRate: form.gstRate,
          },
        ],
      }),
    });
    if (!resp.ok) {
      toast.error('Failed to issue note');
      return;
    }
    toast.success('Note issued and ledger updated');
    setModalOpen(false);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Issue GST Credit &amp; Debit Notes with invoice adjustment or refund tracking (CDNR).
        </p>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>New Credit / Debit Note</span>
        </Button>
      </div>

      {workspace.creditDebitNotes.length === 0 ? (
        <EmptyState
          title="No credit or debit notes issued"
          description="Record sales returns, rate differences, or additional charges for GSTR-1 CDNR reporting."
          actionLabel="New Credit / Debit Note"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Note #</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Type</th>
                  <th className="px-5 py-3 font-medium">Party</th>
                  <th className="px-5 py-3 font-medium">Reason</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Amount</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Share</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.creditDebitNotes.map((n) => {
                  const p = workspace.parties.find((x) => x.id === n.partyId);
                  return (
                    <tr key={n.id} className={TABLE_ROW}>
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {n.noteNumber}
                      </td>
                      <td className="px-5 py-3 text-xs capitalize text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {n.kind.replace('_', ' ')}
                      </td>
                      <td className="px-5 py-3 text-slate-900 dark:text-slate-100">{p?.companyName || p?.name}</td>
                      <td className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400">{n.reason}</td>
                      <td className="px-5 py-3 whitespace-nowrap"><StatusLabel status={n.status} /></td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(n.grandTotal)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => setShareNote(n)} title="Share Note">
                          <Share2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Issue Credit / Debit Note">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Note Type</label>
              <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'credit_note' | 'debit_note' })} className="mt-1">
                <option value="credit_note">Credit Note (Sales Return / Discount)</option>
                <option value="debit_note">Debit Note (Additional Charge)</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Settlement</label>
              <Select value={form.settlementType} onChange={(e) => setForm({ ...form, settlementType: e.target.value as 'adjust' })} className="mt-1">
                <option value="adjust">Adjust against Invoice Balance</option>
                <option value="refund">Refund Issued</option>
                <option value="open">Keep as Open Ledger Credit</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Party</label>
              <Select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: Number(e.target.value) })} className="mt-1">
                {workspace.parties.map((p) => <option key={p.id} value={p.id}>{p.companyName || p.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Linked Invoice</label>
              <Select value={form.invoiceId} onChange={(e) => setForm({ ...form, invoiceId: Number(e.target.value) })} className="mt-1">
                <option value={0}>None</option>
                {workspace.invoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} ({formatINR(i.grandTotal)})</option>)}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Taxable Amount (₹)</label>
              <Input type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">GST %</label>
              <Input type="number" value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Reason</label>
            <Input required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="mt-1" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Issue Note</Button>
          </div>
        </form>
      </Modal>

      {shareNote && (
        <ShareModal
          open={Boolean(shareNote)}
          onOpenChange={(o) => !o && setShareNote(null)}
          workspace={workspace}
          docType="credit_note"
          docId={shareNote.id}
          docNumber={shareNote.noteNumber}
          partyId={shareNote.partyId}
          amount={shareNote.grandTotal}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
};
