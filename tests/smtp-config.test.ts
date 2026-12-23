import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanEnvValue,
  resolveEffectiveEmailProvider,
  resolveServerSmtpEnv,
} from '../src/server/payment-sdks.ts';
import {
  extractEmailAddress,
  formatSmtpFromHeader,
} from '../src/server/mailer.ts';

test('cleanEnvValue trims whitespace and removes matching outer quotes', () => {
  assert.equal(cleanEnvValue('  "smtp.zeptomail.in"  '), 'smtp.zeptomail.in');
  assert.equal(cleanEnvValue("'emailapikey'"), 'emailapikey');
  assert.equal(cleanEnvValue('  plain-value '), 'plain-value');
  assert.equal(cleanEnvValue(undefined), '');
});

test('resolveServerSmtpEnv supports ZOHO_CPAAS_SMTP_* and SMTP_* with ZeptoMail defaults', () => {
  const fromStandard = resolveServerSmtpEnv({
    SMTP_HOST: '"smtp.zeptomail.in"',
    SMTP_PORT: '465',
    SMTP_PASS: 'tok_test_123',
    SMTP_FROM: 'no-reply@vyaparflow.allienticlab.in',
  });
  assert.equal(fromStandard.host, 'smtp.zeptomail.in');
  assert.equal(fromStandard.port, 465);
  assert.equal(fromStandard.user, 'emailapikey');
  assert.equal(fromStandard.pass, 'tok_test_123');
  assert.equal(fromStandard.from, 'no-reply@vyaparflow.allienticlab.in');
  assert.equal(fromStandard.configured, true);

  const fromPrefixed = resolveServerSmtpEnv({
    ZOHO_CPAAS_SMTP_HOST: 'smtp.zeptomail.eu',
    ZOHO_CPAAS_SMTP_PORT: '587',
    ZOHO_CPAAS_SMTP_USER: 'customuser',
    ZOHO_CPAAS_SMTP_PASS: 'tok_eu_456',
    ZOHO_CPAAS_SMTP_FROM: 'billing@example.in',
    SMTP_HOST: 'ignored.example.com',
  });
  assert.equal(fromPrefixed.host, 'smtp.zeptomail.eu');
  assert.equal(fromPrefixed.port, 587);
  assert.equal(fromPrefixed.user, 'customuser');
  assert.equal(fromPrefixed.configured, true);
});

test('resolveEffectiveEmailProvider prioritizes SMTP for server-wide admin and user mail', () => {
  // Org defaults to sandbox, platform defaults to sandbox, server SMTP env is set -> smtp
  assert.equal(
    resolveEffectiveEmailProvider({
      orgProvider: 'sandbox',
      platformProvider: 'sandbox',
      envProvider: 'smtp',
      hasSmtpCreds: true,
      hasZohoApiCreds: true,
      hasResendCreds: true,
    }),
    'smtp',
  );

  // Even without EMAIL_PROVIDER env, auto-detect chooses SMTP first when SMTP is configured
  assert.equal(
    resolveEffectiveEmailProvider({
      orgProvider: 'sandbox',
      platformProvider: 'sandbox',
      envProvider: '',
      hasSmtpCreds: true,
      hasZohoApiCreds: true,
      hasResendCreds: true,
    }),
    'smtp',
  );

  // Org explicitly selected zoho_cpaas WITHOUT API key falls back to platform/server SMTP
  assert.equal(
    resolveEffectiveEmailProvider({
      orgProvider: 'zoho_cpaas',
      platformProvider: 'smtp',
      envProvider: '',
      hasSmtpCreds: true,
      hasZohoApiCreds: false,
      hasResendCreds: false,
    }),
    'smtp',
  );

  // Explicit platform API choice with valid creds is still respected
  assert.equal(
    resolveEffectiveEmailProvider({
      orgProvider: 'sandbox',
      platformProvider: 'zoho_cpaas',
      envProvider: 'smtp',
      hasSmtpCreds: true,
      hasZohoApiCreds: true,
      hasResendCreds: false,
    }),
    'zoho_cpaas',
  );
});

test('extractEmailAddress and formatSmtpFromHeader prevent invalid or double-wrapped headers', () => {
  assert.equal(extractEmailAddress('VyaparFlow <no-reply@vyaparflow.allienticlab.in>'), 'no-reply@vyaparflow.allienticlab.in');
  assert.equal(extractEmailAddress('no-reply@vyaparflow.allienticlab.in'), 'no-reply@vyaparflow.allienticlab.in');
  assert.equal(extractEmailAddress('emailapikey'), '');

  assert.equal(
    formatSmtpFromHeader('no-reply@vyaparflow.allienticlab.in', 'VyaparFlow GST'),
    '"VyaparFlow GST" <no-reply@vyaparflow.allienticlab.in>',
  );
  assert.equal(
    formatSmtpFromHeader('"Acme Billing" <billing@acme.in>', 'VyaparFlow GST'),
    '"Acme Billing" <billing@acme.in>',
  );
});
