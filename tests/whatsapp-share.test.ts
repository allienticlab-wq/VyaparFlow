import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWhatsAppHref,
  buildWhatsAppInvoiceMessage,
  getDaysOverdue,
  normalizeWhatsAppPhone,
} from '../src/lib/whatsapp-share.ts';

test('normalizeWhatsAppPhone adds Indian country code for 10-digit numbers and strips symbols', () => {
  assert.equal(normalizeWhatsAppPhone('98450 12345'), '919845012345');
  assert.equal(normalizeWhatsAppPhone('+91-98450-12345'), '919845012345');
  assert.equal(normalizeWhatsAppPhone('14155550199'), '14155550199');
  assert.equal(normalizeWhatsAppPhone('12345'), '');
  assert.equal(normalizeWhatsAppPhone(undefined), '');
});

test('getDaysOverdue computes exact day difference safely', () => {
  assert.equal(getDaysOverdue('2026-12-10', '2026-12-22'), 12);
  assert.equal(getDaysOverdue('2026-12-22', '2026-12-22'), 0);
  assert.equal(getDaysOverdue('2026-12-30', '2026-12-22'), 0);
  assert.equal(getDaysOverdue('', '2026-12-22'), 0);
});

test('buildWhatsAppInvoiceMessage differentiates normal shares and overdue reminders with UPI ID', () => {
  const normalMsg = buildWhatsAppInvoiceMessage({
    orgName: 'Acme Traders',
    customerName: 'Rohan Sharma',
    docNumber: 'INV-101',
    amount: 4500,
    dueDate: '2026-12-30',
    shareUrl: 'https://example.com/?share=abc',
    upiVpa: 'acme@okicici',
  });
  assert.match(normalMsg, /INV-101/);
  assert.match(normalMsg, /acme@okicici/);
  assert.match(normalMsg, /View PDF & Pay Online/);

  const overdueMsg = buildWhatsAppInvoiceMessage({
    orgName: 'Acme Traders',
    customerName: 'Rohan Sharma',
    docNumber: 'INV-099',
    amount: 12000,
    dueDate: '2026-12-12',
    isOverdue: true,
    daysOverdue: 10,
    shareUrl: 'https://example.com/?share=xyz',
    upiVpa: 'acme@okicici',
  });
  assert.match(overdueMsg, /payment reminder/i);
  assert.match(overdueMsg, /10 days overdue/i);
  assert.match(overdueMsg, /acme@okicici/);

  const href = buildWhatsAppHref('9845012345', overdueMsg);
  assert.ok(href.startsWith('https://wa.me/919845012345?text='));
});
