// Run after API build; no live database, credentials or gateway calls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AuthGuard } = require('../dist/common/auth/auth.guard');
const { OnlinePaymentService } = require('../dist/core/online-payment.service');
const { BookingService } = require('../dist/core/booking.service');
const { POLICY_VERSION, isBookablePaymentChannel } = require('../dist/core/payment-policy');
const { hotelToday, day, sha } = require('../dist/core/util');

function guardRequest(path, role, permittedRoles, requiresAuth) {
  const req = { path, headers: role ? { authorization: `Bearer ${role}` } : {} };
  const auth = { verify: async token => ({ id: 'u1', role: token, isActive: true }) };
  const reflector = { getAllAndOverride: key => key === 'permittedRoles' ? permittedRoles : requiresAuth };
  const guard = new AuthGuard(auth, reflector);
  const context = { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => {}, getClass: () => {} };
  return { req, run: () => guard.canActivate(context) };
}

test('protected paths require authentication, including alternate case and trailing slash', async () => {
  for (const path of ['/api/v1/admin', '/api/v1/admin/dashboard', '/api/v1/ADMIN/dashboard/', '/api/v1/me/', '/api/v1/ME/bookings']) {
    await assert.rejects(guardRequest(path).run(), /Bearer access token required/);
  }
});

test('default role restrictions and explicit staff roles are enforced', async () => {
  await assert.rejects(guardRequest('/api/v1/admin/dashboard', 'CUSTOMER').run(), /Insufficient role/);
  await assert.rejects(guardRequest('/api/v1/me', 'ADMIN').run(), /Insufficient role/);
  assert.equal(await guardRequest('/api/v1/me', 'CUSTOMER').run(), true);
  for (const role of ['ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING']) {
    assert.equal(await guardRequest('/api/v1/admin/dashboard', role).run(), true);
  }
  await assert.rejects(guardRequest('/api/v1/admin/staff', 'RECEPTIONIST', ['ADMIN', 'MANAGER']).run(), /Insufficient role/);
});

test('role metadata protects endpoints regardless of prefix; guests retain public flows', async () => {
  await assert.rejects(guardRequest('/api/v1/auth/staff/me', undefined, ['ADMIN']).run(), /Bearer access token required/);
  await assert.rejects(guardRequest('/api/v1/auth/staff/me', 'CUSTOMER', ['ADMIN']).run(), /Insufficient role/);
  for (const path of ['/api/v1/bookings', '/api/v1/bookings/lookup', '/api/v1/payments/vnpay/ipn', '/api/v1/auth/forgot-password', '/api/v1/auth/staff/activate-account', '/api/v1/auth/google']) {
    assert.equal(await guardRequest(path).run(), true);
  }
  const booking = guardRequest('/api/v1/bookings', 'CUSTOMER');
  assert.equal(await booking.run(), true);
  assert.equal(booking.req.user.role, 'CUSTOMER');
});

function sandboxEnv() {
  Object.assign(process.env, { PAYMENT_PROVIDER: 'VNPAY', PAYMENT_MODE: 'sandbox', VNPAY_TMN_CODE: 'TEST1234', VNPAY_HASH_SECRET: 'test-secret', VNPAY_RETURN_URL: 'http://localhost:3000/payment/return', JWT_ACCESS_SECRET: 'test-secret-not-for-deployment-123456789' });
}

test('methods advertises only domestic and international cards; disabled gateway advertises none', () => {
  sandboxEnv();
  const service = new OnlinePaymentService({});
  assert.deepEqual(service.methods().methods, ['VNBANK', 'INTCARD']);
  assert.equal(isBookablePaymentChannel('VNPAYQR'), false);
  assert.equal(isBookablePaymentChannel('INTCARD'), true);
  assert.equal(isBookablePaymentChannel('VNBANK'), true);
  process.env.PAYMENT_PROVIDER = 'disabled';
  assert.deepEqual(service.methods().methods, []);
});

test('new QR booking is rejected before the inventory transaction; existing QR replay survives', async () => {
  sandboxEnv();
  const start = day(hotelToday());
  const end = new Date(start.valueOf() + 86400000).toISOString().slice(0, 10);
  const dto = { checkIn: hotelToday(), checkOut: end, adults: 2, guestEmail: 'guest@example.test', ratePlan: 'FLEXIBLE', guaranteeMode: 'HOLD', paymentChoice: 'FULL', paymentChannel: 'VNPAYQR', policyVersion: POLICY_VERSION, acceptedLocale: 'en', acceptedTerms: true, expectedTotalVnd: 1000000, expectedRateKey: 'quote', clientRequestId: 'legacy' };
  let previous = null;
  const service = new BookingService({ booking: { findMany: async () => [], findUnique: async () => previous }, $transaction: async () => { assert.fail('must not create a new QR order'); } }, {});
  await assert.rejects(service.create(dto), /Payment method is unavailable/);
  previous = { code: 'DGH-OLD', status: 'PENDING', ratePlan: 'FLEXIBLE', paymentPolicySnapshot: null, paymentOrder: { channel: 'VNPAYQR' }, payments: [], guest: { name: 'Guest', email: dto.guestEmail }, totalVnd: 1000000, payloadHash: sha(JSON.stringify({ ...dto, guestEmail: dto.guestEmail.toLowerCase(), customerId: null, actorId: null })) };
  const replay = await service.create(dto);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.paymentOrder.channel, 'VNPAYQR');
});
