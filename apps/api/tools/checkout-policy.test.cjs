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
  './pricing-rules': load('core/pricing-rules.ts'),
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
    roomTotalVnd: 5500000, discountVnd: 0, rateSnapshot: [{ amountVnd: 1500000 }],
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
    serviceOrder: { count: async () => pending, aggregate: async () => ({ _sum: { totalVnd: 0 } }), updateMany: async () => { effects.push('SERVICES_CANCELLED'); } }, onlineRefundRequest: { count: async () => 0 }, paymentTransaction: { findMany: async () => b.payments },
    physicalRoom: { update: async ({ data }) => { effects.push(data.cleaningStatus); } },
    auditLog: { create: async ({ data }) => { effects.push(data.operation); } },
  };
  const service = new BookingService({ booking: tx.booking, $transaction: async fn => fn(tx) }, {});
  service.get = async () => b;
  return { service, b, effects, tx };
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
  await assert.rejects(service.noteLateArrival(b.code, { expectedArrivalAt: new Date(Date.now() + 2 * 86400000).toISOString(), reason: 'Too late' }, 'staff'), /before the guaranteed room hold expires/);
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


test('new no-show cutoff uses the accepted payment choice, not contact or duplicate funds', () => {
  const base = { status: 'CONFIRMED', ratePlan: 'FLEXIBLE', checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-08'), totalVnd: 5900000, paidVnd: 1500000, roomTotalVnd: 5500000, discountVnd: 0 };
  for (const [rate, choice, paid, deadline, charge] of [
    ['FLEXIBLE', 'DEPOSIT', 1500000, '2026-12-06T07:00:00.000Z', 1500000],
    ['FLEXIBLE', 'FULL', 5900000, '2026-12-08T05:00:00.000Z', 5500000],
    ['NON_REFUNDABLE', 'FULL', 5900000, '2026-12-08T05:00:00.000Z', 5500000],
    ['FLEXIBLE', 'DEPOSIT', 5900000, '2026-12-06T07:00:00.000Z', 1500000],
  ]) {
    const input = { ...base, ratePlan: rate, paidVnd: paid, paymentPolicySnapshot: makePolicy(rate, choice), expectedArrivalAt: new Date('2026-12-20'), lateArrivalNote: 'Contact' };
    const at = new Date(deadline);
    const before = policyLib.arrivalState(input, new Date(+at - 1));
    assert.equal(before.canNoShow, false); assert.equal(before.noShowEligibleAt.toISOString(), deadline);
    const after = policyLib.arrivalState(input, at);
    assert.equal(after.canNoShow, true); assert.equal(after.expired, true); assert.equal(after.canCheckIn, false);
    assert.equal(policyLib.guaranteedRoomCharge(input), charge);
    assert.equal(policyLib.arrivalState({ ...input, status: 'CHECKED_IN' }, at).canNoShow, false);
  }
});
test('one-night deposit cannot hold beyond checkout; insufficient paid amount is an explicit exception', () => {
  const p = makePolicy(); p.checkOutAt = '2026-12-06T05:00:00.000Z';
  const input = { status: 'CONFIRMED', ratePlan: 'FLEXIBLE', checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-06'), totalVnd: 5900000, paidVnd: 1000000, paymentPolicySnapshot: p };
  const state = policyLib.arrivalState(input, new Date(p.checkOutAt));
  assert.equal(state.holdUntil.toISOString(), p.checkOutAt); assert.equal(state.expired, true); assert.equal(state.paymentReviewRequired, true); assert.equal(state.canNoShow, false);
});
test('manual no-show is staff-only, checks time and stale confirmation, retains the room deposit and cancels unfulfilled services', async () => {
  const normal = fixture();
  await assert.rejects(normal.service.noShow(normal.b.code, { reason: 'Not arrived' }), /staff confirmation/);
  await assert.rejects(normal.service.noShow(normal.b.code, { reason: 'Not arrived' }, 'staff'), /deadline/);
  const { service, b, effects } = fixture({ expiredCoverage: true, contacted: true });
  await assert.rejects(service.noShow(b.code, { reason: 'Not arrived', expectedChargeVnd: 1 }, 'staff'), /charge changed/);
  await assert.rejects(service.noShow(b.code, { reason: 'Not arrived', expectedChargeVnd: 1500000, expectedPaidVnd: 1 }, 'staff'), /charge changed/);
  const result = await service.noShow(b.code, { reason: 'Not arrived', expectedChargeVnd: 1500000, expectedPaidVnd: 1500000 }, 'staff');
  assert.equal(result.noShowFeeVnd, 1500000); assert.equal(b.status, 'NO_SHOW'); assert.ok(effects.includes('SERVICES_CANCELLED')); assert.ok(effects.includes('MARK_NO_SHOW')); assert.ok(!effects.includes('DIRTY'));
});
test('new cancellation stops exactly at scheduled check-in, legacy terms are not overwritten', () => {
  const p = makePolicy(); const input = { status: 'CONFIRMED', ratePlan: 'FLEXIBLE', checkIn: new Date('2026-12-05'), checkOut: new Date('2026-12-08'), totalVnd: 5900000, paidVnd: 1500000, paymentPolicySnapshot: p };
  assert.equal(policyLib.arrivalState(input, new Date(Date.parse(p.checkInAt)-1)).canCancel, true);
  assert.equal(policyLib.arrivalState(input, new Date(p.checkInAt)).canCancel, false);
  assert.equal(policyLib.arrivalState({ ...input, paymentPolicySnapshot: { ...p, version: '1.2' } }, new Date(p.checkInAt)).canCancel, true);
  assert.equal(load('core/pricing-rules.ts').bookedPolicy('FLEXIBLE', null).noShowFee, 'FIRST_NIGHT');
});
test('extension quote is read-only, requires in-house, rejects stale prices and retains booking ID on confirmation', async () => {
  const { service, b, tx, effects } = fixture({ status: 'CHECKED_IN' });
  const start = util.hotelToday(); const next = n => new Date(+util.day(start) + n * 86400000).toISOString().slice(0,10);
  b.checkIn = util.day(start); b.checkOut = util.day(next(2)); b.rateSnapshot = [{date:start, amountVnd:1500000},{date:next(1),amountVnd:2000000}];
  let price = 2200000, available = true;
  service.hotel = { freeRooms: async () => available ? [{ id: b.roomId }] : [], quote: async (_,__,dates) => ({ totalVnd: dates.length * price, lines: dates.map(d => ({ date: d.toISOString().slice(0,10), amountVnd: price, source:'BASE' })) }) };
  const dto = { checkOut: next(4) };
  const originalTotal = b.totalVnd;
  const quote = await service.extendQuote(b.code, dto);
  assert.equal(quote.additionalVnd, 4400000); assert.equal(b.totalVnd, originalTotal);
  await assert.rejects(service.extend(b.code, { ...dto, expectedQuoteKey: quote.quoteKey, guestAgreed: false }, 'staff'), /agreement/);
  price += 100000; await assert.rejects(service.extend(b.code, { ...dto, expectedQuoteKey: quote.quoteKey, guestAgreed: true }, 'staff'), /quote changed/);
  available = false; await assert.rejects(service.extendQuote(b.code, dto), /unavailable/);
  available = true; b.status = 'CONFIRMED'; await assert.rejects(service.extendQuote(b.code, dto), /cannot be extended/); b.status = 'CHECKED_IN';
  const fresh = await service.extendQuote(b.code, dto);
  const result = await service.extend(b.code, { ...dto, expectedQuoteKey: fresh.quoteKey, guestAgreed: true }, 'staff');
  assert.equal(result.id, 'b1'); assert.equal(result.status, 'CHECKED_IN'); assert.equal(b.totalVnd, originalTotal + fresh.additionalVnd); assert.equal(b.payments.length, 1); assert.ok(effects.includes('EXTEND_STAY'));
});
