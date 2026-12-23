import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildZohoCpaasPayload,
  getZohoCpaasEndpoint,
  normalizeZohoCpaasAuthHeader,
  normalizeZohoCpaasRegion,
  parseSenderIdentity,
  sendZohoCpaasEmail,
} from '../src/server/zoho-cpaas.ts';

test('normalizeZohoCpaasRegion maps known regions and falls back safely to India', () => {
  assert.equal(normalizeZohoCpaasRegion('in'), 'in');
  assert.equal(normalizeZohoCpaasRegion('COM'), 'com');
  assert.equal(normalizeZohoCpaasRegion('eu'), 'eu');
  assert.equal(normalizeZohoCpaasRegion('us'), 'zeptomail_com');
  assert.equal(normalizeZohoCpaasRegion('https://evil.example.com'), 'in');
  assert.equal(getZohoCpaasEndpoint('https://169.254.169.254/latest'), 'https://api.zeptomail.in/v1.1/email');
  assert.equal(getZohoCpaasEndpoint('com'), 'https://cpaas.zoho.com/v1.1/email');
});

test('normalizeZohoCpaasAuthHeader strips quotes and duplicate Zoho-enczapikey prefix', () => {
  assert.equal(normalizeZohoCpaasAuthHeader('abc123token'), 'Zoho-enczapikey abc123token');
  assert.equal(normalizeZohoCpaasAuthHeader('Zoho-enczapikey abc123token'), 'Zoho-enczapikey abc123token');
  assert.equal(normalizeZohoCpaasAuthHeader('"zoho-enczapikey  abc123token "'), 'Zoho-enczapikey abc123token');
  assert.equal(normalizeZohoCpaasAuthHeader('   '), '');
});

test('parseSenderIdentity extracts display name and email address cleanly', () => {
  assert.deepEqual(parseSenderIdentity('VyaparFlow Billing <noreply@example.in>'), {
    name: 'VyaparFlow Billing',
    address: 'noreply@example.in',
  });
  assert.deepEqual(parseSenderIdentity('noreply@example.in', 'Acme GST'), {
    name: 'Acme GST',
    address: 'noreply@example.in',
  });
});

test('buildZohoCpaasPayload produces valid v1.1 body with cc, bcc, reply_to, and client_reference', () => {
  const payload = buildZohoCpaasPayload({
    region: 'in',
    apiKey: 'tok_test',
    fromEmail: 'no-reply@vyaparflow.in',
    fromName: 'VyaparFlow GST',
    to: 'customer@example.com',
    cc: 'ca@example.com, ops@example.com',
    bcc: 'audit@example.com',
    replyTo: 'support@vyaparflow.in',
    subject: 'Tax Invoice\r\nINV-001',
    htmlBody: '<p>Hello</p>',
    clientReference: 'track_123',
  });
  assert.deepEqual(payload['from'], { address: 'no-reply@vyaparflow.in', name: 'VyaparFlow GST' });
  assert.deepEqual(payload['to'], [{ email_address: { address: 'customer@example.com' } }]);
  assert.deepEqual(payload['cc'], [
    { email_address: { address: 'ca@example.com' } },
    { email_address: { address: 'ops@example.com' } },
  ]);
  assert.deepEqual(payload['bcc'], [{ email_address: { address: 'audit@example.com' } }]);
  assert.deepEqual(payload['reply_to'], [{ address: 'support@vyaparflow.in' }]);
  assert.equal(payload['subject'], 'Tax Invoice INV-001');
  assert.equal(payload['client_reference'], 'track_123');
});

test('sendZohoCpaasEmail sends authorized POST and parses request_id and errors cleanly', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  const okResult = await sendZohoCpaasEmail(
    {
      region: 'in',
      apiKey: 'tok_secret_123',
      fromEmail: 'noreply@vyaparflow.in',
      fromName: 'VyaparFlow',
      to: 'buyer@example.com',
      subject: 'Test',
      htmlBody: '<p>OK</p>',
    },
    (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedAuth = String((init?.headers as Record<string, string>)['Authorization'] || '');
      return new Response(JSON.stringify({ request_id: 'req_zoho_001', data: [{ code: 'EM_104', message: 'Email request received' }] }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch,
  );
  assert.equal(okResult.ok, true);
  assert.equal(capturedUrl, 'https://api.zeptomail.in/v1.1/email');
  assert.equal(capturedAuth, 'Zoho-enczapikey tok_secret_123');
  assert.equal(okResult.requestId, 'req_zoho_001');

  const failResult = await sendZohoCpaasEmail(
    {
      region: 'com',
      apiKey: 'tok_bad',
      fromEmail: 'noreply@vyaparflow.in',
      to: 'buyer@example.com',
      subject: 'Test',
      htmlBody: '<p>Fail</p>',
    },
    (async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid API Token' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch,
  );
  assert.equal(failResult.ok, false);
  assert.match(failResult.error || '', /Invalid API Token/);
});
