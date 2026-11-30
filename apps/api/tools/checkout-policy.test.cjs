// Runs without a database or built Nest workspace: node --test tools/checkout-policy.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const nest = {
  Injectable: () => target => target,
  BadRequestException: Error,
  ConflictException: Error,
  NotFoundException: Error,
  ForbiddenException: Error,
};
function load(relative, dependencies = {}) {
  const filename = path.join(__dirname, '../src', relative);
  const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
  });
  assert.equal(result.diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(name => dependencies[name] ?? {}, mod, mod.exports);
  return mod.exports;
}
const policyLib = load('core/payment-policy.ts');
const util = load('core/util.ts', { '@nestjs/common': nest, 'node:crypto': require('node:crypto') });
const { BookingService } = load('core/booking.service.ts', {
  '@nestjs/common': nest,
  '../generated/prisma/client': { Prisma: { TransactionIsolationLevel: { Serializable: 'Serializable' } } },
  './util': util,
  './payment-policy': policyLib,
});
const { bookingEmail } = load('core/transaction-email.ts', {
  './payment-policy': policyLib,
  './pricing-rules': load('core/pricing-rules.ts'),
  './util': util,
});
const { paymentPolicy, snapshot, checkInRequiredVnd, lateArrivalLimit, POLICY_VERSION } = policyLib;
function makePolicy(rate = 'FLEXIBLE', choice = 'DEPOSIT') {
  return paymentPolicy({
    lines: [{ amountVnd: 1500000 }, { amountVnd: 2000000 }, { amountVnd: 2000000 }], discount: 0, total: 5900000,
    rate, choice, checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-08'), checkInTime: '14:00', checkOutTime: '12:00', freeHours: rate === 'FLEXIBLE' ? 48 : null
  });
}
function fixture({ policy = makePolicy(), paid = 1500000, rate = 'FLEXIBLE', status = 'CONFIRMED', pending = 0, inspected = true, contacted = false, expiredCoverage = false } = {}) {
  const now = Date.now();
  const b = {
    id: 'b1', code: 'DGH-TEST', roomId: 'r1', roomTypeId: 'rt1', status, totalVnd: 5900000, ratePlan: rate,
    checkIn: util.day(util.hotelToday()), checkOut: new Date(now + 3 * 86400000),
    noShowDeadlineAt: new Date(now + 12 * 3600000), expectedArrivalAt: null, lateArrivalNote: contacted ? 'Called reception' : null,
    paymentPolicySnapshot: policy ? { ...policy, checkInAt: new Date(now - (expiredCoverage ? 2 * 86400000 : 3600000)).toISOString(), checkOutAt: new Date(now + 3 * 86400000).toISOString() } : null,
    room: { number: '101', cleaningStatus: inspected ? 'INSPECTED' : 'DIRTY', sellable: true }, payments: [{ kind: 'PAYMENT', amountVnd: paid }]
  };
  const effects = [];
  const tx = {
    $queryRaw: async () => [],
    booking: {
      findUnique: async () => b, findUniqueOrThrow: async () => b, count: async () => 0,
      update: async ({ data }) => { Object.assign(b, data); effects.push(data.status); return b; },
      updateMany: async ({ data }) => { Object.assign(b, data); effects.push(data.status); return { count: 1 }; }
    },
    maintenanceBlock: { count: async () => 0 },
    serviceOrder: { count: async () => pending }, paymentTransaction: { findMany: async () => b.payments },
    physicalRoom: { update: async ({ data }) => { effects.push(data.cleaningStatus); } },
    auditLog: { create: async ({ data }) => { effects.push(data.operation); } },
  };
  const service = new BookingService({ booking: tx.booking, $transaction: async fn => fn(tx) }, {});
  service.get = async () => b;
  return { service, b, effects };
}

test('new Flexible deposit and full payment use checkout; non-refundable keeps full prepayment', () => {
  const flex = makePolicy();
  assert.equal(flex.version, POLICY_VERSION);
  assert.equal(flex.balanceDue, 'CHECK_OUT');
  assert.equal(flex.payNowVnd, 1500000);
  assert.equal(makePolicy('FLEXIBLE', 'FULL').payNowVnd, 5900000);
  const nonref = makePolicy('NON_REFUNDABLE');
  assert.equal(nonref.balanceDue, 'CHECK_IN');
  assert.equal(nonref.payNowVnd, 5900000);
  assert.equal(checkInRequiredVnd(nonref, 5900000), 5900000);
});
test('prior snapshots still parse and require full balance; no policy retains legacy behavior', () => {
  for (const version of ['1.0', '1.1']) {
    const old = snapshot({ ...makePolicy(), version, balanceDue: 'CHECK_IN' });
    assert.equal(checkInRequiredVnd(old, 5900000), 5900000);
  }
  assert.equal(checkInRequiredVnd(null, 5900000), 0);
  assert.equal(checkInRequiredVnd(makePolicy(), 1000000), 1000000);
});
test('new Flexible can check in with deposit only but cannot check out until all charges are paid', async () => {
  const { service, b, effects } = fixture();
  await service.checkIn(b.code, 'staff');
  assert.equal(b.status, 'CHECKED_IN');
  assert.ok(effects.includes('CHECK_IN'));
  await assert.rejects(service.checkOut(b.code, 'staff'), /Outstanding folio balance: 4400000/);
  b.totalVnd += 280000; // service added during stay
  b.payments.push({ kind: 'PAYMENT', amountVnd: 4680000 });
  const result = await service.checkOut(b.code, 'staff');
  assert.equal(result.status, 'CHECKED_OUT');
  assert.equal(result.folioBalanceVnd, 0);
  assert.ok(effects.includes('DIRTY'));
});
test('insufficient deposit, dirty room and expired arrival coverage remain blocked', async () => {
  for (const [options, pattern] of [[{ paid: 1499999 }, /required deposit/], [{ inspected: false }, /not inspected/], [{ contacted: true, expiredCoverage: true }, /coverage has expired/]]) {
    const { service, b } = fixture(options);
    await assert.rejects(service.checkIn(b.code, 'staff'), pattern);
    assert.equal(b.status, 'CONFIRMED');
  }
});
test('old bookings and non-refundable still require full balance at arrival', async () => {
  for (const policy of [{ ...makePolicy(), version: '1.0', balanceDue: 'CHECK_IN' }, { ...makePolicy(), version: '1.1', balanceDue: 'CHECK_IN' }, makePolicy('NON_REFUNDABLE')]) {
    const { service, b } = fixture({ policy });
    await assert.rejects(service.checkIn(b.code, 'staff'), /outstanding balance/);
    b.payments[0].amountVnd = b.totalVnd;
    await service.checkIn(b.code, 'staff');
    assert.equal(b.status, 'CHECKED_IN');
  }
});
test('checkout rejects unresolved service orders even when full amount was paid', async () => {
  const { service, b } = fixture({ status: 'CHECKED_IN', pending: 1, paid: 5900000 });
  await assert.rejects(service.checkOut(b.code, 'staff'), /pending service orders/);
});
test('late arrival coverage unchanged for new and previous Flexible payment snapshots', () => {
  const p = makePolicy();
  const base = { ratePlan: 'FLEXIBLE', checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-08'), totalVnd: 5900000, paidVnd: 1500000 };
  const limit = lateArrivalLimit({ ...base, paymentPolicySnapshot: p });
  assert.equal(limit.toISOString(), '2026-12-06T07:00:00.000Z');
  assert.equal(lateArrivalLimit({ ...base, paymentPolicySnapshot: { ...p, version: '1.1', balanceDue: 'CHECK_IN' } }).toISOString(), limit.toISOString());
});
test('arrival update uses the same contact and agreed-arrival service; rejects dates outside coverage', async () => {
  const { service, b, effects } = fixture();
  await service.noteLateArrival(b.code, { contactMethod: 'PHONE', reason: 'Flight delayed' }, 'staff');
  assert.equal(b.expectedArrivalAt, null);
  assert.ok(effects.includes('ARRIVAL_CONTACT_RECORDED'));
  const expected = new Date(Date.now() + 3600000);
  await service.noteLateArrival(b.code, { expectedArrivalAt: expected.toISOString(), reason: 'Agreed arrival' }, 'staff');
  assert.equal(b.expectedArrivalAt.toISOString(), expected.toISOString());
  assert.ok(effects.includes('EXPECTED_LATE_ARRIVAL'));
  await service.noteLateArrival(b.code, { reason: 'Called again' }, 'staff');
  assert.equal(b.expectedArrivalAt.toISOString(), expected.toISOString());
  await assert.rejects(service.noteLateArrival(b.code, { expectedArrivalAt: new Date(Date.now() + 2 * 86400000).toISOString(), reason: 'Too late' }, 'staff'), /exceeds paid room-night coverage/);
});
test('confirmation email shows the accepted balance deadline, with legacy fallback', () => {
  process.env.JWT_ACCESS_SECRET = 'test-only-secret-not-used-in-production';
  process.env.CUSTOMER_RESET_URL = 'https://example.test/account';
  const code = 'DGH-TEST', clientRequestId = 'req1';
  const b = { code, clientRequestId, lookupTokenHash: util.sha(util.bookingLookupToken(code, clientRequestId)), status: 'CONFIRMED', guest: { name: 'Guest', email: 'guest@example.test', phone: null }, roomType: { nameEn: 'Deluxe' }, ratePlan: 'FLEXIBLE', ratePolicySnapshot: null, checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-08'), adults: 2, children: 0, totalVnd: 5900000, roomTotalVnd: 5500000, discountVnd: 0, extraTotalVnd: 400000, adjustments: [], services: [], payments: [{ kind: 'PAYMENT', method: 'VNPAY', amountVnd: 1500000 }] };
  for (const [paymentPolicySnapshot, expected] of [[makePolicy(), 'Balance due at check-out'], [{ ...makePolicy(), version: '1.1', balanceDue: 'CHECK_IN' }, 'Balance due at check-in'], [null, 'Balance due at check-in']]) {
    assert.deepEqual(bookingEmail({ ...b, paymentPolicySnapshot }).amount.rows[2], [expected, '4,400,000 VND']);
  }
});
