import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { orgIntegrations } from '../db/schema.ts';
import { decryptSecret, maskSecret } from './crypto-utils.ts';

export interface ResolvedOrgIntegrations {
  payuEnabled: boolean;
  payuMode: 'sandbox' | 'live';
  payuMerchantKey: string;
  payuMerchantSalt: string;
  zohoEnabled: boolean;
  zohoMode: 'sandbox' | 'live';
  zohoAccountId: string;
  zohoApiKey: string;
  zohoWebhookSecret: string;
  emailProvider: 'sandbox' | 'smtp' | 'resend';
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  resendApiKey: string;
  irpEnabled: boolean;
  irpMode: 'sandbox' | 'live';
  irpClientId: string;
  irpClientSecret: string;
  gstnEnabled: boolean;
  gstnMode: 'sandbox' | 'live';
  gstnBaseUrl: string;
  gstnUsername: string;
  gstnClientId: string;
  gstnClientSecret: string;
  gstnAppKey: string;
  gstnAuthToken: string;
  gstnTokenExpiresAt: string | null;
  gstnLastAuthStatus: string;
  gstnLastAuthAt: string | null;
  gstnLastAuthMessage: string;
  gstnLastAuthLatencyMs: number;
}

export interface MaskedOrgIntegrations {
  payuEnabled: boolean;
  payuMode: 'sandbox' | 'live';
  payuMerchantKey: string;
  hasPayuSalt: boolean;
  payuMerchantSaltMasked: string;
  zohoEnabled: boolean;
  zohoMode: 'sandbox' | 'live';
  zohoAccountId: string;
  hasZohoApiKey: boolean;
  zohoApiKeyMasked: string;
  hasZohoWebhookSecret: boolean;
  zohoWebhookSecretMasked: string;
  emailProvider: 'sandbox' | 'smtp' | 'resend';
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hasSmtpPass: boolean;
  smtpPassMasked: string;
  smtpFrom: string;
  hasResendApiKey: boolean;
  resendApiKeyMasked: string;
  irpEnabled: boolean;
  irpMode: 'sandbox' | 'live';
  irpClientId: string;
  hasIrpClientSecret: boolean;
  irpClientSecretMasked: string;
  gstnEnabled: boolean;
  gstnMode: 'sandbox' | 'live';
  gstnBaseUrl: string;
  gstnUsername: string;
  gstnClientId: string;
  hasGstnClientSecret: boolean;
  gstnClientSecretMasked: string;
  hasGstnAppKey: boolean;
  gstnAppKeyMasked: string;
  hasGstnAuthToken: boolean;
  gstnAuthTokenMasked: string;
  gstnTokenActive: boolean;
  gstnTokenExpiresAt: string | null;
  gstnLastAuthStatus: string;
  gstnLastAuthAt: string | null;
  gstnLastAuthMessage: string;
  gstnLastAuthLatencyMs: number;
}

export async function getResolvedOrgIntegrations(orgId: number): Promise<ResolvedOrgIntegrations> {
  const [row] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));

  const payuMerchantKey = row?.payuMerchantKey || process.env['PAYU_MERCHANT_KEY'] || '';
  const payuMerchantSalt = decryptSecret(row?.payuMerchantSaltEnc || '') || process.env['PAYU_MERCHANT_SALT'] || '';
  const zohoAccountId = row?.zohoAccountId || process.env['ZOHO_PAYMENTS_ACCOUNT_ID'] || '';
  const zohoApiKey = decryptSecret(row?.zohoApiKeyEnc || '') || process.env['ZOHO_PAYMENTS_API_KEY'] || '';
  const zohoWebhookSecret =
    decryptSecret(row?.zohoWebhookSecretEnc || '') || process.env['ZOHO_PAYMENTS_WEBHOOK_SECRET'] || '';

  const smtpHost = row?.smtpHost || process.env['SMTP_HOST'] || '';
  const smtpPort = row?.smtpPort || Number(process.env['SMTP_PORT'] || 587);
  const smtpUser = row?.smtpUser || process.env['SMTP_USER'] || '';
  const smtpPass = decryptSecret(row?.smtpPassEnc || '') || process.env['SMTP_PASS'] || '';
  const smtpFrom = row?.smtpFrom || process.env['SMTP_FROM'] || '';
  const resendApiKey = decryptSecret(row?.resendApiKeyEnc || '') || process.env['RESEND_API_KEY'] || '';

  const irpClientId = row?.irpClientId || process.env['IRP_CLIENT_ID'] || '';
  const irpClientSecret = decryptSecret(row?.irpClientSecretEnc || '') || process.env['IRP_CLIENT_SECRET'] || '';

  const gstnBaseUrl = row?.gstnBaseUrl || process.env['GSTN_SANDBOX_BASE_URL'] || '';
  const gstnUsername = row?.gstnUsername || process.env['GSTN_API_USERNAME'] || '';
  const gstnClientId = row?.gstnClientId || process.env['GSTN_CLIENT_ID'] || irpClientId;
  const gstnClientSecret =
    decryptSecret(row?.gstnClientSecretEnc || '') || process.env['GSTN_CLIENT_SECRET'] || irpClientSecret;
  const gstnAppKey = decryptSecret(row?.gstnAppKeyEnc || '') || process.env['GSTN_APP_KEY'] || '';
  const gstnAuthToken = decryptSecret(row?.gstnAuthTokenEnc || '');
  const gstnTokenExpiresAt = row?.gstnTokenExpiresAt ? row.gstnTokenExpiresAt.toISOString() : null;
  const gstnLastAuthAt = row?.gstnLastAuthAt ? row.gstnLastAuthAt.toISOString() : null;

  return {
    payuEnabled: row?.payuEnabled ?? true,
    payuMode: row?.payuMode === 'live' ? 'live' : 'sandbox',
    payuMerchantKey,
    payuMerchantSalt,
    zohoEnabled: row?.zohoEnabled ?? true,
    zohoMode: row?.zohoMode === 'live' ? 'live' : 'sandbox',
    zohoAccountId,
    zohoApiKey,
    zohoWebhookSecret,
    emailProvider:
      row?.emailProvider === 'smtp' || row?.emailProvider === 'resend'
        ? row.emailProvider
        : resendApiKey
          ? 'resend'
          : smtpHost && smtpUser && smtpPass
            ? 'smtp'
            : 'sandbox',
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    smtpFrom,
    resendApiKey,
    irpEnabled: row?.irpEnabled ?? true,
    irpMode: row?.irpMode === 'live' ? 'live' : 'sandbox',
    irpClientId,
    irpClientSecret,
    gstnEnabled: row?.gstnEnabled ?? true,
    gstnMode: row?.gstnMode === 'live' ? 'live' : 'sandbox',
    gstnBaseUrl,
    gstnUsername,
    gstnClientId,
    gstnClientSecret,
    gstnAppKey,
    gstnAuthToken,
    gstnTokenExpiresAt,
    gstnLastAuthStatus: row?.gstnLastAuthStatus ?? '',
    gstnLastAuthAt,
    gstnLastAuthMessage: row?.gstnLastAuthMessage ?? '',
    gstnLastAuthLatencyMs: row?.gstnLastAuthLatencyMs ?? 0,
  };
}

export async function getMaskedOrgIntegrations(orgId: number): Promise<MaskedOrgIntegrations> {
  const r = await getResolvedOrgIntegrations(orgId);
  const tokenActive = Boolean(
    r.gstnAuthToken && r.gstnTokenExpiresAt && new Date(r.gstnTokenExpiresAt).getTime() > Date.now(),
  );
  return {
    payuEnabled: r.payuEnabled,
    payuMode: r.payuMode,
    payuMerchantKey: r.payuMerchantKey,
    hasPayuSalt: Boolean(r.payuMerchantSalt),
    payuMerchantSaltMasked: maskSecret(r.payuMerchantSalt),
    zohoEnabled: r.zohoEnabled,
    zohoMode: r.zohoMode,
    zohoAccountId: r.zohoAccountId,
    hasZohoApiKey: Boolean(r.zohoApiKey),
    zohoApiKeyMasked: maskSecret(r.zohoApiKey),
    hasZohoWebhookSecret: Boolean(r.zohoWebhookSecret),
    zohoWebhookSecretMasked: maskSecret(r.zohoWebhookSecret),
    emailProvider: r.emailProvider,
    smtpHost: r.smtpHost,
    smtpPort: r.smtpPort,
    smtpUser: r.smtpUser,
    hasSmtpPass: Boolean(r.smtpPass),
    smtpPassMasked: maskSecret(r.smtpPass),
    smtpFrom: r.smtpFrom,
    hasResendApiKey: Boolean(r.resendApiKey),
    resendApiKeyMasked: maskSecret(r.resendApiKey),
    irpEnabled: r.irpEnabled,
    irpMode: r.irpMode,
    irpClientId: r.irpClientId,
    hasIrpClientSecret: Boolean(r.irpClientSecret),
    irpClientSecretMasked: maskSecret(r.irpClientSecret),
    gstnEnabled: r.gstnEnabled,
    gstnMode: r.gstnMode,
    gstnBaseUrl: r.gstnBaseUrl,
    gstnUsername: r.gstnUsername,
    gstnClientId: r.gstnClientId,
    hasGstnClientSecret: Boolean(r.gstnClientSecret),
    gstnClientSecretMasked: maskSecret(r.gstnClientSecret),
    hasGstnAppKey: Boolean(r.gstnAppKey),
    gstnAppKeyMasked: maskSecret(r.gstnAppKey),
    hasGstnAuthToken: Boolean(r.gstnAuthToken),
    gstnAuthTokenMasked: maskSecret(r.gstnAuthToken),
    gstnTokenActive: tokenActive,
    gstnTokenExpiresAt: r.gstnTokenExpiresAt,
    gstnLastAuthStatus: r.gstnLastAuthStatus,
    gstnLastAuthAt: r.gstnLastAuthAt,
    gstnLastAuthMessage: r.gstnLastAuthMessage,
    gstnLastAuthLatencyMs: r.gstnLastAuthLatencyMs,
  };
}

// ---------------- PAYU INDIA SDK HELPERS ----------------
export function computePayuRequestHash(params: {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  salt: string;
}): string {
  // PayU SHA-512 sequence: key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt
  const raw = `${params.key}|${params.txnid}|${params.amount}|${params.productinfo}|${params.firstname}|${params.email}|||||||||||${params.salt}`;
  return crypto.createHash('sha512').update(raw).digest('hex');
}

export function verifyPayuResponseHash(params: {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  status: string;
  salt: string;
  receivedHash: string;
}): boolean {
  const raw = `${params.salt}|${params.status}|||||||||||${params.email}|${params.firstname}|${params.productinfo}|${params.amount}|${params.txnid}|${params.key}`;
  const expected = crypto.createHash('sha512').update(raw).digest('hex');
  const a = Buffer.from(expected.toLowerCase());
  const b = Buffer.from((params.receivedHash || '').toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildPayuCheckoutSession(params: {
  integrations: ResolvedOrgIntegrations;
  txnid: string;
  amount: number;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  callbackBaseUrl: string;
}) {
  const mode = params.integrations.payuMode;
  const key = params.integrations.payuMerchantKey || 'PAYU_SBX_KEY';
  const salt = params.integrations.payuMerchantSalt || 'PAYU_SBX_SALT';
  const isLiveConfigured = Boolean(params.integrations.payuMerchantKey && params.integrations.payuMerchantSalt);
  const amountStr = params.amount.toFixed(2);
  const hash = computePayuRequestHash({
    key,
    txnid: params.txnid,
    amount: amountStr,
    productinfo: params.productinfo,
    firstname: params.firstname,
    email: params.email,
    salt,
  });

  return {
    provider: 'payu' as const,
    mode,
    isConfigured: isLiveConfigured,
    actionUrl: mode === 'live' ? 'https://secure.payu.in/_payment' : 'https://test.payu.in/_payment',
    fields: {
      key,
      txnid: params.txnid,
      amount: amountStr,
      productinfo: params.productinfo,
      firstname: params.firstname,
      email: params.email,
      phone: params.phone || '9999999999',
      surl: `${params.callbackBaseUrl}/api/webhooks/payu`,
      furl: `${params.callbackBaseUrl}/api/webhooks/payu`,
      hash,
    },
  };
}

// ---------------- ZOHO PAYMENTS SDK HELPERS ----------------
export async function buildZohoPaymentSession(params: {
  integrations: ResolvedOrgIntegrations;
  invoiceNumber: string;
  amount: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  description: string;
}) {
  const mode = params.integrations.zohoMode;
  const accountId = params.integrations.zohoAccountId;
  const apiKey = params.integrations.zohoApiKey;
  const isConfigured = Boolean(accountId && apiKey);

  // If live/configured credentials exist, create a real Zoho Payments session via Zoho API
  if (mode === 'live' && isConfigured) {
    try {
      const resp = await fetch(
        `https://payments.zoho.in/api/v1/paymentsessions?account_id=${encodeURIComponent(accountId)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Zoho-oauthtoken ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: Number(params.amount.toFixed(2)),
            currency: params.currency || 'INR',
            description: params.description,
            reference_number: params.invoiceNumber,
            meta_data: [
              { key: 'invoice_number', value: params.invoiceNumber },
              { key: 'customer_email', value: params.customerEmail },
            ],
          }),
        },
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          payments_session?: { payments_session_id?: string };
        };
        if (json.payments_session?.payments_session_id) {
          return {
            provider: 'zoho_payments' as const,
            mode: 'live' as const,
            isConfigured: true,
            accountId,
            sessionId: json.payments_session.payments_session_id,
            widgetScriptUrl: 'https://static.zohocdn.com/zpay/zpay-js/v1/zpayments.js',
            amount: Number(params.amount.toFixed(2)),
            currency: params.currency || 'INR',
            customerName: params.customerName,
            customerEmail: params.customerEmail,
            description: params.description,
          };
        }
      }
    } catch (err) {
      console.error('Zoho Payments live session call error:', err);
    }
  }

  return {
    provider: 'zoho_payments' as const,
    mode,
    isConfigured,
    accountId: accountId || 'ZPAY_SBX_ACCT',
    sessionId: `zps_${mode === 'live' ? 'live' : 'sbx'}_${crypto.randomBytes(10).toString('hex')}`,
    widgetScriptUrl: 'https://static.zohocdn.com/zpay/zpay-js/v1/zpayments.js',
    amount: Number(params.amount.toFixed(2)),
    currency: params.currency || 'INR',
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    description: params.description,
  };
}

export function verifyZohoWebhookSignature(rawPayload: string, signature: string, secret: string): boolean {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
  const a = Buffer.from(expected.toLowerCase());
  const b = Buffer.from(signature.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
