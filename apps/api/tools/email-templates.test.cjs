const { test } = require('node:test');
const assert = require('node:assert/strict');
const { authEmail, renderEmail } = require('../dist/core/email-template');
const { bookingEmail, refundEmail } = require('../dist/core/transaction-email');
const { encodeEmail, transactionEmailsEnabled, transactionRecipientAllowed } = require('../dist/core/email-delivery');
const { bookingLookupToken, sha } = require('../dist/core/util');
const { BookingMaintenanceService } = require('../dist/core/booking-maintenance.service');
Object.assign(process.env, {
  CUSTOMER_RESET_URL: 'https://example.test/account', JWT_ACCESS_SECRET: 'email-test-secret-only-123456789012345',
  GMAIL_CLIENT_ID: 'test', GMAIL_CLIENT_SECRET: 'test', GMAIL_REFRESH_TOKEN: 'test', GMAIL_SENDER_EMAIL: 'sender@example.test',
  TRANSACTION_EMAIL_ENABLED: 'true', PAYMENT_TEST_EMAIL_RECIPIENT: 'guest@example.test',
});
function fixture() {
  const code = 'DGH-EXAMPLE', clientRequestId = 'request-1';
  return { id: 'b1', code, clientRequestId, lookupTokenHash: sha(bookingLookupToken(code, clientRequestId)), status: 'CONFIRMED',
    guest: { name: '<Guest & Co>', email: 'guest@example.test', phone: null }, roomType: { nameEn: 'Grand Suite' },
    checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-06'), adults: 2, children: 0, ratePlan: 'FLEXIBLE',
    roomTotalVnd: 6900000, discountVnd: 0, extraTotalVnd: 280000, totalVnd: 7180000, cancelFeeVnd: 0,
    ratePolicySnapshot: null, paymentPolicySnapshot: null, adjustments: [], services: [{ quantity: 1, totalVnd: 280000, status: 'REQUESTED', service: { name: 'Breakfast' } }],
    paymentOrder: { provider: 'VNPAY', status: 'SUCCEEDED', transactionRef: '1234' },
    payments: [{ kind: 'PAYMENT', method: 'VNPAY', amountVnd: 6900000, createdAt: new Date('2026-11-30'), reference: '1234' }],
  };
}
function mockWorker(b, refund, allowClaim = true) {
  const results = [];
  const db = {
    booking: { findMany: async () => [{ id: b.id }], updateMany: async ({ data }) => { results.push(data.confirmationEmailState); return { count: allowClaim ? 1 : 0 }; }, findUniqueOrThrow: async () => b },
    paymentTransaction: { findMany: async () => [{ id: refund.id }], updateMany: async ({ data }) => { results.push(data.refundEmailState); return { count: allowClaim ? 1 : 0 }; }, findUniqueOrThrow: async () => ({ ...refund, booking: b }) },
  };
  return { worker: new BookingMaintenanceService({}, db), results };
}
test('all 3 auth templates are English and preserve exact action URL', () => {
  for (const purpose of ['customer-password-reset', 'staff-password-reset', 'staff-activation']) {
    const url = 'https://example.test/account#resetToken=token';
    const content = authEmail(purpose, url);
    const { html, text } = renderEmail(content);
    assert.match(html, /lang="en"/); assert.ok(text.includes(url)); assert.ok(html.includes(url));
    assert.match(text, purpose === 'staff-activation' ? /24 hours/ : /20 minutes/);
  }
});
test('booking deposit, full and unpaid states follow actual ledger; escape HTML', () => {
  const b = fixture(); const partial = renderEmail(bookingEmail(b));
  assert.match(partial.text, /Partially paid/); assert.match(partial.text, /Balance due at check-in: 280,000 VND/);
  assert.ok(partial.html.includes('&lt;Guest &amp; Co&gt;')); assert.ok(!partial.html.includes('<Guest & Co>'));
  b.payments[0].amountVnd = b.totalVnd; assert.match(renderEmail(bookingEmail(b)).text, /Paid in full/);
  b.payments = []; assert.match(renderEmail(bookingEmail(b)).text, /Payment due/);
});
test('refund amount is the actual ledger entry, not the entire booking; no bank arrival promise', () => {
  const b = fixture(); const r = { id: 'refund1', kind: 'REFUND', method: 'VNPAY', amountVnd: 1000000, reference: '456', createdAt: new Date('2026-12-01') };
  b.payments.push(r); const content = refundEmail(b, r);
  assert.equal(content.amount.value, '1,000,000 VND'); assert.match(renderEmail(content).text, /Net payments retained: 5,900,000 VND/);
  assert.match(content.note, /depends on your bank/);
});
test('MIME contains plain text, responsive HTML and matching inline PNG', () => {
  const raw = Buffer.from(encodeEmail('sender@example.test', 'guest@example.test', bookingEmail(fixture())), 'base64url').toString();
  assert.match(raw, /multipart\/alternative/); assert.match(raw, /multipart\/related/); assert.match(raw, /Content-ID: <dylan-logo>/);
  const html = Buffer.from(raw.match(/Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/)[1], 'base64').toString();
  assert.match(html, /cid:dylan-logo/); assert.match(html, /max-width:600px/); assert.match(html, /max-width:480px/);
  assert.throws(() => encodeEmail('sender@example.test', 'guest@example.test\r\nBcc:bad@example.test', bookingEmail(fixture())));
});
test('test recipient restriction and explicit all-guest opt-in', () => {
  assert.equal(transactionRecipientAllowed('guest@example.test'), true); assert.equal(transactionRecipientAllowed('other@example.test'), false);
  delete process.env.PAYMENT_TEST_EMAIL_RECIPIENT; assert.equal(transactionRecipientAllowed('other@example.test'), true);
  delete process.env.TRANSACTION_EMAIL_ENABLED; assert.equal(transactionEmailsEnabled(), false);
  process.env.TRANSACTION_EMAIL_ENABLED = 'true'; process.env.PAYMENT_TEST_EMAIL_RECIPIENT = 'guest@example.test';
});
test('worker sends only claimed records, marks failures without changing finance or booking state', async (t) => {
  const b = fixture(); const refund = { id: 'r1', kind: 'REFUND', method: 'VNPAY', amountVnd: 1000000, reference: '456', createdAt: new Date('2026-12-01') }; b.payments.push(refund);
  let calls = 0; const fetch = globalThis.fetch; t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async (url) => { calls++; return url.includes('oauth2') ? Response.json({ access_token: 'token' }) : Response.json({}, { status: 403 }); };
  const x = mockWorker(b, refund); await x.worker.sendConfirmations(); await x.worker.sendRefunds();
  assert.deepEqual(x.results, ['PROCESSING', 'REVIEW_REQUIRED', 'PROCESSING', 'REVIEW_REQUIRED']); assert.equal(b.status, 'CONFIRMED'); assert.equal(calls, 4);
  const noClaim = mockWorker(b, refund, false); await noClaim.worker.sendConfirmations(); await noClaim.worker.sendRefunds(); assert.equal(calls, 4);
  b.status = 'CANCELLED'; const cancelled = mockWorker(b, refund); await cancelled.worker.sendConfirmations(); assert.deepEqual(cancelled.results, ['PROCESSING', 'SKIPPED']); assert.equal(calls, 4);
});
