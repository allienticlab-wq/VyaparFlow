import {
  Copy,
  CreditCard,
  Download,
  FilePlus2,
  Mail,
  Search,
  Share2,
  Trash2,
  Truck,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { exportToCsv } from '../lib/export-utils.ts';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import type { InvoiceRecord, NavView, WorkspaceData } from '../types/app.ts';
import { NicEwayBillModal } from './NicEwayBillModal.tsx';
import { PaymentSdkCheckoutModal, type PaymentSdkSession } from './PaymentSdkCheckoutModal.tsx';
import { ShareModal } from './ShareModal.tsx';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  EmptyState,
  Input,
  StatusLabel,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

export const InvoicesView: React.FC<{
  workspace: WorkspaceData;
  onNavigate: (view: NavView, invoiceId?: number, cloneFrom?: InvoiceRecord) => void;
  onRefresh: () => void;
}> = ({ workspace, onNavigate, onRefresh }) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [shareInvoice, setShareInvoice] = useState<InvoiceRecord | null>(null);
  const [ewbInvoice, setEwbInvoice] = useState<InvoiceRecord | null>(null);
  const [sdkModalOpen, setSdkModalOpen] = useState(false);
  const [sdkSession, setSdkSession] = useState<PaymentSdkSession | null>(null);
  const [sdkInvoiceId, setSdkInvoiceId] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const handleQuickCollect = async (inv: InvoiceRecord) => {
    try {
      const provider = workspace.integrations?.payuEnabled === false && workspace.integrations?.zohoEnabled
        ? 'zoho_payments'
        : 'payu';
      const resp = await authFetch('/api/payments/sdk/initiate', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ invoiceId: inv.id, provider }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not start payment checkout');
      setSdkSession(data as PaymentSdkSession);
      setSdkInvoiceId(inv.id);
      setSdkModalOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment checkout error');
    }
  };

  const filtered = workspace.invoices.filter((inv) => {
    if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
    const party = workspace.parties.find((p) => p.id === inv.partyId);
    const q = search.toLowerCase();
    if (!q) return true;
    return (
      inv.invoiceNumber.toLowerCase().includes(q) ||
      (party?.companyName || party?.name || '').toLowerCase().includes(q) ||
      (party?.gstin || '').toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulk = async (action: 'send_reminders' | 'mark_sent' | 'void') => {
    if (selectedIds.length === 0) return;
    try {
      const resp = await authFetch('/api/invoices/bulk', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ ids: selectedIds, action }),
      });
      if (!resp.ok) throw new Error('Bulk action failed');
      const d = await resp.json();
      toast.success(
        action === 'send_reminders'
          ? `Sent payment reminder emails for ${d.affected} invoice(s)`
          : `Updated ${d.affected} invoice(s)`,
      );
      setSelectedIds([]);
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk action error');
    }
  };

  const unpaidIds = workspace.invoices
    .filter((i) => i.status !== 'void' && i.status !== 'draft' && i.balanceDue > 0)
    .map((i) => i.id);

  const handleExportSelectedCsv = () => {
    const rows = workspace.invoices.filter((i) => selectedIds.includes(i.id));
    if (rows.length === 0) return;
    exportToCsv(
      `selected_invoices_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Invoice #', 'Customer', 'GSTIN', 'Issue Date', 'Due Date', 'Status', 'Total', 'Balance Due'],
      rows.map((inv) => {
        const party = workspace.parties.find((p) => p.id === inv.partyId);
        return [
          inv.invoiceNumber,
          party?.companyName || party?.name || 'Customer',
          party?.gstin || 'B2C',
          inv.issueDate,
          inv.dueDate,
          inv.status,
          inv.grandTotal,
          inv.balanceDue,
        ];
      }),
    );
    toast.success(`Exported ${rows.length} selected invoice(s) to CSV`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['all', 'draft', 'sent', 'viewed', 'partial', 'paid', 'overdue', 'void'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => {
                  setStatusFilter(tab);
                  setPage(1);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search # or customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unpaidIds.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedIds(unpaidIds);
                toast.info(`Selected ${unpaidIds.length} unpaid invoice(s) — click Send Reminders below.`);
              }}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Select Unpaid ({unpaidIds.length})</span>
            </Button>
          )}
          <Button size="sm" onClick={() => onNavigate('invoice-editor')}>
            <FilePlus2 className="h-4 w-4" />
            <span>New GST Invoice</span>
          </Button>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs dark:border-indigo-900 dark:bg-indigo-950/40">
          <span className="font-medium text-indigo-900 dark:text-indigo-200">
            {selectedIds.length} invoice(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => handleBulk('send_reminders')}>
              <Mail className="h-3.5 w-3.5" />
              <span>Send Reminders</span>
            </Button>
            <Button size="sm" variant="outline" onClick={handleExportSelectedCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleBulk('mark_sent')}>
              Mark Finalized
            </Button>
            <Button size="sm" variant="danger" onClick={() => handleBulk('void')}>
              <Trash2 className="h-3.5 w-3.5" />
              <span>Void</span>
            </Button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="No invoices found"
          description="Create your first GST-compliant invoice with live preview and instant UPI QR."
          actionLabel="Create Invoice"
          onAction={() => onNavigate('invoice-editor')}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      className={CHECKBOX_CLASS}
                      checked={selectedIds.length === paginated.length && paginated.length > 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? paginated.map((i) => i.id) : [])
                      }
                    />
                  </th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Invoice #</th>
                  <th className="px-4 py-3 font-medium">Customer &amp; GSTIN</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Dates</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Balance</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {paginated.map((inv) => {
                  const party = workspace.parties.find((p) => p.id === inv.partyId);
                  return (
                    <tr key={inv.id} className={TABLE_ROW}>
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          className={CHECKBOX_CLASS}
                          checked={selectedIds.includes(inv.id)}
                          onChange={() => toggleSelect(inv.id)}
                          aria-label={`Select ${inv.invoiceNumber}`}
                        />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          onClick={() => onNavigate('invoice-editor', inv.id)}
                          className="font-mono text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                        >
                          {inv.invoiceNumber}
                        </button>
                        {inv.eInvoice?.status === 'generated' && (
                          <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">IRN Active</div>
                        )}
                        {inv.eWayBill?.ewbNo && inv.eWayBill.status !== 'cancelled' && (
                          <div className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                            EWB {inv.eWayBill.ewbNo}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {party?.companyName || party?.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {party?.gstin || 'B2C'} · POS {inv.placeOfSupplyCode}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <div>{inv.issueDate}</div>
                        <div className="text-[11px]">Due {inv.dueDate}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusLabel status={inv.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(inv.grandTotal, inv.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatINR(inv.balanceDue, inv.currency)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 whitespace-nowrap">
                          {inv.status !== 'void' && inv.status !== 'draft' && inv.balanceDue > 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleQuickCollect(inv)}
                              title="Collect Online Payment"
                            >
                              <CreditCard className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            </Button>
                          )}
                          {inv.isFinalized && inv.status !== 'void' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEwbInvoice(inv)}
                              title={
                                inv.eWayBill?.ewbNo && inv.eWayBill.status !== 'cancelled'
                                  ? `NIC E-Way Bill (${inv.eWayBill.ewbNo})`
                                  : 'Generate NIC E-Way Bill'
                              }
                            >
                              <Truck
                                className={`h-3.5 w-3.5 ${
                                  inv.eWayBill?.ewbNo && inv.eWayBill.status !== 'cancelled'
                                    ? 'text-indigo-600 dark:text-indigo-400'
                                    : ''
                                }`}
                              />
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setShareInvoice(inv)}
                            title="Share Invoice / WhatsApp / Email"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onNavigate('invoice-editor', undefined, inv)}
                            title="Clone Invoice"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => onNavigate('invoice-editor', inv.id)}>
                            {inv.isFinalized ? 'View' : 'Edit'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span className="tabular-nums">
                Page {page} of {totalPages} ({filtered.length} invoices)
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {shareInvoice && (
        <ShareModal
          open={Boolean(shareInvoice)}
          onOpenChange={(o) => !o && setShareInvoice(null)}
          workspace={workspace}
          docType="invoice"
          docId={shareInvoice.id}
          docNumber={shareInvoice.invoiceNumber}
          partyId={shareInvoice.partyId}
          amount={shareInvoice.balanceDue > 0 ? shareInvoice.balanceDue : shareInvoice.grandTotal}
          dueDate={shareInvoice.dueDate}
          onRefresh={onRefresh}
        />
      )}

      {ewbInvoice && (
        <NicEwayBillModal
          open={Boolean(ewbInvoice)}
          onOpenChange={(o) => !o && setEwbInvoice(null)}
          org={workspace.organization}
          invoice={ewbInvoice}
          party={workspace.parties.find((p) => p.id === ewbInvoice.partyId)}
          onSuccess={onRefresh}
        />
      )}

      <PaymentSdkCheckoutModal
        open={sdkModalOpen}
        onOpenChange={setSdkModalOpen}
        session={sdkSession}
        orgId={workspace.organization.id}
        invoiceId={sdkInvoiceId}
        onSuccess={onRefresh}
      />
    </div>
  );
};
