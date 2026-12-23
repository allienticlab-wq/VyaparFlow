import { authFetch } from './firebase.ts';
import { formatINR } from '../shared/gst.ts';

export function normalizeWhatsAppPhone(raw?: string | null): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11) return digits;
  return '';
}

export function getDaysOverdue(dueDate?: string | null, todayIso?: string): number {
  if (!dueDate) return 0;
  const dueMs = Date.parse(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const refIso = (todayIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const refMs = Date.parse(`${refIso}T00:00:00Z`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(refMs)) return 0;
  return Math.max(0, Math.floor((refMs - dueMs) / 86_400_000));
}

export interface WhatsAppInvoiceMessageParams {
  orgName: string;
  customerName: string;
  docLabel?: string;
  docNumber: string;
  amount: number;
  currency?: string;
  dueDate?: string;
  isOverdue?: boolean;
  daysOverdue?: number;
  shareUrl: string;
  upiVpa?: string;
}

export function buildWhatsAppInvoiceMessage(params: WhatsAppInvoiceMessageParams): string {
  const {
    orgName,
    customerName,
    docLabel = 'invoice',
    docNumber,
    amount,
    currency = 'INR',
    dueDate,
    isOverdue = false,
    daysOverdue = 0,
    shareUrl,
    upiVpa,
  } = params;

  const formattedAmt = formatINR(amount, currency);
  const greeting = `Hello ${customerName || 'Customer'},`;

  if (isOverdue) {
    const overdueTag =
      daysOverdue > 0
        ? ` (${daysOverdue} day${daysOverdue === 1 ? '' : 's'} overdue)`
        : ' (overdue)';
    return [
      greeting,
      ``,
      `Friendly payment reminder for ${docLabel} *${docNumber}* from *${orgName}*.`,
      `Pending Amount: *${formattedAmt}*${dueDate ? ` · Due: ${dueDate}` : ''}${overdueTag}`,
      upiVpa ? `UPI ID: ${upiVpa}` : '',
      ``,
      `Pay instantly or download PDF: ${shareUrl}`,
      `Please ignore if already paid. Thank you!`,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');
  }

  return [
    greeting,
    ``,
    `Here is ${docLabel} *${docNumber}* from *${orgName}*.`,
    `Amount: *${formattedAmt}*${dueDate ? ` · Due: ${dueDate}` : ''}`,
    upiVpa ? `UPI ID: ${upiVpa}` : '',
    ``,
    `View PDF & Pay Online: ${shareUrl}`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export function buildWhatsAppHref(phone: string | null | undefined, message: string): string {
  const target = normalizeWhatsAppPhone(phone);
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}

export async function ensureLiveShareUrl(params: {
  orgId: number;
  docType: 'invoice' | 'quote' | 'credit_note' | 'receipt' | 'statement';
  docId: number;
  existingToken?: string | null;
  passcode?: string;
  expiresDays?: number;
}): Promise<{ url: string; token: string; created: boolean }> {
  if (params.existingToken) {
    return {
      url: `${window.location.origin}/?share=${params.existingToken}`,
      token: params.existingToken,
      created: false,
    };
  }
  const resp = await authFetch('/api/share-links', {
    method: 'POST',
    orgId: params.orgId,
    body: JSON.stringify({
      docType: params.docType,
      docId: params.docId,
      passcode: params.passcode?.trim() || undefined,
      expiresDays: params.expiresDays,
    }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error || 'Could not generate live share link');
  }
  const created = await resp.json();
  return {
    url: `${window.location.origin}/?share=${created.token}`,
    token: created.token,
    created: true,
  };
}
