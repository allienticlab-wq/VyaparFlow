import { Download, Megaphone, MessageSquare, Play, Plus, RotateCcw, Save, Send, ShieldCheck } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../../lib/firebase.ts';
import { formatINR } from '../../shared/gst.ts';
import { Button, Card, Input, Modal, Select, SkeletonRows, StatusLabel, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW, Textarea } from '../ui/primitives.tsx';

export const FinanceTab: React.FC = () => {
  const [invoices, setInvoices] = useState<Array<{
    id: number;
    receiptNumber: string;
    orgName: string;
    planId: string;
    billingCycle: string;
    totalInr: number;
    refundedInr: number;
    couponCode: string;
    paymentProvider: string;
    status: string;
    createdAt: string;
  }>>([]);
  const [loading, setLoading] = useState(true);
  const [refundInv, setRefundInv] = useState<{ id: number; receiptNumber: string; remaining: number } | null>(null);
  const [refundAmount, setRefundAmount] = useState('');

  const loadFinance = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await authFetch('/api/super-admin/finance');
      const data = (await resp.json()) as { invoices: typeof invoices };
      setInvoices(data.invoices ?? []);
    } catch {
      toast.error('Failed to load transactions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundInv) return;
    try {
      const resp = await authFetch(`/api/super-admin/invoices/${refundInv.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(refundAmount) }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Refund failed');
      toast.success(`Refund recorded for ${refundInv.receiptNumber}.`);
      setRefundInv(null);
      void loadFinance();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Refund error');
    }
  };

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        {loading ? <SkeletonRows rows={6} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4">Receipt</th>
                  <th className="py-3 px-4">Business</th>
                  <th className="py-3 px-4">Plan / Gateway</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {invoices.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-sm text-slate-500">No subscription transactions yet.</td></tr>
                ) : (
                  invoices.map((inv) => {
                    const remaining = Math.max(0, inv.totalInr - (inv.refundedInr || 0));
                    return (
                      <tr key={inv.id} className={TABLE_ROW}>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs font-medium">{inv.receiptNumber}</div>
                          <div className="text-[11px] text-slate-400">{new Date(inv.createdAt).toLocaleDateString()}</div>
                        </td>
                        <td className="py-3 px-4 text-sm">{inv.orgName}</td>
                        <td className="py-3 px-4 text-xs">
                          <div className="uppercase font-medium">{inv.planId} · {inv.billingCycle}</div>
                          <div className="text-slate-400">{inv.paymentProvider} {inv.couponCode ? `· Coupon: ${inv.couponCode}` : ''}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                          <div className="font-semibold">{formatINR(inv.totalInr)}</div>
                          {inv.refundedInr > 0 && <div className="text-red-500">Ref: {formatINR(inv.refundedInr)}</div>}
                        </td>
                        <td className="py-3 px-4"><StatusLabel status={inv.status} /></td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            {(inv.status === 'pending' || inv.status === 'overdue') && (
                              <Button
                                size="sm"
                                onClick={async () => {
                                  const resp = await authFetch(`/api/super-admin/invoices/${inv.id}/mark-paid`, { method: 'POST', body: JSON.stringify({}) });
                                  if (resp.ok) {
                                    toast.success(`${inv.receiptNumber} marked paid.`);
                                    void loadFinance();
                                  }
                                }}
                              >
                                Mark Paid
                              </Button>
                            )}
                            {inv.status === 'paid' && remaining > 0 && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setRefundInv({ id: inv.id, receiptNumber: inv.receiptNumber, remaining });
                                  setRefundAmount(String(remaining));
                                }}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Refund</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={Boolean(refundInv)} onOpenChange={(o) => !o && setRefundInv(null)} title={`Issue Refund: ${refundInv?.receiptNumber ?? ''}`} maxWidth="max-w-sm">
        <form onSubmit={handleRefund} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Refund Amount (Max {formatINR(refundInv?.remaining || 0)})</label>
            <Input type="number" step="0.01" min={1} max={refundInv?.remaining || 0} required value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRefundInv(null)}>Cancel</Button>
            <Button type="submit" variant="danger">Confirm Refund</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const AddonsAndCouponsTab: React.FC = () => {
  const [addons, setAddons] = useState<Array<{ id: number; slug: string; name: string; resourceKey: string; quotaDelta: number; billingType: string; priceInr: number; isActive: boolean }>>([]);
  const [coupons, setCoupons] = useState<Array<{ id: number; code: string; description: string; discountType: string; discountValue: number; redeemedCount: number; maxRedemptions: number; isActive: boolean }>>([]);
  const [couponOpen, setCouponOpen] = useState(false);
  const [addonOpen, setAddonOpen] = useState(false);
  const [couponForm, setCouponForm] = useState({ code: '', description: '', discountType: 'percent', discountValue: '20', minPurchaseInr: '0', maxRedemptions: '100' });
  const [addonForm, setAddonForm] = useState({ slug: '', name: '', description: '', resourceKey: 'invoicesPerMonth', quotaDelta: '500', billingType: 'recurring', priceInr: '299' });

  const loadAll = useCallback(async () => {
    const [aResp, cResp] = await Promise.all([
      authFetch('/api/super-admin/addons'),
      authFetch('/api/super-admin/coupons'),
    ]);
    const aData = (await aResp.json()) as { addons: typeof addons };
    const cData = (await cResp.json()) as { coupons: typeof coupons };
    setAddons(aData.addons ?? []);
    setCoupons(cData.coupons ?? []);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/super-admin/coupons', {
      method: 'POST',
      body: JSON.stringify({
        code: couponForm.code.toUpperCase().trim(),
        description: couponForm.description,
        discountType: couponForm.discountType,
        discountValue: Number(couponForm.discountValue),
        minPurchaseInr: Number(couponForm.minPurchaseInr) || 0,
        maxRedemptions: Number(couponForm.maxRedemptions) || 0,
      }),
    });
    if (!resp.ok) {
      const d = (await resp.json()) as { error?: string };
      toast.error(d.error || 'Failed to create coupon');
      return;
    }
    toast.success(`Coupon ${couponForm.code.toUpperCase()} created.`);
    setCouponOpen(false);
    setCouponForm({ code: '', description: '', discountType: 'percent', discountValue: '20', minPurchaseInr: '0', maxRedemptions: '100' });
    void loadAll();
  };

  const handleToggleCoupon = async (id: number, isActive: boolean) => {
    await authFetch(`/api/super-admin/coupons/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
    void loadAll();
  };

  const handleCreateAddon = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/super-admin/addons', {
      method: 'POST',
      body: JSON.stringify({
        ...addonForm,
        quotaDelta: Number(addonForm.quotaDelta) || 0,
        priceInr: Number(addonForm.priceInr) || 0,
      }),
    });
    if (!resp.ok) {
      const d = (await resp.json()) as { error?: string };
      toast.error(d.error || 'Failed to create add-on');
      return;
    }
    toast.success(`Add-on "${addonForm.name}" created.`);
    setAddonOpen(false);
    void loadAll();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold">Promo Coupons</h3>
          <Button size="sm" onClick={() => setCouponOpen(true)}><Plus className="h-3.5 w-3.5" /><span>New Coupon</span></Button>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {coupons.length === 0 ? <p className="py-4 text-xs text-slate-400">No coupons created yet.</p> : coupons.map((c) => (
            <div key={c.id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <div className="font-mono text-sm font-bold text-indigo-700 dark:text-indigo-400">{c.code}</div>
                <div className="text-xs text-slate-500">
                  {c.discountType === 'percent' ? `${c.discountValue}% off` : c.discountType === 'fixed' ? `${formatINR(c.discountValue)} off` : `+${c.discountValue} trial days`}
                  {' · '}Used {c.redeemedCount}{c.maxRedemptions > 0 ? `/${c.maxRedemptions}` : ''}
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => handleToggleCoupon(c.id, !c.isActive)}>
                {c.isActive ? 'Disable' : 'Enable'}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold">Subscription Add-Ons</h3>
          <Button size="sm" onClick={() => setAddonOpen(true)}><Plus className="h-3.5 w-3.5" /><span>New Add-On</span></Button>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {addons.map((a) => (
            <div key={a.id} className="py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{a.name}</div>
                <div className="font-mono text-xs text-slate-500">{a.resourceKey} (+{a.quotaDelta}) · {a.billingType}</div>
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums">{formatINR(a.priceInr)}</div>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={couponOpen} onOpenChange={setCouponOpen} title="Create Promo Coupon" maxWidth="max-w-md">
        <form onSubmit={handleCreateCoupon} className="space-y-3">
          <Input required placeholder="Code (e.g. LAUNCH20)" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} />
          <Input placeholder="Description" value={couponForm.description} onChange={(e) => setCouponForm({ ...couponForm, description: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Select value={couponForm.discountType} onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value })}>
              <option value="percent">Percent (%)</option>
              <option value="fixed">Fixed (₹)</option>
              <option value="trial_days">Extra Trial Days</option>
            </Select>
            <Input type="number" required min={1} value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })} />
            <Input type="number" placeholder="Min purchase ₹" value={couponForm.minPurchaseInr} onChange={(e) => setCouponForm({ ...couponForm, minPurchaseInr: e.target.value })} />
            <Input type="number" placeholder="Max uses (0=unlim)" value={couponForm.maxRedemptions} onChange={(e) => setCouponForm({ ...couponForm, maxRedemptions: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCouponOpen(false)}>Cancel</Button>
            <Button type="submit">Create Coupon</Button>
          </div>
        </form>
      </Modal>

      <Modal open={addonOpen} onOpenChange={setAddonOpen} title="Create Add-On Pack" maxWidth="max-w-md">
        <form onSubmit={handleCreateAddon} className="space-y-3">
          <Input required placeholder="Slug (e.g. extra-1000-inv)" value={addonForm.slug} onChange={(e) => setAddonForm({ ...addonForm, slug: e.target.value.toLowerCase() })} />
          <Input required placeholder="Display Name" value={addonForm.name} onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input required placeholder="Resource Key" value={addonForm.resourceKey} onChange={(e) => setAddonForm({ ...addonForm, resourceKey: e.target.value })} />
            <Input type="number" placeholder="Quota Delta" value={addonForm.quotaDelta} onChange={(e) => setAddonForm({ ...addonForm, quotaDelta: e.target.value })} />
            <Select value={addonForm.billingType} onChange={(e) => setAddonForm({ ...addonForm, billingType: e.target.value })}>
              <option value="recurring">Recurring</option>
              <option value="one_time">One-Time</option>
            </Select>
            <Input type="number" required placeholder="Price ₹" value={addonForm.priceInr} onChange={(e) => setAddonForm({ ...addonForm, priceInr: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAddonOpen(false)}>Cancel</Button>
            <Button type="submit">Create Add-On</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const AnnouncementsTab: React.FC = () => {
  const [list, setList] = useState<Array<{ id: number; title: string; message: string; severity: string; targetAudience: string; isActive: boolean; createdAt: string }>>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', message: '', severity: 'info', targetAudience: 'all', ctaLabel: '', ctaUrl: '' });

  const loadList = useCallback(async () => {
    const resp = await authFetch('/api/super-admin/announcements');
    const data = (await resp.json()) as { announcements: typeof list };
    setList(data.announcements ?? []);
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/super-admin/announcements', { method: 'POST', body: JSON.stringify(form) });
    if (!resp.ok) {
      toast.error('Failed to publish announcement');
      return;
    }
    toast.success('Announcement published.');
    setOpen(false);
    setForm({ title: '', message: '', severity: 'info', targetAudience: 'all', ctaLabel: '', ctaUrl: '' });
    void loadList();
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <Megaphone className="h-4 w-4 text-indigo-500" />
          <span>In-app banners pushed directly to customer workspaces.</span>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}><Plus className="h-3.5 w-3.5" /><span>New Announcement</span></Button>
      </div>
      <div className="space-y-3">
        {list.length === 0 ? <Card className="p-6 text-center text-sm text-slate-500">No announcements published.</Card> : list.map((a) => (
          <Card key={a.id} className="p-4 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-slate-900 dark:text-white">{a.title}</span>
                <span className="font-mono text-[10px] uppercase text-slate-500">{a.severity} · {a.targetAudience}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{a.message}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                await authFetch(`/api/super-admin/announcements/${a.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !a.isActive }) });
                void loadList();
              }}
            >
              {a.isActive ? 'Archive' : 'Activate'}
            </Button>
          </Card>
        ))}
      </div>
      <Modal open={open} onOpenChange={setOpen} title="Broadcast Announcement" maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          <Input required placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Textarea required placeholder="Message body..." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
              <option value="promo">Promo</option>
            </Select>
            <Select value={form.targetAudience} onChange={(e) => setForm({ ...form, targetAudience: e.target.value })}>
              <option value="all">All Businesses</option>
              <option value="plan">Specific Plans</option>
              <option value="org">Specific Orgs</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit">Publish</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const SupportTicketsTab: React.FC = () => {
  const [tickets, setTickets] = useState<Array<{ id: number; ticketNumber: string; orgName: string; subject: string; category: string; priority: string; status: string; updatedAt: string }>>([]);
  const [activeTicket, setActiveTicket] = useState<number | null>(null);
  const [messages, setMessages] = useState<Array<{ id: number; senderEmail: string; senderRole: string; body: string; isInternalNote: boolean; createdAt: string }>>([]);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [nextStatus, setNextStatus] = useState('in_progress');

  const loadTickets = useCallback(async () => {
    const resp = await authFetch('/api/super-admin/tickets');
    const data = (await resp.json()) as { tickets: typeof tickets };
    setTickets(data.tickets ?? []);
  }, []);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const openThread = async (id: number, status: string) => {
    setActiveTicket(id);
    setNextStatus(status);
    const resp = await authFetch(`/api/super-admin/tickets/${id}/messages`);
    const data = (await resp.json()) as { messages: typeof messages };
    setMessages(data.messages ?? []);
  };

  const handleSend = async () => {
    if (!activeTicket || !reply.trim()) return;
    const resp = await authFetch(`/api/super-admin/tickets/${activeTicket}/reply`, {
      method: 'POST',
      body: JSON.stringify({ body: reply.trim(), isInternalNote: internal, status: nextStatus }),
    });
    if (!resp.ok) {
      toast.error('Failed to send reply');
      return;
    }
    setReply('');
    toast.success(internal ? 'Internal note saved.' : 'Reply sent to customer.');
    void openThread(activeTicket, nextStatus);
    void loadTickets();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
      <Card className="lg:col-span-2 divide-y divide-slate-100 dark:divide-slate-800 max-h-[580px] overflow-y-auto">
        {tickets.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No support tickets yet.</div>
        ) : (
          tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => openThread(t.id, t.status)}
              className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${activeTicket === t.id ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-indigo-600 dark:text-indigo-400">{t.ticketNumber}</span>
                <StatusLabel status={t.status} />
              </div>
              <div className="mt-1 font-medium text-sm text-slate-900 dark:text-white truncate">{t.subject}</div>
              <div className="text-[11px] text-slate-500">{t.orgName} · {t.priority} · {t.category}</div>
            </button>
          ))
        )}
      </Card>

      <Card className="lg:col-span-3 p-4 flex flex-col min-h-[420px]">
        {!activeTicket ? (
          <div className="flex-1 flex flex-col items-center justify-center text-sm text-slate-400 gap-2">
            <MessageSquare className="h-6 w-6" />
            <span>Select a support ticket to inspect conversation</span>
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-2.5 overflow-y-auto max-h-[380px] pb-4">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-3 text-xs ${
                    m.isInternalNote
                      ? 'bg-amber-50 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-900/50'
                      : m.senderRole === 'admin'
                        ? 'bg-indigo-50 border border-indigo-200 dark:bg-indigo-950/40 dark:border-indigo-900/50 ml-6'
                        : 'bg-slate-50 border border-slate-200 dark:bg-slate-800 dark:border-slate-700 mr-6'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                    <span className="font-medium">{m.senderEmail} {m.isInternalNote ? '(Internal Note)' : ''}</span>
                    <span>{new Date(m.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{m.body}</div>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-100 pt-3 space-y-2 dark:border-slate-800">
              <Textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write reply or internal note..." rows={3} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
                    <span>Internal note only</span>
                  </label>
                  <Select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className="h-8 text-xs w-32">
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="waiting">Waiting</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </Select>
                </div>
                <Button size="sm" onClick={handleSend}>
                  <Send className="h-3.5 w-3.5" />
                  <span>{internal ? 'Save Note' : 'Send Reply'}</span>
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
};

export const LogsTab: React.FC<{ mode: 'audit' | 'errors' }> = ({ mode }) => {
  const [auditLogs, setAuditLogs] = useState<Array<{ id: number; actorEmail: string; action: string; entityType: string; entityId: string; ipAddress: string; createdAt: string }>>([]);
  const [errorLogs, setErrorLogs] = useState<Array<{ id: number; level: string; method: string; path: string; statusCode: number; message: string; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await authFetch(mode === 'audit' ? '/api/super-admin/audit-logs' : '/api/super-admin/error-logs');
      const data = await resp.json();
      if (mode === 'audit') setAuditLogs(data.platformLogs ?? []);
      else setErrorLogs(data.logs ?? []);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void load();
  }, [load]);

  const runLifecycle = async () => {
    const resp = await authFetch('/api/super-admin/lifecycle/run', { method: 'POST' });
    if (!resp.ok) {
      toast.error('Lifecycle sweep failed');
      return;
    }
    const res = await resp.json();
    toast.success(`Lifecycle check completed: ${JSON.stringify(res)}`);
    void load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>{mode === 'audit' ? 'Immutable platform administration & impersonation audit trail.' : 'Captured API exceptions and server errors (secrets stripped).'}</span>
        </div>
        {mode === 'audit' && (
          <Button variant="outline" size="sm" onClick={runLifecycle}>
            <Play className="h-3.5 w-3.5" />
            <span>Run Lifecycle Sweep</span>
          </Button>
        )}
      </div>

      <Card className="overflow-hidden">
        {loading ? <SkeletonRows rows={6} /> : mode === 'audit' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {auditLogs.length === 0 ? <tr><td colSpan={4} className="py-8 text-center text-sm text-slate-500">No audit entries yet.</td></tr> : auditLogs.map((l) => (
                  <tr key={l.id} className={TABLE_ROW}>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                    <td className="py-2.5 px-4 text-xs">{l.actorEmail}</td>
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-indigo-700 dark:text-indigo-400">{l.action}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500">{l.entityType} #{l.entityId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Route</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Message</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {errorLogs.length === 0 ? <tr><td colSpan={4} className="py-8 text-center text-sm text-slate-500">No errors logged. System healthy.</td></tr> : errorLogs.map((e) => (
                  <tr key={e.id} className={TABLE_ROW}>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">{new Date(e.createdAt).toLocaleString()}</td>
                    <td className="py-2.5 px-4 font-mono text-xs">{e.method} {e.path}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-red-600">{e.statusCode}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 dark:text-slate-300">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

export const GlobalSettingsTab: React.FC = () => {
  const [settings, setSettings] = useState<Record<string, unknown> | null>(null);
  const [saving, setSaving] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  const load = useCallback(async () => {
    const resp = await authFetch('/api/super-admin/settings');
    if (resp.ok) setSettings(await resp.json());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const resp = await authFetch('/api/super-admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      if (!resp.ok) throw new Error('Failed to save settings');
      toast.success('Global platform settings saved securely.');
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    try {
      const resp = await authFetch('/api/super-admin/settings/test-email', {
        method: 'POST',
        body: JSON.stringify({ recipientEmail: testEmailTo.trim() || undefined }),
      });
      const data = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
      if (!resp.ok || data.ok === false) {
        throw new Error(data.message || data.error || 'Test email failed');
      }
      toast.success(data.message || 'Test email dispatched.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test email failed');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleBackupDownload = async () => {
    const resp = await authFetch('/api/super-admin/backup/export');
    if (!resp.ok) {
      toast.error('Backup export failed');
      return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vyaparflow-platform-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!settings) return <Card><SkeletonRows rows={6} /></Card>;

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <Card className="p-6 space-y-4">
        <h3 className="font-display text-base font-semibold">General &amp; Branding</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Platform Name</label>
            <Input value={String(settings['platformName'] ?? '')} onChange={(e) => setSettings({ ...settings, platformName: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Tagline</label>
            <Input value={String(settings['tagline'] ?? '')} onChange={(e) => setSettings({ ...settings, tagline: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Brand Primary Color</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(String(settings['primaryColor'] ?? '')) ? String(settings['primaryColor']) : '#4f46e5'}
                onChange={(e) => setSettings({ ...settings, primaryColor: e.target.value })}
                className="h-9 w-11 rounded border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
              />
              <Input
                value={String(settings['primaryColor'] ?? '#4f46e5')}
                onChange={(e) => setSettings({ ...settings, primaryColor: e.target.value })}
                className="font-mono"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Legal Entity</label>
            <Input value={String(settings['legalEntityName'] ?? '')} onChange={(e) => setSettings({ ...settings, legalEntityName: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Platform GSTIN</label>
            <Input value={String(settings['platformGstin'] ?? '')} onChange={(e) => setSettings({ ...settings, platformGstin: e.target.value.toUpperCase() })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Support Email</label>
            <Input value={String(settings['supportEmail'] ?? '')} onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Support Phone</label>
            <Input value={String(settings['supportPhone'] ?? '')} onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Currency</label>
            <Select value={String(settings['defaultCurrency'] ?? 'INR')} onChange={(e) => setSettings({ ...settings, defaultCurrency: e.target.value })}>
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="AED">AED</option>
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Timezone</label>
            <Input value={String(settings['defaultTimezone'] ?? 'Asia/Kolkata')} onChange={(e) => setSettings({ ...settings, defaultTimezone: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Platform GST Rate (%)</label>
            <Input type="number" min={0} max={50} value={String(settings['gstRatePercent'] ?? 18)} onChange={(e) => setSettings({ ...settings, gstRatePercent: Number(e.target.value) })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Signup Plan Slug</label>
            <Input value={String(settings['defaultPlanId'] ?? 'free')} onChange={(e) => setSettings({ ...settings, defaultPlanId: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Trial Days</label>
            <Input type="number" min={0} max={365} value={String(settings['defaultTrialDays'] ?? 14)} onChange={(e) => setSettings({ ...settings, defaultTrialDays: Number(e.target.value) })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Default Grace Days</label>
            <Input type="number" min={0} max={90} value={String(settings['defaultGraceDays'] ?? 7)} onChange={(e) => setSettings({ ...settings, defaultGraceDays: Number(e.target.value) })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Data Retention (Days)</label>
            <Input type="number" min={30} max={36500} value={String(settings['dataRetentionDays'] ?? 365)} onChange={(e) => setSettings({ ...settings, dataRetentionDays: Number(e.target.value) })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Terms of Service URL</label>
            <Input value={String(settings['termsUrl'] ?? '')} placeholder="https://..." onChange={(e) => setSettings({ ...settings, termsUrl: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Privacy Policy URL</label>
            <Input value={String(settings['privacyUrl'] ?? '')} placeholder="https://..." onChange={(e) => setSettings({ ...settings, privacyUrl: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-6 pt-2 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(settings['registrationEnabled'])} onChange={(e) => setSettings({ ...settings, registrationEnabled: e.target.checked })} />
            <span>Allow New Business Registrations</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(settings['requireEmailVerification'])} onChange={(e) => setSettings({ ...settings, requireEmailVerification: e.target.checked })} />
            <span>Require Email Verification</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(settings['maintenanceMode'])} onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })} />
            <span>Maintenance Mode (displays notice across all workspaces)</span>
          </label>
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Maintenance Notice Message</label>
          <Input
            value={String(settings['maintenanceMessage'] ?? '')}
            placeholder="Scheduled maintenance in progress. Please check back shortly."
            onChange={(e) => setSettings({ ...settings, maintenanceMessage: e.target.value })}
          />
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <h3 className="font-display text-base font-semibold">Global Messaging Providers (AES-256 Encrypted)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Email Provider</label>
            <Select value={String(settings['emailProvider'] ?? 'sandbox')} onChange={(e) => setSettings({ ...settings, emailProvider: e.target.value })}>
              <option value="sandbox">Sandbox Simulator (uses Server SMTP if set)</option>
              <option value="smtp">Zoho CPaaS / ZeptoMail SMTP (All Mail)</option>
              <option value="zoho_cpaas">Zoho CPaaS (ZeptoMail API)</option>
              <option value="resend">Resend API</option>
            </Select>
          </div>
          {String(settings['emailProvider'] ?? '') === 'zoho_cpaas' && (
            <>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Zoho CPaaS Region</label>
                <Select
                  value={String(settings['zohoCpaasRegion'] ?? 'in')}
                  onChange={(e) => setSettings({ ...settings, zohoCpaasRegion: e.target.value })}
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
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Zoho CPaaS Send Mail Token ({settings['hasZohoCpaasApiKey'] ? `Saved ${String(settings['zohoCpaasApiKeyMasked'] || '')}` : 'Not set'})
                </label>
                <Input
                  type="password"
                  value={String(settings['zohoCpaasApiKey'] ?? '')}
                  placeholder="Leave blank to keep current token"
                  onChange={(e) => setSettings({ ...settings, zohoCpaasApiKey: e.target.value })}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Verified From Email</label>
                <Input
                  type="email"
                  value={String(settings['zohoCpaasFromEmail'] ?? '')}
                  placeholder="no-reply@vyaparflow.allienticlab.in"
                  onChange={(e) => setSettings({ ...settings, zohoCpaasFromEmail: e.target.value })}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Sender Name</label>
                <Input
                  value={String(settings['zohoCpaasFromName'] ?? '')}
                  placeholder="VyaparFlow GST"
                  onChange={(e) => setSettings({ ...settings, zohoCpaasFromName: e.target.value })}
                />
              </div>
            </>
          )}
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMTP Host</label>
            <Input
              value={String(settings['smtpHost'] ?? '')}
              placeholder="smtp.zeptomail.in"
              onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMTP Port</label>
            <Input type="number" min={1} max={65535} value={String(settings['smtpPort'] ?? 587)} onChange={(e) => setSettings({ ...settings, smtpPort: Number(e.target.value) })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMTP Username</label>
            <Input
              value={String(settings['smtpUser'] ?? '')}
              placeholder="emailapikey"
              onChange={(e) => setSettings({ ...settings, smtpUser: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMTP From</label>
            <Input
              value={String(settings['smtpFrom'] ?? '')}
              placeholder="no-reply@vyaparflow.allienticlab.in"
              onChange={(e) => setSettings({ ...settings, smtpFrom: e.target.value })}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMTP Password / Send Mail Token ({settings['hasSmtpPass'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['smtpPass'] ?? '')} placeholder="Leave blank to keep current or use server env" onChange={(e) => setSettings({ ...settings, smtpPass: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Resend API Key ({settings['hasResendApiKey'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['resendApiKey'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, resendApiKey: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">WhatsApp Provider</label>
            <Select value={String(settings['whatsappProvider'] ?? 'sandbox')} onChange={(e) => setSettings({ ...settings, whatsappProvider: e.target.value })}>
              <option value="sandbox">Click-to-Chat / Sandbox</option>
              <option value="meta">Meta Cloud API</option>
              <option value="interakt">Interakt</option>
              <option value="twilio">Twilio WhatsApp</option>
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">WhatsApp API Key ({settings['hasWhatsappKey'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['whatsappApiKey'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, whatsappApiKey: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMS Provider</label>
            <Select value={String(settings['smsProvider'] ?? 'sandbox')} onChange={(e) => setSettings({ ...settings, smsProvider: e.target.value })}>
              <option value="sandbox">Sandbox</option>
              <option value="msg91">MSG91</option>
              <option value="twilio">Twilio SMS</option>
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">SMS API Key ({settings['hasSmsKey'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['smsApiKey'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, smsApiKey: e.target.value })} />
          </div>
        </div>
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Verify Active Email Provider (Save first)</label>
            <Input
              type="email"
              value={testEmailTo}
              placeholder="Recipient email (defaults to your admin email)"
              onChange={(e) => setTestEmailTo(e.target.value)}
            />
          </div>
          <Button type="button" variant="outline" size="sm" disabled={testingEmail} onClick={handleTestEmail}>
            <Send className="h-3.5 w-3.5" />
            <span>{testingEmail ? 'Sending...' : 'Send Test Email'}</span>
          </Button>
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <h3 className="font-display text-base font-semibold">Platform Payment Gateway Keys (PayU · Zoho Payments · PayGlocal)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">PayU Merchant Key</label>
            <Input value={String(settings['payuMerchantKey'] ?? '')} onChange={(e) => setSettings({ ...settings, payuMerchantKey: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">PayU Salt ({settings['hasPayuSalt'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['payuMerchantSalt'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, payuMerchantSalt: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Zoho Account ID</label>
            <Input value={String(settings['zohoAccountId'] ?? '')} onChange={(e) => setSettings({ ...settings, zohoAccountId: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Zoho API Key ({settings['hasZohoApiKey'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['zohoApiKey'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, zohoApiKey: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">PayGlocal Merchant ID</label>
            <Input value={String(settings['payglocalMerchantId'] ?? '')} onChange={(e) => setSettings({ ...settings, payglocalMerchantId: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">PayGlocal API Key ({settings['hasPayglocalApiKey'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['payglocalApiKey'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, payglocalApiKey: e.target.value })} />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">PayGlocal Webhook Secret ({settings['hasPayglocalWebhookSecret'] ? 'Saved' : 'Not set'})</label>
            <Input type="password" value={String(settings['payglocalWebhookSecret'] ?? '')} placeholder="Leave blank to keep current" onChange={(e) => setSettings({ ...settings, payglocalWebhookSecret: e.target.value })} />
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" onClick={handleBackupDownload}>
          <Download className="h-4 w-4" />
          <span>Export Platform Backup (JSON)</span>
        </Button>
        <Button type="submit" disabled={saving}>
          <Save className="h-4 w-4" />
          <span>{saving ? 'Saving...' : 'Save Global Settings'}</span>
        </Button>
      </div>
    </form>
  );
};
