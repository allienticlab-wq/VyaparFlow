import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import {
  buildPayglocalCheckoutSession,
  buildPayuCheckoutSession,
  classifyPayuStatus,
  computePayglocalRequestDigest,
  computePayuRequestHash,
  isInstantGatewayMode,
  normalizeGatewayProvider,
  parsePayuIpnPayload,
  verifyPayglocalWebhookSignature,
  verifyPayuResponseHash,
  verifyZohoWebhookSignature,
  type ResolvedOrgIntegrations,
} from '../src/server/payment-sdks.ts';

const baseIntegrations: ResolvedOrgIntegrations = {
  payuEnabled: true,
  payuMode: 'sandbox',
  payuMerchantKey: '',
  payuMerchantSalt: '',
  zohoEnabled: true,
  zohoMode: 'sandbox',
  zohoAccountId: '',
  zohoApiKey: '',
  zohoWebhookSecret: '',
  payglocalEnabled: true,
  payglocalMode: 'sandbox',
  payglocalMerchantId: '',
  payglocalApiKey: '',
  payglocalWebhookSecret: '',
  emailProvider: 'sandbox',
  smtpHost: '',
  smtpPort: 587,
  smtpUser: '',
  smtpPass: '',
  smtpFrom: '',
  resendApiKey: '',
  zohoCpaasRegion: 'in',
  zohoCpaasApiKey: '',
  zohoCpaasFromEmail: '',
  zohoCpaasFromName: '',
  irpEnabled: true,
  irpMode: 'sandbox',
  irpClientId: '',
  irpClientSecret: '',
  gstnEnabled: true,
  gstnMode: 'sandbox',
  gstnBaseUrl: '',
  gstnUsername: '',
  gstnClientId: '',
  gstnClientSecret: '',
  gstnAppKey: '',
  gstnAuthToken: '',
  gstnTokenExpiresAt: null,
  gstnLastAuthStatus: '',
  gstnLastAuthAt: null,
  gstnLastAuthMessage: '',
  gstnLastAuthLatencyMs: 0,
};

test('gateway provider helpers allow only payu, zoho_payments, and payglocal', () => {
  assert.equal(normalizeGatewayProvider('payu'), 'payu');
  assert.equal(normalizeGatewayProvider('zoho_payments'), 'zoho_payments');
  assert.equal(normalizeGatewayProvider('payglocal'), 'payglocal');
  assert.equal(normalizeGatewayProvider('razorpay'), 'payu');
  assert.equal(normalizeGatewayProvider('cashfree'), 'payu');
  assert.equal(normalizeGatewayProvider('stripe'), 'payu');
  assert.equal(isInstantGatewayMode('payu'), true);
  assert.equal(isInstantGatewayMode('zoho_payments'), true);
  assert.equal(isInstantGatewayMode('payglocal'), true);
  assert.equal(isInstantGatewayMode('razorpay'), false);
  assert.equal(isInstantGatewayMode('cashfree'), false);
  assert.equal(isInstantGatewayMode('stripe'), false);
});

test('verifyPayuResponseHash validates standard, udf1-udf10, and additionalCharges reverse SHA-512 hashes', () => {
  const key = 'gtKFFx';
  const salt = 'eCwWELxi';
  const base = {
    key,
    txnid: 'VF42_M1ABC',
    amount: '1250.00',
    productinfo: 'Invoice INV-2026-0042',
    firstname: 'Acme',
    email: 'accounts@acme.in',
    status: 'success',
    udf1: '7',
    udf2: '42',
    udf3: 'INV-2026-0042',
  };

  const rawReverse = [
    salt,
    base.status,
    '', '', '', '', '', '', '',
    base.udf3,
    base.udf2,
    base.udf1,
    base.email,
    base.firstname,
    base.productinfo,
    base.amount,
    base.txnid,
    base.key,
  ].join('|');
  const validHash = crypto.createHash('sha512').update(rawReverse).digest('hex');

  assert.equal(
    verifyPayuResponseHash({ ...base, expectedKey: key, salt, receivedHash: validHash }),
    true,
  );
  // Tampered amount rejected
  assert.equal(
    verifyPayuResponseHash({ ...base, amount: '1.00', expectedKey: key, salt, receivedHash: validHash }),
    false,
  );
  // Mismatched merchant key rejected
  assert.equal(
    verifyPayuResponseHash({ ...base, expectedKey: 'otherKey', salt, receivedHash: validHash }),
    false,
  );
  // Wrong salt rejected
  assert.equal(
    verifyPayuResponseHash({ ...base, expectedKey: key, salt: 'wrongSalt', receivedHash: validHash }),
    false,
  );
  // Empty hash rejected
  assert.equal(
    verifyPayuResponseHash({ ...base, expectedKey: key, salt, receivedHash: '' }),
    false,
  );

  // PayU additionalCharges (convenience fee) reverse hash format
  const additionalCharges = '18.50';
  const chargedHash = crypto
    .createHash('sha512')
    .update(`${additionalCharges}|${rawReverse}`)
    .digest('hex');
  assert.equal(
    verifyPayuResponseHash({
      ...base,
      expectedKey: key,
      salt,
      additionalCharges,
      receivedHash: chargedHash,
    }),
    true,
  );
  assert.equal(
    verifyPayuResponseHash({ ...base, expectedKey: key, salt, receivedHash: chargedHash }),
    false,
  );
});

test('computePayuRequestHash and buildPayuCheckoutSession include udf fields consistently', () => {
  const session = buildPayuCheckoutSession({
    integrations: {
      ...baseIntegrations,
      payuMerchantKey: 'TESTKEY',
      payuMerchantSalt: 'TESTSALT',
    },
    txnid: 'VF42_XYZ',
    amount: 500,
    productinfo: 'Invoice INV-42',
    firstname: 'Priya',
    email: 'priya@example.in',
    phone: '9876543210',
    callbackBaseUrl: 'https://example.in',
    udf1: '7',
    udf2: '42',
    udf3: 'INV-42',
  });
  const expectedHash = computePayuRequestHash({
    key: 'TESTKEY',
    txnid: 'VF42_XYZ',
    amount: '500.00',
    productinfo: 'Invoice INV-42',
    firstname: 'Priya',
    email: 'priya@example.in',
    udf1: '7',
    udf2: '42',
    udf3: 'INV-42',
    salt: 'TESTSALT',
  });

  assert.equal(session.fields.hash, expectedHash);
  assert.equal(session.fields.udf1, '7');
  assert.equal(session.fields.udf2, '42');
  assert.equal(session.fields.udf3, 'INV-42');
  assert.equal(session.fields.surl, 'https://example.in/api/webhooks/payu');
});

test('parsePayuIpnPayload resolves invoice references, amounts, and idempotent event IDs', () => {
  const fromTxn = parsePayuIpnPayload(
    {
      key: 'gtKFFx',
      txnid: 'VF42_M1ABC',
      mihpayid: '403993715523456789',
      status: 'success',
      amount: '1250.00',
      additional_charges: '10.00',
      mode: 'UPI',
      bank_ref_num: 'UTR123456',
      udf1: '7',
      hash: 'abcd',
    },
    'key=gtKFFx&txnid=VF42_M1ABC&status=success&amount=1250.00',
  );
  assert.equal(fromTxn.invoiceId, 42);
  assert.equal(fromTxn.orgId, 7);
  assert.equal(fromTxn.amount, 1250);
  assert.equal(fromTxn.additionalCharges, '10.00');
  assert.equal(fromTxn.statusCategory, 'success');
  assert.equal(fromTxn.eventId, 'payu:403993715523456789:success:1250.00');

  const fromUdf = parsePayuIpnPayload({
    txnid: 'CUSTOM_LINK_99',
    status: 'failed',
    amount: '300.5',
    udf1: '9',
    udf2: '88',
  });
  assert.equal(fromUdf.orgId, 9);
  assert.equal(fromUdf.invoiceId, 88);
  assert.equal(fromUdf.statusCategory, 'failure');
  assert.equal(fromUdf.amount, 300.5);

  assert.equal(classifyPayuStatus('captured'), 'success');
  assert.equal(classifyPayuStatus('bounced'), 'failure');
  assert.equal(classifyPayuStatus('auto_refund'), 'refund');
  assert.equal(classifyPayuStatus('pending'), 'pending');
});

test('verifyPayglocalWebhookSignature validates base64 and hex HMAC-SHA256 digests', () => {
  const secret = 'pgl_whsec_test_123';
  const rawBody = JSON.stringify({ gid: 'gl_123', status: 'CAPTURED', merchantTxnId: 'PGL_7_42_ABC' });
  const base64Sig = computePayglocalRequestDigest(rawBody, secret);
  const hexSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyPayglocalWebhookSignature(rawBody, base64Sig, secret), true);
  assert.equal(verifyPayglocalWebhookSignature(rawBody, hexSig, secret), true);
  assert.equal(verifyPayglocalWebhookSignature(`${rawBody} `, base64Sig, secret), false);
  assert.equal(verifyPayglocalWebhookSignature(rawBody, '', secret), false);
  assert.equal(verifyPayglocalWebhookSignature(rawBody, base64Sig, 'wrong'), false);
});

test('verifyZohoWebhookSignature validates raw payload HMAC-SHA256 hex', () => {
  const secret = 'zoho_whsec_456';
  const rawBody = JSON.stringify({ invoiceNumber: 'INV-001', orgId: 1 });
  const sig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyZohoWebhookSignature(rawBody, sig, secret), true);
  assert.equal(verifyZohoWebhookSignature(`${rawBody}x`, sig, secret), false);
});

test('buildPayglocalCheckoutSession creates valid sandbox session', async () => {
  const session = await buildPayglocalCheckoutSession({
    integrations: baseIntegrations,
    invoiceId: 42,
    orgId: 7,
    invoiceNumber: 'INV-2026-0042',
    amount: 1499.5,
    currency: 'inr',
    customerName: 'Acme Traders',
    customerEmail: 'accounts@acme.in',
    description: 'Invoice INV-2026-0042',
    callbackBaseUrl: 'https://example.in',
  });

  assert.equal(session.provider, 'payglocal');
  assert.equal(session.mode, 'sandbox');
  assert.equal(session.isConfigured, false);
  assert.equal(session.amount, 1499.5);
  assert.equal(session.currency, 'INR');
  assert.match(session.merchantTxnId, /^PGL_7_42_/);
  assert.match(session.gid, /^gl_sbx_/);
});
