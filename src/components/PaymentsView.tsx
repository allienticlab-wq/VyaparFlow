import { Copy, Landmark, Link2, Palette, Plus, QrCode, RotateCcw } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { useUpiQrStyle } from '../lib/upi-qr-style.ts';
import { buildUpiUri, formatINR } from '../shared/gst.ts';
import type { WorkspaceData } from '../types/app.ts';
import { PaymentSdkCheckoutModal, type PaymentSdkSession } from './PaymentSdkCheckoutModal.tsx';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { UpiQrCustomizerModal } from './UpiQrCustomizerModal.tsx';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  Input,
  Modal,
  Select,
  StatusLabel,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

export const PaymentsView: React.FC<{
  workspace: WorkspaceData;
  isPlatformAdmin?: boolean;
  onNavigateSettings?: () => void;
  onRefresh: () => void;
}> = ({ workspace, isPlatformAdmin = false, onNavigateSettings, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const qrStyle = useUpiQrStyle(workspace.organization.id);
  const [upiPreviewInvId, setUpiPreviewInvId] = useState<number>(
    workspace.invoices.find((i) => i.balanceDue > 0)?.id ?? workspace.invoices[0]?.id ?? 0,
  );

  const openInvoices = workspace.invoices.filter((i) => i.balanceDue > 0 && i.status !== 'void');

  const [form, setForm] = useState({
    partyId: workspace.parties[0]?.id ?? 0,
    invoiceId: openInvoices[0]?.id ?? 0,
    paymentDate: new Date().toISOString().slice(0, 10),
    amount: openInvoices[0]?.balanceDue ?? 5000,
    mode: 'upi',
    isSplit: false,
    splitUpi: 0,
    splitCash: 0,
    splitCard: 0,
    tdsDeducted: 0,
    reference: '',
  });

  const [linkForm, setLinkForm] = useState({
    invoiceId: openInvoices[0]?.id ?? 0,
    provider: 'upi' as 'payu' | 'zoho_payments' | 'payglocal' | 'upi',
  });
  const [sdkModalOpen, setSdkModalOpen] = useState(false);
  const [sdkSession, setSdkSession] = useState<PaymentSdkSession | null>(null);
  const [sdkInvoiceId, setSdkInvoiceId] = useState<number>(0);
  const [initiatingSdk, setInitiatingSdk] = useState(false);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalAmount = form.isSplit
      ? form.splitUpi + form.splitCash + form.splitCard
      : form.amount;
    const splitBreakdown = form.isSplit
      ? [
          ...(form.splitUpi > 0 ? [{ mode: 'upi', amount: form.splitUpi }] : []),
          ...(form.splitCash > 0 ? [{ mode: 'cash', amount: form.splitCash }] : []),
          ...(form.splitCard > 0 ? [{ mode: 'card', amount: form.splitCard }] : []),
        ]
      : [];

    const resp = await authFetch('/api/payments', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        partyId: form.partyId,
        invoiceId: form.invoiceId || null,
        paymentDate: form.paymentDate,
        amount: totalAmount,
        mode: form.isSplit ? 'split' : form.mode,
        splitBreakdown,
        tdsDeducted: form.tdsDeducted,
        reference: form.reference,
      }),
    });
    if (!resp.ok) {
      toast.error('Failed to record payment');
      return;
    }
    toast.success('Payment recorded & invoice reconciled');
    setModalOpen(false);
    onRefresh();
  };

  const handleRefund = async (paymentId: number) => {
    const resp = await authFetch(`/api/payments/${paymentId}/refund`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Refund failed');
      return;
    }
    toast.success('Payment marked refunded and invoice balance restored');
    onRefresh();
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/payment-links', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(linkForm),
    });
    if (!resp.ok) {
      toast.error('Failed to generate payment link');
      return;
    }
    toast.success('Payment gateway link created');
    setLinkModalOpen(false);
    onRefresh();
  };

  const handleLaunchSdk = async (invoiceId: number, provider: 'payu' | 'zoho_payments' | 'payglocal') => {
    if (!invoiceId) {
      toast.error('Please select an open invoice first');
      return;
    }
    setInitiatingSdk(true);
    try {
      const resp = await authFetch('/api/payments/sdk/initiate', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ invoiceId, provider }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to start payment session');
      }
      setSdkSession(data as PaymentSdkSession);
      setSdkInvoiceId(invoiceId);
      setSdkModalOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment SDK initialization error');
    } finally {
      setInitiatingSdk(false);
    }
  };

  const upiInv = workspace.invoices.find((i) => i.id === upiPreviewInvId);
  const upiAmount = upiInv ? (upiInv.balanceDue > 0 ? upiInv.balanceDue : upiInv.grandTotal) : 1000;
  const upiUri = buildUpiUri({
    vpa: workspace.organization.upiVpa,
    payeeName: workspace.organization.upiPayeeName || workspace.organization.name,
    amount: upiAmount,
    invoiceNumber: upiInv?.invoiceNumber || 'ADVANCE',
    includeAmount: qrStyle.showAmount,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {isPlatformAdmin
            ? 'Collect payments via PayU India SDK, Zoho Payments SDK, Bank Transfer, pre-filled UPI QR, or manual receipts.'
            : 'Collect payments from your customers directly into your Bank Account or via customizable UPI QR and manual receipts.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setLinkModalOpen(true)}>
            <Link2 className="h-4 w-4" />
            <span>Create Payment Link</span>
          </Button>
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Record Payment</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Payments Ledger */}
        <Card className="lg:col-span-8 overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5 font-display text-sm font-semibold dark:border-slate-800">
            Payments &amp; Receipts
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Receipt #</th>
                  <th className="px-4 py-3 font-medium">Party</th>
                  <th className="px-4 py-3 font-medium">Mode &amp; Ref</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Amount</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {workspace.payments.map((p) => {
                  const party = workspace.parties.find((x) => x.id === p.partyId);
                  return (
                    <tr key={p.id} className={TABLE_ROW}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        {p.paymentNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {party?.companyName || party?.name}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          {p.paymentDate}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="uppercase font-medium text-slate-700 dark:text-slate-200">{p.mode}</div>
                        <div className="font-mono text-slate-500 dark:text-slate-400">{p.reference || '—'}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap"><StatusLabel status={p.status} /></td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <div>{formatINR(p.amount)}</div>
                        {p.excessAmount > 0 && (
                          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            Advance: {formatINR(p.excessAmount)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {p.status === 'completed' && (
                          <Button size="sm" variant="ghost" onClick={() => handleRefund(p.id)}>
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Refund</span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {workspace.payments.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      No payments recorded yet. Use &ldquo;Record Payment&rdquo; or share a UPI / payment link to collect.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Pre-filled UPI QR Collector + Payment Links */}
        <div className="lg:col-span-4 space-y-4">
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 font-display text-sm font-semibold">
                <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Instant UPI QR Collector</span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setQrModalOpen(true)} className="h-7 px-2 text-xs">
                <Palette className="h-3.5 w-3.5" />
                <span>Customize</span>
              </Button>
            </div>
            <Select
              value={upiPreviewInvId}
              onChange={(e) => setUpiPreviewInvId(Number(e.target.value))}
              className="h-9 text-xs mb-4"
            >
              {workspace.invoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber} — {formatINR(i.balanceDue > 0 ? i.balanceDue : i.grandTotal)}
                </option>
              ))}
            </Select>
            <div className="flex flex-col items-center text-center">
              <QrCodeCanvas
                value={upiUri}
                size={160}
                darkColor={qrStyle.fgColor}
                lightColor={qrStyle.bgColor}
                margin={qrStyle.margin}
                errorCorrectionLevel={qrStyle.errorCorrection}
                alt="Pre-filled UPI QR"
              />
              <div className="mt-3 font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-white">
                {formatINR(upiAmount)}
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {workspace.organization.upiVpa || 'No UPI ID configured yet'}
              </div>
              {!workspace.organization.upiVpa && onNavigateSettings && (
                <button
                  type="button"
                  onClick={onNavigateSettings}
                  className="mt-2 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Add UPI ID in Org Settings
                </button>
              )}
              {isPlatformAdmin && upiInv && upiInv.balanceDue > 0 && (
                <div className="mt-4 grid w-full grid-cols-1 sm:grid-cols-3 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={initiatingSdk}
                    onClick={() => handleLaunchSdk(upiInv.id, 'payu')}
                  >
                    PayU
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={initiatingSdk}
                    onClick={() => handleLaunchSdk(upiInv.id, 'zoho_payments')}
                  >
                    Zoho Payments
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={initiatingSdk}
                    onClick={() => handleLaunchSdk(upiInv.id, 'payglocal')}
                  >
                    PayGlocal
                  </Button>
                </div>
              )}
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-semibold">
                <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Direct Bank Transfer Details</span>
              </div>
              {onNavigateSettings && (
                <Button size="sm" variant="ghost" onClick={onNavigateSettings} className="h-7 px-2 text-xs">
                  Edit
                </Button>
              )}
            </div>
            {workspace.organization.bankDetails?.accountNo ? (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Bank</span>
                  <span className="font-medium text-slate-900 dark:text-white text-right">
                    {workspace.organization.bankDetails.bankName || '—'}
                    {workspace.organization.bankDetails.branch ? ` (${workspace.organization.bankDetails.branch})` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Account No.</span>
                  <span className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-white">
                    <span>{workspace.organization.bankDetails.accountNo}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(workspace.organization.bankDetails.accountNo);
                        toast.success('Account number copied');
                      }}
                      className="text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 cursor-pointer"
                      title="Copy Account Number"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">IFSC</span>
                  <span className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-white">
                    <span>{workspace.organization.bankDetails.ifsc || '—'}</span>
                    {workspace.organization.bankDetails.ifsc && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(workspace.organization.bankDetails.ifsc);
                          toast.success('IFSC code copied');
                        }}
                        className="text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 cursor-pointer"
                        title="Copy IFSC Code"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Beneficiary</span>
                  <span className="font-medium text-slate-900 dark:text-white text-right">
                    {workspace.organization.upiPayeeName || workspace.organization.legalName || workspace.organization.name}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add your bank account number and IFSC so customers can pay via NEFT / RTGS / IMPS directly from invoices.
                </p>
                {onNavigateSettings && (
                  <Button size="sm" variant="outline" className="w-full" onClick={onNavigateSettings}>
                    Add Bank Details in Settings
                  </Button>
                )}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="font-display text-sm font-semibold">Active Payment Links</div>
            {workspace.paymentLinks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No active gateway links yet. Create one to share online checkout links.
              </p>
            ) : (
              workspace.paymentLinks.map((pl) => {
                const inv = workspace.invoices.find((i) => i.id === pl.invoiceId);
                const shareToken = workspace.shareLinks.find((s) => s.docType === 'invoice' && s.docId === pl.invoiceId && !s.revoked)?.token;
                return (
                  <div key={pl.id} className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs last:border-0 dark:border-slate-800">
                    <div>
                      <div className="font-mono font-semibold uppercase text-slate-800 dark:text-slate-200">
                        {pl.provider} · {inv?.invoiceNumber}
                      </div>
                      <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{formatINR(pl.amount)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusLabel status={pl.status} />
                      {shareToken && (
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(`${window.location.origin}/?share=${shareToken}`);
                            toast.success('Payment checkout link copied');
                          }}
                          className="p-1 text-indigo-600 hover:bg-indigo-50 rounded dark:text-indigo-400 dark:hover:bg-indigo-950/40 cursor-pointer"
                          title="Copy Pay Link"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </Card>
        </div>
      </div>

      {/* Record Payment Modal */}
      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Record Customer Payment">
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Customer</label>
              <Select value={form.partyId} onChange={(e) => setForm({ ...form, partyId: Number(e.target.value) })} className="mt-1">
                {workspace.parties.filter((p) => p.kind !== 'vendor').map((p) => (
                  <option key={p.id} value={p.id}>{p.companyName || p.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Apply to Invoice (optional)</label>
              <Select
                value={form.invoiceId}
                onChange={(e) => {
                  const invId = Number(e.target.value);
                  const inv = workspace.invoices.find((i) => i.id === invId);
                  setForm({
                    ...form,
                    invoiceId: invId,
                    partyId: inv ? inv.partyId : form.partyId,
                    amount: inv ? inv.balanceDue : form.amount,
                  });
                }}
                className="mt-1"
              >
                <option value={0}>Advance / On-Account Payment</option>
                {openInvoices.map((i) => (
                  <option key={i.id} value={i.id}>{i.invoiceNumber} (Due: {formatINR(i.balanceDue)})</option>
                ))}
              </Select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" className={CHECKBOX_CLASS} checked={form.isSplit} onChange={(e) => setForm({ ...form, isSplit: e.target.checked })} />
            <span>Split Payment (Cash + UPI + Card)</span>
          </label>

          {!form.isSplit ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Amount (₹)</label>
                <Input type="number" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="mt-1 font-mono" />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Mode</label>
                <Select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })} className="mt-1">
                  <option value="upi">UPI</option>
                  {isPlatformAdmin && <option value="payu">PayU India</option>}
                  {isPlatformAdmin && <option value="zoho_payments">Zoho Payments</option>}
                  {isPlatformAdmin && <option value="payglocal">PayGlocal</option>}
                  <option value="bank_transfer">NEFT / RTGS / IMPS</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="cheque">Cheque</option>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">TDS Deducted</label>
                <Input type="number" min={0} value={form.tdsDeducted} onChange={(e) => setForm({ ...form, tdsDeducted: Number(e.target.value) })} className="mt-1 font-mono" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">UPI (₹)</label>
                <Input type="number" min={0} value={form.splitUpi} onChange={(e) => setForm({ ...form, splitUpi: Number(e.target.value) })} className="mt-1 font-mono" />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Cash (₹)</label>
                <Input type="number" min={0} value={form.splitCash} onChange={(e) => setForm({ ...form, splitCash: Number(e.target.value) })} className="mt-1 font-mono" />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Card (₹)</label>
                <Input type="number" min={0} value={form.splitCard} onChange={(e) => setForm({ ...form, splitCard: Number(e.target.value) })} className="mt-1 font-mono" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Payment Date</label>
              <Input type="date" value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">UTR / Reference</label>
              <Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="UPI/432198..." className="mt-1 font-mono" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save &amp; Reconcile</Button>
          </div>
        </form>
      </Modal>

      {/* Create Payment Link Modal */}
      <Modal open={linkModalOpen} onOpenChange={setLinkModalOpen} title="Generate Online Payment Link">
        <form onSubmit={handleCreateLink} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Invoice</label>
            <Select value={linkForm.invoiceId} onChange={(e) => setLinkForm({ ...linkForm, invoiceId: Number(e.target.value) })} className="mt-1">
              {openInvoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} — {formatINR(i.balanceDue)}</option>)}
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Gateway Provider</label>
            <Select
              value={linkForm.provider}
              onChange={(e) => setLinkForm({ ...linkForm, provider: e.target.value as 'payu' | 'zoho_payments' | 'payglocal' | 'upi' })}
              className="mt-1"
            >
              <option value="upi">Direct UPI QR / Intent</option>
              {isPlatformAdmin && <option value="payu">PayU India SDK (UPI / Cards / Netbanking)</option>}
              {isPlatformAdmin && <option value="zoho_payments">Zoho Payments SDK</option>}
              {isPlatformAdmin && <option value="payglocal">PayGlocal PayCollect</option>}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setLinkModalOpen(false)}>Cancel</Button>
            <Button type="submit">Generate Link</Button>
          </div>
        </form>
      </Modal>

      <PaymentSdkCheckoutModal
        open={sdkModalOpen}
        onOpenChange={setSdkModalOpen}
        session={sdkSession}
        orgId={workspace.organization.id}
        invoiceId={sdkInvoiceId}
        onSuccess={onRefresh}
      />

      <UpiQrCustomizerModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        org={workspace.organization}
        previewInvoiceNumber={upiInv?.invoiceNumber || 'ADVANCE'}
        previewAmount={upiAmount}
        onSaved={onRefresh}
      />
    </div>
  );
};
