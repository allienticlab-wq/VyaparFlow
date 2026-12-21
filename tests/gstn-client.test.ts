import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateSandboxGstnToken,
  isPrivateOrReservedIp,
  validateGstnBaseUrlSyntax,
} from '../src/server/gstn-client.ts';

test('validateGstnBaseUrlSyntax accepts clean HTTPS GSTN/GSP base URLs and strips trailing slashes', () => {
  const r1 = validateGstnBaseUrlSyntax('https://devapi.gstsystem.co.in/');
  assert.equal(r1.ok, true);
  assert.equal(r1.normalizedUrl, 'https://devapi.gstsystem.co.in');
  assert.equal(r1.hostname, 'devapi.gstsystem.co.in');

  const r2 = validateGstnBaseUrlSyntax('https://gsp.example.in/test/enriched///');
  assert.equal(r2.ok, true);
  assert.equal(r2.normalizedUrl, 'https://gsp.example.in/test/enriched');

  const empty = validateGstnBaseUrlSyntax('');
  assert.equal(empty.ok, true);
  assert.equal(empty.normalizedUrl, '');
});

test('validateGstnBaseUrlSyntax rejects non-HTTPS, local, private, metadata, credentialed, and query URLs', () => {
  assert.equal(validateGstnBaseUrlSyntax('http://devapi.gstsystem.co.in').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://localhost:3000').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://127.0.0.1/api').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://10.0.0.5/gstn').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://192.168.1.10/gstn').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://metadata.google.internal/computeMetadata').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://user:pass@devapi.gstsystem.co.in').ok, false);
  assert.equal(validateGstnBaseUrlSyntax('https://devapi.gstsystem.co.in?foo=bar').ok, false);
});

test('isPrivateOrReservedIp correctly identifies IPv4 and IPv6 restricted ranges', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.20.30.40'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('generateSandboxGstnToken returns a 6-hour token and masked SEK', () => {
  const before = Date.now();
  const sim = generateSandboxGstnToken('29ABCDE1234F1Z5', 'demo_taxpayer');
  assert.ok(sim.token.startsWith('SBXTOK'));
  assert.ok(sim.sekMasked.startsWith('••••••••'));
  assert.ok(sim.expiresAt.getTime() > before + 5 * 60 * 60 * 1000);
});
