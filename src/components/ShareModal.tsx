import {
  Copy,
  Download,
  ExternalLink,
  Link2,
  Mail,
  MessageCircle,
  Printer,
  QrCode,
  Share2,
  ShieldOff,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { downloadInvoicePdf, invoiceRecordToPreviewDoc } from '../lib/invoice-pdf.ts';
import { loadInvoiceStyle } from '../lib/invoice-style.ts';
import { formatINR } from '../shared/gst.ts';
import { interpolateEmailTemplate } from '../shared/scheduler-utils.ts';
import {
  buildWhatsAppHref,
  buildWhatsAppInvoiceMessage,
  ensureLiveShareUrl,
  getDaysOverdue,
} from '../lib/whatsapp-share.ts';
import type { WorkspaceData } from '../types/app.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, Input, Modal, Select, Textarea } from './ui/primitives.tsx';

export const ShareModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: WorkspaceData;
  docType: 'invoice' | 'quote' | 'credit_note' | 'receipt' | 'statement';
  docId: number;
  docNumber: string;
  partyId?: number;
  amount: number;
  dueDate?: string;
  onRefresh: () => void;
}> = ({
  open,
  onOpenChange,
  workspace,
  docType,
  docId,
  docNumber,
  partyId,
  amount,
  dueDate = '',
  onRefresh,
}) => {
  const [tab, setTab] = useState<'options' | 'email' | 'qr'>('options');
  const [passcode, setPasscode] = useState('');
  const [expiresDays, setExpiresDays] = useState('30');
  const [loading, setLoading] = useState(false);

  const party = workspace.parties.find((p) => p.id === partyId);
  const existingLink = workspace.shareLinks.find(
    (s) => s.docType === docType && s.docId === docId && !s.revoked,
  );
  const shareUrl = existingLink ? `${window.location.origin}/?share=${existingLink.token}` : '';

  const defaultTemplate =
    workspace.emailTemplates.find((t) =>
      docType === 'quote'
        ? t.eventKey === 'quote_sent'
        : docType === 'credit_note'
          ? t.eventKey === 'credit_note_issued'
          : t.eventKey === 'invoice_sent',
    ) ?? workspace.emailTemplates[0];

  const [emailForm, setEmailForm] = useState({
    to: party?.email || '',
    cc: defaultTemplate?.cc || '',
    bcc: defaultTemplate?.bcc || '',
    senderName: defaultTemplate?.senderName || workspace.organization.name,
    replyTo: defaultTemplate?.replyTo || workspace.organization.email,
    subject: interpolateEmailTemplate(
      defaultTemplate?.subject || `${docNumber} from ${workspace.organization.name}`,
      {
        customer: party?.companyName || party?.name || 'Customer',
        invoice_no: docNumber,
        amount: formatINR(amount),
        due_date: dueDate,
        pay_link: shareUrl || window.location.origin,
        business_name: workspace.organization.name,
      },
      false,
    ),
    body: interpolateEmailTemplate(
      defaultTemplate?.bodyHtml || `<p>Please view ${docNumber} for ${formatINR(amount)}.</p>`,
      {
        customer: party?.companyName || party?.name || 'Customer',
        invoice_no: docNumber,
        amount: formatINR(amount),
        due_date: dueDate,
        pay_link: shareUrl || window.location.origin,
        business_name: workspace.organization.name,
      },
      false,
    ),
  });

  const ensureShareLink = async (): Promise<string> => {
    const res = await ensureLiveShareUrl({
      orgId: workspace.organization.id,
      docType,
      docId,
      existingToken: existingLink?.token,
      passcode,
      expiresDays: expiresDays ? Number(expiresDays) : undefined,
    });
    if (res.created) onRefresh();
    return res.url;
  };

  const handleCopyLink = async () => {
    try {
      setLoading(true);
      const url = await ensureShareLink();
      await navigator.clipboard.writeText(url);
      toast.success('Public share link copied to clipboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to copy link');
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async () => {
    if (!existingLink) return;
    await authFetch(`/api/share-links/${existingLink.id}/revoke`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    toast.success('Share link revoked');
    onRefresh();
  };

  const handleNativeShare = async () => {
    try {
      const url = await ensureShareLink();
      if (navigator.share) {
        await navigator.share({
          title: `${docNumber} — ${workspace.organization.name}`,
          text: `Invoice ${docNumber} for ${formatINR(amount)}`,
          url,
        });
      } else {
        await navigator.clipboard.writeText(url);
        toast.info('Native share sheet unavailable on desktop browser — link copied instead.');
      }
    } catch {
      // cancelled
    }
  };

  const daysOverdue = docType === 'invoice' && dueDate && amount > 0 ? getDaysOverdue(dueDate) : 0;
  const isOverdueDoc = daysOverdue > 0;
  const waLinkPreview = shareUrl || `${window.location.origin}/?portal=${party?.portalToken || ''}`;
  const waMessage = buildWhatsAppInvoiceMessage({
    orgName: workspace.organization.name,
    customerName: party?.companyName || party?.name || 'Customer',
    docLabel: docType === 'quote' ? 'document' : docType.replace('_', ' '),
    docNumber,
    amount,
    dueDate,
    isOverdue: isOverdueDoc,
    daysOverdue,
    shareUrl: waLinkPreview,
    upiVpa: workspace.organization.upiVpa,
  });
  const whatsappHref = buildWhatsAppHref(party?.phone, waMessage);

  const handleCopyWhatsAppMessage = async () => {
    try {
      setLoading(true);
      const url = await ensureShareLink();
      const fullMsg = buildWhatsAppInvoiceMessage({
        orgName: workspace.organization.name,
        customerName: party?.companyName || party?.name || 'Customer',
        docLabel: docType === 'quote' ? 'document' : docType.replace('_', ' '),
        docNumber,
        amount,
        dueDate,
        isOverdue: isOverdueDoc,
        daysOverdue,
        shareUrl: url,
        upiVpa: workspace.organization.upiVpa,
      });
      await navigator.clipboard.writeText(fullMsg);
      toast.success(
        isOverdueDoc
          ? 'Overdue WhatsApp reminder & live payment link copied'
          : 'WhatsApp message & live link copied',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to prepare WhatsApp message');
    } finally {
      setLoading(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      const url = await ensureShareLink();
      const resp = await authFetch('/api/email/send', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          invoiceId: docType === 'invoice' ? docId : null,
          partyId: partyId ?? null,
          recipientEmail: emailForm.to,
          cc: emailForm.cc,
          bcc: emailForm.bcc,
          senderName: emailForm.senderName,
          replyTo: emailForm.replyTo,
          subject: emailForm.subject,
          bodyHtml: `${emailForm.body}<p><a href="${url}">View &amp; Pay Online</a></p>`,
          templateEvent: defaultTemplate?.eventKey || 'invoice_sent',
        }),
      });
      if (!resp.ok) {
        const d = await resp.json();
        throw new Error(d.error || 'Failed to send email');
      }
      toast.success(`Email queued & sent to ${emailForm.to}`);
      onRefresh();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Email failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Share ${docNumber}`}
      description="Send via email, generate a protected public link, print/PDF, native share, or QR code"
      maxWidth="max-w-2xl"
    >
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 mb-4 dark:bg-slate-800">
        <button
          onClick={() => setTab('options')}
          className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            tab === 'options'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Share &amp; Link Controls
        </button>
        <button
          onClick={() => setTab('email')}
          className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            tab === 'email'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Email Composer
        </button>
        <button
          onClick={async () => {
            await ensureShareLink();
            setTab('qr');
          }}
          className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            tab === 'qr'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          QR Code
        </button>
      </div>

      {tab === 'options' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <Button variant="outline" onClick={() => setTab('email')} className="justify-start">
              <Mail className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Send Email</span>
            </Button>
            <Button variant="outline" onClick={handleCopyLink} disabled={loading} className="justify-start">
              <Copy className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Copy Link</span>
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                if (docType === 'invoice') {
                  const inv = workspace.invoices.find((i) => i.id === docId);
                  if (inv) {
                    try {
                      setLoading(true);
                      const filename = await downloadInvoicePdf(
                        workspace.organization,
                        party,
                        invoiceRecordToPreviewDoc(inv),
                        {
                          accentColor: workspace.organization.brandColor || undefined,
                          copyLabel: 'original',
                          invoiceStyle: loadInvoiceStyle(workspace.organization.id),
                        },
                      );
                      toast.success(`Downloaded ${filename}`);
                      return;
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'PDF generation failed');
                      return;
                    } finally {
                      setLoading(false);
                    }
                  }
                }
                onOpenChange(false);
                setTimeout(() => window.print(), 150);
              }}
              disabled={loading}
              className="justify-start"
            >
              <Download className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Download PDF</span>
            </Button>
            <Button variant="outline" onClick={() => { onOpenChange(false); setTimeout(() => window.print(), 150); }} className="justify-start">
              <Printer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Print</span>
            </Button>
            <Button variant="outline" onClick={handleNativeShare} className="justify-start">
              <Share2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Native Share</span>
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                await ensureShareLink();
                setTab('qr');
              }}
              className="justify-start"
            >
              <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Show Link QR</span>
            </Button>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                if (!existingLink) {
                  void ensureShareLink();
                }
              }}
              className="inline-flex h-10 items-center justify-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 text-sm font-medium text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
            >
              <MessageCircle className="h-4 w-4 shrink-0" />
              <span>WhatsApp</span>
            </a>
            <Button variant="outline" onClick={handleCopyWhatsAppMessage} disabled={loading} className="justify-start">
              <Copy className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Copy WA Text</span>
            </Button>
          </div>

          <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Public Share Link Security
              </div>
              {existingLink && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Views: {existingLink.viewCount}
                </span>
              )}
            </div>

            {!existingLink ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Optional Passcode</label>
                  <Input
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Leave blank for open link"
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-500 dark:text-slate-400">Link Expiry</label>
                  <Select value={expiresDays} onChange={(e) => setExpiresDays(e.target.value)} className="mt-1 h-9">
                    <option value="7">7 Days</option>
                    <option value="30">30 Days</option>
                    <option value="90">90 Days</option>
                    <option value="">Never Expires</option>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-800">
                <span className="flex items-center gap-2 font-mono truncate max-w-sm">
                  <Link2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">{shareUrl}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <a
                    href={`/?share=${existingLink.token}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open</span>
                  </a>
                  <Button size="sm" variant="danger" onClick={handleRevoke}>
                    <ShieldOff className="h-3.5 w-3.5" />
                    <span>Revoke</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'email' && (
        <form onSubmit={handleSendEmail} className="space-y-3">
          <div
            className={`rounded-lg border px-3 py-2 text-[11px] flex items-center justify-between gap-2 ${
              workspace.integrations?.emailProvider && workspace.integrations.emailProvider !== 'sandbox'
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300'
            }`}
          >
            <span>
              {workspace.integrations?.emailProvider && workspace.integrations.emailProvider !== 'sandbox'
                ? `Live email delivery active (${workspace.integrations.emailProvider.toUpperCase()})`
                : 'Sandbox Mode: emails are logged in Emails & Alerts instead of sent externally. Connect SMTP or Resend in Admin Portal for live delivery.'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Recipient Email</label>
              <Input
                required
                type="email"
                value={emailForm.to}
                onChange={(e) => setEmailForm({ ...emailForm, to: e.target.value })}
                className="mt-1 h-9"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Sender Name</label>
              <Input
                value={emailForm.senderName}
                onChange={(e) => setEmailForm({ ...emailForm, senderName: e.target.value })}
                className="mt-1 h-9"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Reply-To</label>
              <Input value={emailForm.replyTo} onChange={(e) => setEmailForm({ ...emailForm, replyTo: e.target.value })} className="mt-1 h-9" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">CC</label>
              <Input value={emailForm.cc} onChange={(e) => setEmailForm({ ...emailForm, cc: e.target.value })} className="mt-1 h-9" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">BCC</label>
              <Input value={emailForm.bcc} onChange={(e) => setEmailForm({ ...emailForm, bcc: e.target.value })} className="mt-1 h-9" />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Subject</label>
            <Input
              required
              value={emailForm.subject}
              onChange={(e) => setEmailForm({ ...emailForm, subject: e.target.value })}
              className="mt-1 h-9"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Message Body (PDF &amp; View/Pay CTA included)</label>
            <Textarea
              value={emailForm.body}
              onChange={(e) => setEmailForm({ ...emailForm, body: e.target.value })}
              className="mt-1 min-h-[110px]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTab('options')}>Back</Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Sending...' : 'Send Email with PDF'}
            </Button>
          </div>
        </form>
      )}

      {tab === 'qr' && (
        <div className="flex flex-col items-center justify-center py-6 space-y-3">
          <QrCodeCanvas value={shareUrl || window.location.href} size={200} alt="Invoice Share QR" />
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono text-center max-w-sm break-all">
            {shareUrl}
          </div>
          <Button size="sm" variant="outline" onClick={handleCopyLink}>
            <Copy className="h-3.5 w-3.5" />
            <span>Copy Link</span>
          </Button>
        </div>
      )}
    </Modal>
  );
};
