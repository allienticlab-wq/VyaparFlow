import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  KeyRound,
  Lock,
  Mail,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { downloadPartyLedgerPdf } from '../lib/ledger-pdf.ts';
import { formatINR, getStateByCode, INDIAN_STATES, validateGSTIN } from '../shared/gst.ts';
import {
  buildLedgerFilename,
  buildPartyLedgerCsv,
  buildPartyLedgerStatement,
  formatLedgerDate,
  getCurrentIndianFYRange,
} from '../shared/party-ledger.ts';
import type { Party, WorkspaceData } from '../types/app.ts';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  EmptyState,
  Input,
  Modal,
  Select,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
  Textarea,
} from './ui/primitives.tsx';

export const PartiesView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const [filterKind, setFilterKind] = useState<'all' | 'customer' | 'vendor'>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [ledgerParty, setLedgerParty] = useState<Party | null>(null);
  const [ledgerDateFrom, setLedgerDateFrom] = useState('');
  const [ledgerDateTo, setLedgerDateTo] = useState('');
  const [exportingPartyId, setExportingPartyId] = useState<number | null>(null);
  const [portalParty, setPortalParty] = useState<Party | null>(null);
  const [portalPin, setPortalPin] = useState('');
  const [portalBusy, setPortalBusy] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);

  const [form, setForm] = useState({
    kind: 'customer' as 'customer' | 'vendor' | 'both',
    name: '',
    companyName: '',
    gstin: '',
    pan: '',
    stateCode: '29',
    gstTreatment: 'regular' as 'regular' | 'unregistered' | 'composition' | 'sez' | 'export',
    billingAddress: '',
    shippingAddress: '',
    email: '',
    phone: '',
    paymentTermsDays: 15,
    openingBalance: 0,
    remindersEnabled: true,
    portalPasscode: '',
  });

  const gstCheck = form.gstin.trim() ? validateGSTIN(form.gstin) : null;

  const handleGstinChange = (val: string) => {
    const upper = val.toUpperCase();
    const res = validateGSTIN(upper);
    setForm((prev) => ({
      ...prev,
      gstin: upper,
      stateCode: res.stateCode || prev.stateCode,
      pan: res.pan || prev.pan,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.gstin.trim() && !gstCheck?.valid) {
      toast.error(gstCheck?.error || 'Invalid GSTIN');
      return;
    }
    if (form.portalPasscode.trim() && form.portalPasscode.trim().length < 4) {
      toast.error('Client portal PIN must be at least 4 characters (or leave blank).');
      return;
    }
    try {
      const resp = await authFetch('/api/parties', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          ...form,
          portalPasscode: form.portalPasscode.trim() || undefined,
        }),
      });
      if (!resp.ok) {
        const d = await resp.json();
        throw new Error(d.error || 'Failed to save party');
      }
      toast.success('Party saved to ledger');
      setModalOpen(false);
      setForm({
        kind: 'customer',
        name: '',
        companyName: '',
        gstin: '',
        pan: '',
        stateCode: '29',
        gstTreatment: 'regular',
        billingAddress: '',
        shippingAddress: '',
        email: '',
        phone: '',
        paymentTermsDays: 15,
        openingBalance: 0,
        remindersEnabled: true,
        portalPasscode: '',
      });
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const filtered = workspace.parties.filter((p) => {
    if (filterKind !== 'all' && p.kind !== filterKind && p.kind !== 'both') return false;
    const q = search.toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.companyName.toLowerCase().includes(q) ||
      p.gstin.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q)
    );
  });

  const getPartyBalance = (party: Party) => {
    const invDue = workspace.invoices
      .filter((i) => i.partyId === party.id && i.status !== 'void' && i.status !== 'draft')
      .reduce((s, i) => s + i.balanceDue, 0);
    return party.openingBalance + invDue;
  };

  const activeLedgerStatement = useMemo(() => {
    if (!ledgerParty) return null;
    return buildPartyLedgerStatement({
      party: ledgerParty,
      invoices: workspace.invoices,
      payments: workspace.payments,
      creditDebitNotes: workspace.creditDebitNotes,
      purchases: workspace.purchases,
      dateFrom: ledgerDateFrom,
      dateTo: ledgerDateTo,
    });
  }, [ledgerParty, workspace.invoices, workspace.payments, workspace.creditDebitNotes, workspace.purchases, ledgerDateFrom, ledgerDateTo]);

  const handleExportLedgerPdf = async (party: Party, dateFrom = '', dateTo = '') => {
    setExportingPartyId(party.id);
    try {
      const statement = buildPartyLedgerStatement({
        party,
        invoices: workspace.invoices,
        payments: workspace.payments,
        creditDebitNotes: workspace.creditDebitNotes,
        purchases: workspace.purchases,
        dateFrom,
        dateTo,
      });
      const filename = await downloadPartyLedgerPdf(workspace.organization, statement);
      toast.success(`Exported ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate ledger PDF');
    } finally {
      setExportingPartyId(null);
    }
  };

  const handleExportLedgerCsv = () => {
    if (!activeLedgerStatement) return;
    const csv = buildPartyLedgerCsv(activeLedgerStatement);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildLedgerFilename(
      activeLedgerStatement.party,
      activeLedgerStatement.dateFrom,
      activeLedgerStatement.dateTo,
      'csv',
    );
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Account ledger CSV downloaded');
  };

  const applyLedgerPreset = (preset: 'all' | 'fy' | '30d') => {
    if (preset === 'all') {
      setLedgerDateFrom('');
      setLedgerDateTo('');
      return;
    }
    if (preset === 'fy') {
      const fy = getCurrentIndianFYRange();
      setLedgerDateFrom(fy.from);
      setLedgerDateTo(fy.to);
      return;
    }
    const today = new Date();
    const past = new Date(today.getTime() - 30 * 86_400_000);
    setLedgerDateFrom(past.toISOString().slice(0, 10));
    setLedgerDateTo(today.toISOString().slice(0, 10));
  };

  const updatePortalSecurity = async (
    partyId: number,
    payload: { portalEnabled?: boolean; passcode?: string | null; regenerateToken?: boolean },
    successMsg: string,
  ) => {
    setPortalBusy(true);
    try {
      const resp = await authFetch(`/api/parties/${partyId}/portal-security`, {
        method: 'PUT',
        orgId: workspace.organization.id,
        body: JSON.stringify(payload),
      });
      const body = (await resp.json()) as Party & { error?: string };
      if (!resp.ok) throw new Error(body.error || 'Could not update portal access');
      toast.success(successMsg);
      setPortalParty(body);
      setPortalPin('');
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setPortalBusy(false);
    }
  };

  const sendPortalInvite = async (partyId: number) => {
    setInviteBusy(true);
    try {
      const resp = await authFetch(`/api/parties/${partyId}/portal-invite`, {
        method: 'POST',
        orgId: workspace.organization.id,
      });
      const body = (await resp.json()) as { error?: string; sentTo?: string; provider?: string };
      if (!resp.ok) throw new Error(body.error || 'Failed to send invite');
      toast.success(`Portal invitation sent to ${body.sentTo} (${body.provider || 'email'})`);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send portal invite');
    } finally {
      setInviteBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['all', 'customer', 'vendor'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setFilterKind(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize whitespace-nowrap transition-colors cursor-pointer ${
                  filterKind === tab
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab === 'all' ? 'All Parties' : `${tab}s`}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search name or GSTIN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
        </div>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Add Customer / Vendor</span>
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No parties match your filter"
          description="Add a customer or vendor with automatic GSTIN checksum verification and state detection."
          actionLabel="Add Party"
          onAction={() => setModalOpen(true)}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-5 py-3 font-medium">Business / Contact</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">GSTIN &amp; State</th>
                  <th className="px-5 py-3 font-medium whitespace-nowrap">Type &amp; Terms</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Receivable / Bal</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {filtered.map((p) => {
                  const st = getStateByCode(p.stateCode);
                  const portalUrl = `${window.location.origin}/?portal=${p.portalToken}`;
                  return (
                    <tr key={p.id} className={TABLE_ROW}>
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {p.companyName || p.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {p.name} · {p.email || p.phone}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="font-mono text-xs text-slate-800 dark:text-slate-200">
                          {p.gstin || 'Unregistered'}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {st ? `${st.code} - ${st.name}` : p.stateCode}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300 capitalize whitespace-nowrap">
                        {p.kind} · {p.gstTreatment} · Net {p.paymentTermsDays}d
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {formatINR(getPartyBalance(p))}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setLedgerParty(p);
                              setLedgerDateFrom('');
                              setLedgerDateTo('');
                            }}
                          >
                            Ledger
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={exportingPartyId === p.id}
                            onClick={() => handleExportLedgerPdf(p)}
                            title="Export Branded Ledger PDF"
                          >
                            <FileDown className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                            <span>{exportingPartyId === p.id ? '...' : 'PDF'}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setPortalParty(p);
                              setPortalPin('');
                            }}
                            title="Configure Customer Portal Access & PIN"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            <span>Portal</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              navigator.clipboard.writeText(portalUrl);
                              toast.success('Customer portal link copied');
                            }}
                            title="Copy Customer Portal Link"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <a
                            href={`/?portal=${p.portalToken}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center rounded-lg px-2 text-xs text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                            title="Open Customer Portal"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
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

      {/* Add Party Modal */}
      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Add Customer / Vendor" maxWidth="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Party Type</label>
              <Select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as 'customer' | 'vendor' })}
                className="mt-1"
              >
                <option value="customer">Customer</option>
                <option value="vendor">Vendor</option>
                <option value="both">Both</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Contact Name</label>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Company / Trade Name</label>
              <Input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className="mt-1" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">GSTIN (15 chars)</label>
              <Input
                value={form.gstin}
                maxLength={15}
                placeholder="29AABCS1429B1Z5"
                onChange={(e) => handleGstinChange(e.target.value)}
                className="mt-1 font-mono uppercase"
              />
              {gstCheck && (
                <div className={`mt-1 flex items-center gap-1 text-[11px] ${gstCheck.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {gstCheck.valid ? <CheckCircle2 className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
                  <span>{gstCheck.valid ? `Valid · ${gstCheck.stateName}` : gstCheck.error}</span>
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">PAN</label>
              <Input value={form.pan} maxLength={10} onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })} className="mt-1 font-mono uppercase" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">State / Place of Supply</label>
              <Select value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value })} className="mt-1">
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">GST Treatment</label>
              <Select
                value={form.gstTreatment}
                onChange={(e) => setForm({ ...form, gstTreatment: e.target.value as 'regular' })}
                className="mt-1"
              >
                <option value="regular">Registered Business (Regular)</option>
                <option value="unregistered">Unregistered / Consumer</option>
                <option value="composition">Composition Scheme</option>
                <option value="sez">SEZ Unit / Developer</option>
                <option value="export">Overseas Export</option>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Email</label>
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Phone</label>
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Billing Address</label>
              <Textarea value={form.billingAddress} onChange={(e) => setForm({ ...form, billingAddress: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Shipping Address</label>
              <Textarea value={form.shippingAddress} onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })} className="mt-1" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Payment Terms (Days)</label>
              <Input type="number" value={form.paymentTermsDays} onChange={(e) => setForm({ ...form, paymentTermsDays: Number(e.target.value) })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Opening Balance (INR)</label>
              <Input type="number" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: Number(e.target.value) })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Client Portal PIN (Optional)</label>
              <Input
                type="password"
                value={form.portalPasscode}
                onChange={(e) => setForm({ ...form, portalPasscode: e.target.value })}
                placeholder="Min 4 chars for login"
                className="mt-1"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.remindersEnabled}
                onChange={(e) => setForm({ ...form, remindersEnabled: e.target.checked })}
                className={CHECKBOX_CLASS}
              />
              <span>Enable automated due/overdue email reminders</span>
            </label>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit">Save Party</Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Party Statement & Ledger Modal */}
      <Modal
        open={Boolean(ledgerParty)}
        onOpenChange={(o) => !o && setLedgerParty(null)}
        title={`Account Statement — ${ledgerParty?.companyName || ledgerParty?.name || ''}`}
        description="Chronological party ledger with invoices, credit/debit notes, payments, and running balance."
        maxWidth="max-w-4xl"
      >
        {ledgerParty && activeLedgerStatement && (
          <div className="space-y-4">
            {/* Organizational Branding Preview Strip */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60"
              style={{ borderTopWidth: '3px', borderTopColor: workspace.organization.brandColor || '#4f46e5' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                {workspace.organization.logoUrl ? (
                  <img
                    src={workspace.organization.logoUrl}
                    alt={workspace.organization.name}
                    className="h-10 w-10 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                  />
                ) : (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                    style={{ backgroundColor: workspace.organization.brandColor || '#4f46e5' }}
                  >
                    {(workspace.organization.legalName || workspace.organization.name || 'VF')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0] || '')
                      .join('')
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {workspace.organization.legalName || workspace.organization.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    GSTIN: <span className="font-mono font-medium text-slate-700 dark:text-slate-300">{workspace.organization.gstin || 'Not Set'}</span>
                    {' · '}Statement For: <span className="font-medium text-slate-700 dark:text-slate-300">{ledgerParty.companyName || ledgerParty.name}</span>
                    {ledgerParty.gstin ? ` (${ledgerParty.gstin})` : ''}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <Button size="sm" variant="outline" onClick={handleExportLedgerCsv}>
                  <Download className="h-3.5 w-3.5" />
                  <span>CSV</span>
                </Button>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </Button>
                <Button
                  size="sm"
                  disabled={exportingPartyId === ledgerParty.id}
                  onClick={() => handleExportLedgerPdf(ledgerParty, ledgerDateFrom, ledgerDateTo)}
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>{exportingPartyId === ledgerParty.id ? 'Generating PDF...' : 'Export Branded PDF'}</span>
                </Button>
              </div>
            </div>

            {/* Period Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => applyLedgerPreset('all')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                    !ledgerDateFrom && !ledgerDateTo
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  All Dates
                </button>
                <button
                  type="button"
                  onClick={() => applyLedgerPreset('fy')}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:text-white"
                >
                  This FY
                </button>
                <button
                  type="button"
                  onClick={() => applyLedgerPreset('30d')}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer dark:text-slate-400 dark:hover:text-white"
                >
                  Last 30d
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <label className="flex items-center gap-1.5">
                  <span>From</span>
                  <Input
                    type="date"
                    value={ledgerDateFrom}
                    onChange={(e) => setLedgerDateFrom(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>To</span>
                  <Input
                    type="date"
                    value={ledgerDateTo}
                    onChange={(e) => setLedgerDateTo(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                </label>
              </div>
            </div>

            {/* Summary KPI Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Opening Balance</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatINR(Math.abs(activeLedgerStatement.openingBalance))}{' '}
                  <span className="text-[10px] font-normal text-slate-500">
                    {activeLedgerStatement.openingBalance >= 0 ? 'Dr' : 'Cr'}
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Debits (Billed)</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatINR(activeLedgerStatement.totalDebits)}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Credits (Settled)</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatINR(activeLedgerStatement.totalCredits)}
                </div>
              </div>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                <div className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">Closing Balance</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums text-indigo-900 dark:text-indigo-100">
                  {formatINR(Math.abs(activeLedgerStatement.closingBalance))}{' '}
                  <span className="text-[10px] font-semibold">
                    {activeLedgerStatement.closingBalance > 0
                      ? 'Dr'
                      : activeLedgerStatement.closingBalance < 0
                        ? 'Cr'
                        : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Overdue Aging Summary Bar (if open invoices exist) */}
            {activeLedgerStatement.aging.current + activeLedgerStatement.aging.totalOverdue > 0 && (
              <div className="grid grid-cols-5 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/60 py-2 text-center dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/40">
                {[
                  { label: 'Current', val: activeLedgerStatement.aging.current, alert: false },
                  { label: '1–30d', val: activeLedgerStatement.aging.days1to30, alert: activeLedgerStatement.aging.days1to30 > 0 },
                  { label: '31–60d', val: activeLedgerStatement.aging.days31to60, alert: activeLedgerStatement.aging.days31to60 > 0 },
                  { label: '61–90d', val: activeLedgerStatement.aging.days61to90, alert: activeLedgerStatement.aging.days61to90 > 0 },
                  { label: '90+d', val: activeLedgerStatement.aging.days90Plus, alert: activeLedgerStatement.aging.days90Plus > 0 },
                ].map((b) => (
                  <div key={b.label} className="px-2">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{b.label}</div>
                    <div className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${b.alert ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-200'}`}>
                      {formatINR(b.val)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Ledger Table */}
            <div className="max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900">
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Date</th>
                    <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Type</th>
                    <th className="px-3.5 py-2.5 font-medium">Particulars</th>
                    <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Reference</th>
                    <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">Debit</th>
                    <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">Credit</th>
                    <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">Running Bal</th>
                  </tr>
                </thead>
                <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                  {activeLedgerStatement.rows.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.type === 'opening'
                          ? 'bg-slate-50/80 font-semibold dark:bg-slate-900/70'
                          : TABLE_ROW
                      }
                    >
                      <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.date === '—' ? '—' : formatLedgerDate(row.date)}
                      </td>
                      <td className="px-3.5 py-2.5 font-sans text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {row.typeLabel}
                      </td>
                      <td className="px-3.5 py-2.5 font-sans text-slate-900 dark:text-slate-100">
                        {row.particulars}
                      </td>
                      <td className="px-3.5 py-2.5 font-sans text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {row.reference || '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        {row.debit > 0 ? formatINR(row.debit) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                        {row.credit > 0 ? formatINR(row.credit) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatINR(Math.abs(row.balance))}{' '}
                        <span className="text-[10px] font-normal text-slate-500">
                          {row.balance > 0 ? 'Dr' : row.balance < 0 ? 'Cr' : ''}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {activeLedgerStatement.entryCount === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center font-sans text-slate-500 dark:text-slate-400">
                        No transactions recorded in this date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Customer Portal Access & Security Modal */}
      <Modal
        open={Boolean(portalParty)}
        onOpenChange={(o) => !o && setPortalParty(null)}
        title={`Customer Portal Access — ${portalParty?.companyName || portalParty?.name || ''}`}
        description="Control secure self-service portal access, PIN protection, and shareable client links."
        maxWidth="max-w-lg"
      >
        {portalParty && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-slate-200 p-4 dark:border-slate-800">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Self-Service Portal Status
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {portalParty.portalEnabled !== false
                    ? 'Active — client can view invoices, quotes, payments, and statements.'
                    : 'Disabled — all portal requests return an access disabled error.'}
                </div>
              </div>
              <Button
                size="sm"
                variant={portalParty.portalEnabled !== false ? 'outline' : 'primary'}
                disabled={portalBusy}
                onClick={() =>
                  updatePortalSecurity(
                    portalParty.id,
                    { portalEnabled: portalParty.portalEnabled === false },
                    portalParty.portalEnabled !== false ? 'Portal disabled' : 'Portal enabled',
                  )
                }
              >
                {portalParty.portalEnabled !== false ? 'Disable Portal' : 'Enable Portal'}
              </Button>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <KeyRound className="h-4 w-4 text-indigo-600" />
                  <span>Client Passcode / PIN Protection</span>
                </div>
                <span className="text-xs font-medium text-slate-500">
                  {portalParty.hasPortalPasscode ? 'PIN Active' : 'No PIN Set'}
                </span>
              </div>
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={portalPin}
                  onChange={(e) => setPortalPin(e.target.value)}
                  placeholder="Enter new PIN (min 4 chars)"
                  className="h-8 text-xs"
                />
                <Button
                  size="sm"
                  disabled={portalBusy || portalPin.trim().length < 4}
                  onClick={() =>
                    updatePortalSecurity(portalParty.id, { passcode: portalPin.trim() }, 'Portal PIN updated')
                  }
                >
                  {portalParty.hasPortalPasscode ? 'Update PIN' : 'Set PIN'}
                </Button>
                {portalParty.hasPortalPasscode && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={portalBusy}
                    onClick={() => updatePortalSecurity(portalParty.id, { passcode: '' }, 'Portal PIN removed')}
                  >
                    Remove PIN
                  </Button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-slate-500">Client Login Portal (Email / GSTIN + PIN)</div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Sign-in ID:{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {portalParty.email || portalParty.gstin || 'Add email or GSTIN to enable sign-in'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`${window.location.origin}/?client=1`);
                      toast.success('Client login URL copied');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Login URL</span>
                  </Button>
                  <Button
                    size="sm"
                    disabled={inviteBusy || !portalParty.email || portalParty.portalEnabled === false}
                    onClick={() => sendPortalInvite(portalParty.id)}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>{inviteBusy ? 'Sending...' : 'Send Invite Email'}</span>
                  </Button>
                </div>
              </div>
              {!portalParty.hasPortalPasscode && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Set a Client PIN above so this customer can sign in via the Client Portal login screen.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500">Direct Shareable Portal Link</div>
              <div className="font-mono text-xs text-indigo-600 dark:text-indigo-400 break-all">
                {`${window.location.origin}/?portal=${portalParty.portalToken}`}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={portalBusy}
                  onClick={() =>
                    updatePortalSecurity(
                      portalParty.id,
                      { regenerateToken: true },
                      'Portal URL rotated — old link invalidated',
                    )
                  }
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Rotate Link</span>
                </Button>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard.writeText(`${window.location.origin}/?portal=${portalParty.portalToken}`);
                      toast.success('Portal link copied');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Link</span>
                  </Button>
                  <a
                    href={`/?portal=${portalParty.portalToken}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Portal</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
