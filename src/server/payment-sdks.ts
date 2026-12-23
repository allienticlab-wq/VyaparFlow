import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { orgIntegrations, platformSettings } from '../db/schema.ts';
import { decryptSecret, maskSecret } from './crypto-utils.ts';
import { normalizeZohoCpaasRegion, type ZohoCpaasRegion } from './zoho-cpaas.ts';

export type InstantGatewayProvider = 'payu' | 'zoho_payments' | 'payglocal';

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
  payglocalEnabled: boolean;
  payglocalMode: 'sandbox' | 'live';
  payglocalMerchantId: string;
  payglocalApiKey: string;
  payglocalWebhookSecret: string;
  emailProvider: 'sandbox' | 'smtp' | 'resend' | 'zoho_cpaas';
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  resendApiKey: string;
  zohoCpaasRegion: ZohoCpaasRegion;
  zohoCpaasApiKey: string;
  zohoCpaasFromEmail: string;
  zohoCpaasFromName: string;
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
  payglocalEnabled: boolean;
  payglocalMode: 'sandbox' | 'live';
  payglocalMerchantId: string;
  hasPayglocalApiKey: boolean;
  payglocalApiKeyMasked: string;
  hasPayglocalWebhookSecret: boolean;
  payglocalWebhookSecretMasked: string;
  emailProvider: 'sandbox' | 'smtp' | 'resend' | 'zoho_cpaas';
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hasSmtpPass: boolean;
  smtpPassMasked: string;
  smtpFrom: string;
  hasResendApiKey: boolean;
  resendApiKeyMasked: string;
  zohoCpaasRegion: ZohoCpaasRegion;
  hasZohoCpaasApiKey: boolean;
  zohoCpaasApiKeyMasked: string;
  zohoCpaasFromEmail: string;
  zohoCpaasFromName: string;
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

export function normalizeGatewayProvider(raw: unknown): InstantGatewayProvider {
  if (raw === 'zoho_payments' || raw === 'payglocal' || raw === 'payu') {
    return raw;
  }
  return 'payu';
}

export function isInstantGatewayMode(raw: unknown): raw is InstantGatewayProvider {
  return raw === 'payu' || raw === 'zoho_payments' || raw === 'payglocal';
}

export function cleanEnvValue(value: string | undefined): string {
  if (!value) return '';
  let trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export type EmailProviderId = 'sandbox' | 'smtp' | 'resend' | 'zoho_cpaas';

export function resolveServerSmtpEnv(env: Record<string, string | undefined> = process.env) {
  const host = cleanEnvValue(env['ZOHO_CPAAS_SMTP_HOST']) || cleanEnvValue(env['SMTP_HOST']);
  const rawPort = Number(cleanEnvValue(env['ZOHO_CPAAS_SMTP_PORT']) || cleanEnvValue(env['SMTP_PORT']) || 587);
  const port = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 587;
  const rawUser = cleanEnvValue(env['ZOHO_CPAAS_SMTP_USER']) || cleanEnvValue(env['SMTP_USER']);
  const user = rawUser || (/zeptomail|cpaas/i.test(host) ? 'emailapikey' : '');
  const pass = cleanEnvValue(env['ZOHO_CPAAS_SMTP_PASS']) || cleanEnvValue(env['SMTP_PASS']);
  const from =
    cleanEnvValue(env['ZOHO_CPAAS_SMTP_FROM']) ||
    cleanEnvValue(env['SMTP_FROM']) ||
    cleanEnvValue(env['ZOHO_CPAAS_FROM_EMAIL']);
  return { host, port, user, pass, from, configured: Boolean(host && user && pass) };
}

export function resolveEffectiveEmailProvider(input: {
  orgProvider?: string | null;
  platformProvider?: string | null;
  envProvider?: string | null;
  hasSmtpCreds: boolean;
  hasZohoApiCreds: boolean;
  hasResendCreds: boolean;
}): EmailProviderId {
  const isKnown = (v: unknown): v is 'smtp' | 'resend' | 'zoho_cpaas' =>
    v === 'smtp' || v === 'resend' || v === 'zoho_cpaas';
  const hasCreds = (p: 'smtp' | 'resend' | 'zoho_cpaas') =>
    p === 'smtp' ? input.hasSmtpCreds : p === 'zoho_cpaas' ? input.hasZohoApiCreds : input.hasResendCreds;

  const orgCandidate = input.orgProvider?.trim().toLowerCase();
  if (isKnown(orgCandidate) && hasCreds(orgCandidate)) return orgCandidate;

  const platformCandidate = input.platformProvider?.trim().toLowerCase();
  if (isKnown(platformCandidate) && hasCreds(platformCandidate)) return platformCandidate;

  const envCandidate = cleanEnvValue(input.envProvider ?? undefined).toLowerCase();
  if (isKnown(envCandidate) && hasCreds(envCandidate)) return envCandidate;

  if (input.hasSmtpCreds) return 'smtp';
  if (input.hasZohoApiCreds) return 'zoho_cpaas';
  if (input.hasResendCreds) return 'resend';
  return 'sandbox';
}

export async function getResolvedOrgIntegrations(orgId: number): Promise<ResolvedOrgIntegrations> {
  const [[row], [pRow]] = await Promise.all([
    db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId)),
    db.select().from(platformSettings).limit(1).catch(() => []),
  ]);

  const payuMerchantKey = row?.payuMerchantKey || pRow?.payuMerchantKey || process.env['PAYU_MERCHANT_KEY'] || '';
  const payuMerchantSalt =
    decryptSecret(row?.payuMerchantSaltEnc || '') ||
    decryptSecret(pRow?.payuMerchantSaltEnc || '') ||
    process.env['PAYU_MERCHANT_SALT'] ||
    '';
  const zohoAccountId = row?.zohoAccountId || pRow?.zohoAccountId || process.env['ZOHO_PAYMENTS_ACCOUNT_ID'] || '';
  const zohoApiKey =
    decryptSecret(row?.zohoApiKeyEnc || '') ||
    decryptSecret(pRow?.zohoApiKeyEnc || '') ||
    process.env['ZOHO_PAYMENTS_API_KEY'] ||
    '';
  const zohoWebhookSecret =
    decryptSecret(row?.zohoWebhookSecretEnc || '') ||
    decryptSecret(pRow?.zohoWebhookSecretEnc || '') ||
    process.env['ZOHO_PAYMENTS_WEBHOOK_SECRET'] ||
    '';

  const payglocalMerchantId =
    row?.payglocalMerchantId || pRow?.payglocalMerchantId || process.env['PAYGLOCAL_MERCHANT_ID'] || '';
  const payglocalApiKey =
    decryptSecret(row?.payglocalApiKeyEnc || '') ||
    decryptSecret(pRow?.payglocalApiKeyEnc || '') ||
    process.env['PAYGLOCAL_API_KEY'] ||
    '';
  const payglocalWebhookSecret =
    decryptSecret(row?.payglocalWebhookSecretEnc || '') ||
    decryptSecret(pRow?.payglocalWebhookSecretEnc || '') ||
    process.env['PAYGLOCAL_WEBHOOK_SECRET'] ||
    '';

  const envSmtp = resolveServerSmtpEnv(process.env);
  const orgHasSmtpHost = Boolean(row?.smtpHost?.trim());
  const platformHasSmtpHost = Boolean(pRow?.smtpHost?.trim());

  const smtpHost = row?.smtpHost?.trim() || pRow?.smtpHost?.trim() || envSmtp.host || '';
  const smtpPort = orgHasSmtpHost
    ? row?.smtpPort || 587
    : platformHasSmtpHost
      ? pRow?.smtpPort || 587
      : envSmtp.port;
  const rawSmtpUser = row?.smtpUser?.trim() || pRow?.smtpUser?.trim() || envSmtp.user || '';
  const smtpUser = rawSmtpUser || (/zeptomail|cpaas/i.test(smtpHost) ? 'emailapikey' : '');
  const smtpPass =
    decryptSecret(row?.smtpPassEnc || '') ||
    decryptSecret(pRow?.smtpPassEnc || '') ||
    envSmtp.pass ||
    '';
  const smtpFrom = row?.smtpFrom?.trim() || pRow?.smtpFrom?.trim() || envSmtp.from || '';
  const resendApiKey =
    decryptSecret(row?.resendApiKeyEnc || '') ||
    decryptSecret(pRow?.resendApiKeyEnc || '') ||
    cleanEnvValue(process.env['RESEND_API_KEY']) ||
    '';

  const zohoCpaasRegion = normalizeZohoCpaasRegion(
    row?.zohoCpaasApiKeyEnc || row?.zohoCpaasFromEmail
      ? row?.zohoCpaasRegion
      : pRow?.zohoCpaasRegion || cleanEnvValue(process.env['ZOHO_CPAAS_REGION']) || 'in',
  );
  const zohoCpaasApiKey =
    decryptSecret(row?.zohoCpaasApiKeyEnc || '') ||
    decryptSecret(pRow?.zohoCpaasApiKeyEnc || '') ||
    cleanEnvValue(process.env['ZOHO_CPAAS_API_KEY']) ||
    '';
  const zohoCpaasFromEmail =
    row?.zohoCpaasFromEmail?.trim() ||
    pRow?.zohoCpaasFromEmail?.trim() ||
    cleanEnvValue(process.env['ZOHO_CPAAS_FROM_EMAIL']) ||
    smtpFrom ||
    '';
  const zohoCpaasFromName =
    row?.zohoCpaasFromName?.trim() ||
    pRow?.zohoCpaasFromName?.trim() ||
    cleanEnvValue(process.env['ZOHO_CPAAS_FROM_NAME']) ||
    pRow?.platformName ||
    'VyaparFlow GST';

  const resolvedEmailProvider = resolveEffectiveEmailProvider({
    orgProvider: row?.emailProvider,
    platformProvider: pRow?.emailProvider,
    envProvider: process.env['EMAIL_PROVIDER'],
    hasSmtpCreds: Boolean(smtpHost && smtpUser && smtpPass),
    hasZohoApiCreds: Boolean(zohoCpaasApiKey && zohoCpaasFromEmail),
    hasResendCreds: Boolean(resendApiKey),
  });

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
    payglocalEnabled: row?.payglocalEnabled ?? true,
    payglocalMode: row?.payglocalMode === 'live' ? 'live' : 'sandbox',
    payglocalMerchantId,
    payglocalApiKey,
    payglocalWebhookSecret,
    emailProvider: resolvedEmailProvider,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    smtpFrom,
    resendApiKey,
    zohoCpaasRegion,
    zohoCpaasApiKey,
    zohoCpaasFromEmail,
    zohoCpaasFromName,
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
    payglocalEnabled: r.payglocalEnabled,
    payglocalMode: r.payglocalMode,
    payglocalMerchantId: r.payglocalMerchantId,
    hasPayglocalApiKey: Boolean(r.payglocalApiKey),
    payglocalApiKeyMasked: maskSecret(r.payglocalApiKey),
    hasPayglocalWebhookSecret: Boolean(r.payglocalWebhookSecret),
    payglocalWebhookSecretMasked: maskSecret(r.payglocalWebhookSecret),
    emailProvider: r.emailProvider,
    smtpHost: r.smtpHost,
    smtpPort: r.smtpPort,
    smtpUser: r.smtpUser,
    hasSmtpPass: Boolean(r.smtpPass),
    smtpPassMasked: maskSecret(r.smtpPass),
    smtpFrom: r.smtpFrom,
    hasResendApiKey: Boolean(r.resendApiKey),
    resendApiKeyMasked: maskSecret(r.resendApiKey),
    zohoCpaasRegion: r.zohoCpaasRegion,
    hasZohoCpaasApiKey: Boolean(r.zohoCpaasApiKey),
    zohoCpaasApiKeyMasked: maskSecret(r.zohoCpaasApiKey),
    zohoCpaasFromEmail: r.zohoCpaasFromEmail,
    zohoCpaasFromName: r.zohoCpaasFromName,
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

export function timingSafeStringEqual(expected: string, received: string): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function timingSafeHexEqual(expectedHex: string, receivedHex: string): boolean {
  return timingSafeStringEqual(expectedHex.toLowerCase(), (receivedHex || '').toLowerCase());
}

// ---------------- PAYU INDIA SDK HELPERS ----------------
export type PayuStatusCategory = 'success' | 'failure' | 'refund' | 'pending' | 'other';

export interface PayuUdfFields {
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
  udf6?: string;
  udf7?: string;
  udf8?: string;
  udf9?: string;
  udf10?: string;
}

export interface ParsedPayuIpnPayload extends PayuUdfFields {
  key: string;
  txnid: string;
  mihpayid: string;
  status: string;
  statusCategory: PayuStatusCategory;
  unmappedStatus: string;
  amountStr: string;
  amount: number;
  netAmountDebit: number | null;
  additionalCharges: string;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  paymentMode: string;
  bankRefNum: string;
  errorMessage: string;
  receivedHash: string;
  orgId: number;
  invoiceId: number;
  payloadHash: string;
  eventId: string;
}

function asCleanString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return '';
}

export function classifyPayuStatus(rawStatus: string): PayuStatusCategory {
  const s = (rawStatus || '').trim().toLowerCase();
  if (s === 'success' || s === 'captured' || s === 'settled') return 'success';
  if (s === 'failure' || s === 'failed' || s === 'bounced' || s === 'dropped' || s === 'cancelled') {
    return 'failure';
  }
  if (
    s === 'refund' ||
    s === 'refunded' ||
    s === 'auto_refund' ||
    s === 'chargeback' ||
    s === 'reversed'
  ) {
    return 'refund';
  }
  if (s === 'pending' || s === 'in progress' || s === 'initiated' || s === 'queued') {
    return 'pending';
  }
  return 'other';
}

export function computePayuRequestHash(
  params: {
    key: string;
    txnid: string;
    amount: string;
    productinfo: string;
    firstname: string;
    email: string;
    salt: string;
  } & PayuUdfFields,
): string {
  // Official PayU SHA-512 sequence:
  // key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5|udf6|udf7|udf8|udf9|udf10|salt
  const raw = [
    params.key,
    params.txnid,
    params.amount,
    params.productinfo,
    params.firstname,
    params.email,
    params.udf1 ?? '',
    params.udf2 ?? '',
    params.udf3 ?? '',
    params.udf4 ?? '',
    params.udf5 ?? '',
    params.udf6 ?? '',
    params.udf7 ?? '',
    params.udf8 ?? '',
    params.udf9 ?? '',
    params.udf10 ?? '',
    params.salt,
  ].join('|');
  return crypto.createHash('sha512').update(raw).digest('hex');
}

export function verifyPayuResponseHash(
  params: {
    key: string;
    expectedKey?: string;
    txnid: string;
    amount: string;
    productinfo: string;
    firstname: string;
    email: string;
    status: string;
    salt: string;
    receivedHash: string;
    additionalCharges?: string;
  } & PayuUdfFields,
): boolean {
  if (
    !params.salt ||
    !params.key ||
    !params.txnid ||
    !params.amount ||
    !params.status ||
    !params.receivedHash
  ) {
    return false;
  }
  if (params.expectedKey && !timingSafeStringEqual(params.expectedKey, params.key)) {
    return false;
  }
  // Official PayU reverse SHA-512 sequence:
  // [additionalCharges|]salt|status|udf10|udf9|udf8|udf7|udf6|udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
  const base = [
    params.salt,
    params.status,
    params.udf10 ?? '',
    params.udf9 ?? '',
    params.udf8 ?? '',
    params.udf7 ?? '',
    params.udf6 ?? '',
    params.udf5 ?? '',
    params.udf4 ?? '',
    params.udf3 ?? '',
    params.udf2 ?? '',
    params.udf1 ?? '',
    params.email,
    params.firstname,
    params.productinfo,
    params.amount,
    params.txnid,
    params.key,
  ].join('|');
  const raw = params.additionalCharges ? `${params.additionalCharges}|${base}` : base;
  const expected = crypto.createHash('sha512').update(raw).digest('hex');
  return timingSafeHexEqual(expected, params.receivedHash.trim());
}

export function parsePayuIpnPayload(
  rawBodyObj: Record<string, unknown>,
  rawBodyText?: string,
): ParsedPayuIpnPayload {
  const key = asCleanString(rawBodyObj['key']).trim();
  const txnid = asCleanString(rawBodyObj['txnid']).trim();
  const mihpayid = asCleanString(rawBodyObj['mihpayid']).trim();
  const status = asCleanString(rawBodyObj['status']).trim();
  const unmappedStatus = asCleanString(rawBodyObj['unmappedstatus']).trim();
  const amountStr = asCleanString(rawBodyObj['amount']).trim();
  const parsedAmount = Number(amountStr);
  const amount = Number.isFinite(parsedAmount) ? Math.round(parsedAmount * 100) / 100 : NaN;
  const netDebitRaw = asCleanString(rawBodyObj['net_amount_debit']).trim();
  const netDebitParsed = netDebitRaw ? Number(netDebitRaw) : NaN;
  const netAmountDebit = Number.isFinite(netDebitParsed)
    ? Math.round(netDebitParsed * 100) / 100
    : null;
  const additionalCharges = asCleanString(
    rawBodyObj['additionalCharges'] ?? rawBodyObj['additional_charges'],
  ).trim();
  const productinfo = asCleanString(rawBodyObj['productinfo']);
  const firstname = asCleanString(rawBodyObj['firstname']);
  const email = asCleanString(rawBodyObj['email']);
  const phone = asCleanString(rawBodyObj['phone']).trim();
  const paymentMode = asCleanString(rawBodyObj['mode']).trim();
  const bankRefNum = asCleanString(rawBodyObj['bank_ref_num']).trim();
  const errorMessage = asCleanString(
    rawBodyObj['error_Message'] || rawBodyObj['error_message'] || rawBodyObj['error'],
  )
    .trim()
    .slice(0, 240);
  const receivedHash = asCleanString(rawBodyObj['hash']).trim();

  const udf1 = asCleanString(rawBodyObj['udf1']);
  const udf2 = asCleanString(rawBodyObj['udf2']);
  const udf3 = asCleanString(rawBodyObj['udf3']);
  const udf4 = asCleanString(rawBodyObj['udf4']);
  const udf5 = asCleanString(rawBodyObj['udf5']);
  const udf6 = asCleanString(rawBodyObj['udf6']);
  const udf7 = asCleanString(rawBodyObj['udf7']);
  const udf8 = asCleanString(rawBodyObj['udf8']);
  const udf9 = asCleanString(rawBodyObj['udf9']);
  const udf10 = asCleanString(rawBodyObj['udf10']);

  const txMatch = txnid.match(/^(?:VF|SH)(\d+)_/);
  const udfOrgId = Number(udf1);
  const udfInvoiceId = Number(udf2);
  const orgId = Number.isInteger(udfOrgId) && udfOrgId > 0 ? udfOrgId : 0;
  const invoiceId = txMatch
    ? Number(txMatch[1])
    : Number.isInteger(udfInvoiceId) && udfInvoiceId > 0
      ? udfInvoiceId
      : 0;

  const statusCategory = classifyPayuStatus(status);
  const canonicalForHash =
    rawBodyText && rawBodyText.length > 0
      ? rawBodyText
      : JSON.stringify({
          txnid,
          mihpayid,
          status,
          unmappedStatus,
          amountStr,
          additionalCharges,
          udf1,
          udf2,
          udf3,
          bankRefNum,
        });
  const payloadHash = crypto.createHash('sha256').update(canonicalForHash).digest('hex');
  const idToken = mihpayid || txnid || payloadHash.slice(0, 16);
  const eventId = `payu:${idToken}:${status.toLowerCase() || 'unknown'}:${amountStr || '0'}`.slice(
    0,
    180,
  );

  return {
    key,
    txnid,
    mihpayid,
    status,
    statusCategory,
    unmappedStatus,
    amountStr,
    amount,
    netAmountDebit,
    additionalCharges,
    productinfo,
    firstname,
    email,
    phone,
    paymentMode,
    bankRefNum,
    errorMessage,
    receivedHash,
    udf1,
    udf2,
    udf3,
    udf4,
    udf5,
    udf6,
    udf7,
    udf8,
    udf9,
    udf10,
    orgId,
    invoiceId,
    payloadHash,
    eventId,
  };
}

export function buildPayuCheckoutSession(
  params: {
    integrations: ResolvedOrgIntegrations;
    txnid: string;
    amount: number;
    productinfo: string;
    firstname: string;
    email: string;
    phone: string;
    callbackBaseUrl: string;
  } & Pick<PayuUdfFields, 'udf1' | 'udf2' | 'udf3' | 'udf4' | 'udf5'>,
) {
  const mode = params.integrations.payuMode;
  const key = params.integrations.payuMerchantKey || 'PAYU_SBX_KEY';
  const salt = params.integrations.payuMerchantSalt || 'PAYU_SBX_SALT';
  const isLiveConfigured = Boolean(
    params.integrations.payuMerchantKey && params.integrations.payuMerchantSalt,
  );
  const amountStr = params.amount.toFixed(2);
  const hash = computePayuRequestHash({
    key,
    txnid: params.txnid,
    amount: amountStr,
    productinfo: params.productinfo,
    firstname: params.firstname,
    email: params.email,
    udf1: params.udf1,
    udf2: params.udf2,
    udf3: params.udf3,
    udf4: params.udf4,
    udf5: params.udf5,
    salt,
  });

  return {
    provider: 'payu' as const,
    mode,
    isConfigured: isLiveConfigured,
    actionUrl:
      mode === 'live' ? 'https://secure.payu.in/_payment' : 'https://test.payu.in/_payment',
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
      ...(params.udf1 ? { udf1: params.udf1 } : {}),
      ...(params.udf2 ? { udf2: params.udf2 } : {}),
      ...(params.udf3 ? { udf3: params.udf3 } : {}),
      ...(params.udf4 ? { udf4: params.udf4 } : {}),
      ...(params.udf5 ? { udf5: params.udf5 } : {}),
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
  return timingSafeHexEqual(expected, signature);
}

// ---------------- PAYGLOCAL PAYCOLLECT SDK HELPERS ----------------
export function verifyPayglocalWebhookSignature(rawPayload: string, signature: string, secret: string): boolean {
  if (!secret || !signature) return false;
  const expectedBase64 = crypto.createHmac('sha256', secret).update(rawPayload).digest('base64');
  if (timingSafeStringEqual(expectedBase64, signature)) return true;
  const expectedHex = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
  return timingSafeHexEqual(expectedHex, signature);
}

export function computePayglocalRequestDigest(rawPayload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawPayload).digest('base64');
}

export async function buildPayglocalCheckoutSession(params: {
  integrations: ResolvedOrgIntegrations;
  invoiceId: number;
  orgId: number;
  invoiceNumber: string;
  amount: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  description: string;
  callbackBaseUrl: string;
}) {
  const mode = params.integrations.payglocalMode;
  const merchantId = params.integrations.payglocalMerchantId;
  const apiKey = params.integrations.payglocalApiKey;
  const isConfigured = Boolean(merchantId && apiKey);
  const currency = (params.currency || 'INR').toUpperCase();
  const amountStr = params.amount.toFixed(2);
  const amountNum = Number(amountStr);
  const merchantTxnId = `PGL_${params.orgId}_${params.invoiceId}_${Date.now().toString(36).toUpperCase()}`.slice(0, 48);
  const apiBase =
    mode === 'live'
      ? 'https://api.payglocal.in/gl/v1/payments/initiate/paycollect'
      : 'https://api.uat.payglocal.in/gl/v1/payments/initiate/paycollect';

  const nameParts = (params.customerName || 'Customer').trim().split(/\s+/);
  const firstName = nameParts[0] || 'Customer';
  const lastName = nameParts.slice(1).join(' ') || 'Billing';

  const payload = {
    merchantTxnId,
    paymentData: {
      totalAmount: amountStr,
      txnCurrency: currency,
      billingData: {
        firstName,
        lastName,
        emailId: params.customerEmail || 'customer@business.in',
      },
    },
    merchantCallbackURL: `${params.callbackBaseUrl}/api/webhooks/payglocal`,
    customData: {
      org_id: String(params.orgId),
      invoice_id: String(params.invoiceId),
      invoice_number: params.invoiceNumber,
    },
  };

  if (mode === 'live' && isConfigured) {
    try {
      const rawBody = JSON.stringify(payload);
      const digest = computePayglocalRequestDigest(rawBody, apiKey);
      const resp = await fetch(apiBase, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-gl-merchantid': merchantId,
          'x-gl-auth': apiKey,
          'x-gl-digest': digest,
        },
        body: rawBody,
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          gid?: string;
          data?: { gid?: string; redirectUrl?: string; statusUrl?: string };
          redirectUrl?: string;
          statusUrl?: string;
        };
        const redirectUrl = json.data?.redirectUrl || json.redirectUrl || '';
        const gid = json.data?.gid || json.gid || '';
        if (redirectUrl || gid) {
          return {
            provider: 'payglocal' as const,
            mode: 'live' as const,
            isConfigured: true,
            merchantId,
            merchantTxnId,
            gid: gid || `gl_${crypto.randomBytes(8).toString('hex')}`,
            redirectUrl,
            statusUrl: json.data?.statusUrl || json.statusUrl || '',
            amount: amountNum,
            currency,
            customerName: params.customerName,
            customerEmail: params.customerEmail,
            description: params.description,
          };
        }
      }
    } catch (err) {
      console.error('PayGlocal live PayCollect initiation error:', err);
    }
  }

  return {
    provider: 'payglocal' as const,
    mode,
    isConfigured,
    merchantId: merchantId || 'PGL_SBX_MID',
    merchantTxnId,
    gid: `gl_${mode === 'live' ? 'live' : 'sbx'}_${crypto.randomBytes(8).toString('hex')}`,
    redirectUrl: '',
    statusUrl: '',
    amount: amountNum,
    currency,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    description: params.description,
  };
}
