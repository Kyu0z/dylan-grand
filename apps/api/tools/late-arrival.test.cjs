const { test } = require('node:test');
const assert = require('node:assert/strict');
const { paymentPolicy, lateArrivalLimit, noShowDeadline, effectiveNoShowDeadline, snapshot, netRoomNightTotals } = require('../dist/core/payment-policy');
const { BookingService } = require('../dist/core/booking.service');
const input = { lines: [{ amountVnd: 3000000 }, { amountVnd: 2000000 }, { amountVnd: 1000000 }], discount: 600000, total: 5700000, rate: 'FLEXIBLE', checkIn: new Date('2099-12-10'), checkOut: new Date('2099-12-13'), checkInTime: '14:00', checkOutTime: '12:00', freeHours: 48 };
const p = paymentPolicy(input);
const base = { ratePlan: 'FLEXIBLE', paymentPolicySnapshot: p, checkIn: input.checkIn, checkOut: input.checkOut, totalVnd: input.total };
const limit = (paidVnd, extra = {}) => lateArrivalLimit({ ...base, paidVnd, ...extra }).toISOString();
test('net nightly thresholds conserve the discount and ignore extras', () => {
  assert.deepEqual(netRoomNightTotals(input.lines, input.discount), [2700000, 4500000, 5400000]);
  assert.equal(p.firstNightAmountVnd, 2700000);
  assert.equal(p.version, '1.1');
});
test('Flexible deposit covers one night; a partial second night does not extend it', () => {
  assert.equal(limit(2700000), '2099-12-11T07:00:00.000Z');
  assert.equal(limit(4499999), '2099-12-11T07:00:00.000Z');
});
test('cleared supplemental payment covers more nights; checkout caps all coverage', () => {
  assert.equal(limit(4500000), '2099-12-12T07:00:00.000Z');
  assert.equal(limit(5400000), p.checkOutAt);
  assert.equal(limit(5700000), p.checkOutAt);
});
test('Non-refundable full payment permits entire original stay; partial does not', () => {
  assert.equal(limit(input.total, { ratePlan: 'NON_REFUNDABLE' }), p.checkOutAt);
  assert.equal(limit(input.total - 1, { ratePlan: 'NON_REFUNDABLE' }), '2099-12-11T07:00:00.000Z');
});
test('one-night checkout cap, including when checkout is earlier than 24 hours', () => {
  const single = paymentPolicy({ ...input, lines: [input.lines[0]], discount: 0, total: 3000000, checkOut: new Date('2099-12-11') });
  assert.equal(limit(3000000, { paymentPolicySnapshot: single, totalVnd: 3000000 }), single.checkOutAt);
});
test('legacy snapshot remains recognised and retains accepted conditions', () => {
  const old = { ...p, version: '1.0' };
  assert.equal(snapshot(old).version, '1.0');
  assert.equal(limit(2700000, { paymentPolicySnapshot: old }), p.checkOutAt);
  assert.equal(snapshot({ version: 'unknown' }), null);
});
test('no-show cannot precede base cutoff or agreed arrival', () => {
  const standard = noShowDeadline(new Date(p.checkInAt), new Date(p.checkOutAt));
  assert.equal(effectiveNoShowDeadline(standard, new Date('2099-12-10T20:00Z')).valueOf(), standard.valueOf());
  assert.equal(effectiveNoShowDeadline(standard, new Date('2099-12-12T10:00Z')).toISOString(), '2099-12-12T10:00:00.000Z');
});
function fixture(paidVnd = 2700000, overrides = {}) {
  const booking = { ...base, id: 'b', code: 'DGH-TEST', status: 'CONFIRMED', expectedArrivalAt: null, lateArrivalNote: null, noShowDeadlineAt: noShowDeadline(new Date(p.checkInAt), new Date(p.checkOutAt)), payments: [{ kind: 'PAYMENT', amountVnd: paidVnd }], roomTotalVnd: 6000000, discountVnd: 600000, rateSnapshot: input.lines, ratePolicySnapshot: null, ...overrides };
  const audit = [];
  let query;
  const db = {
    $queryRaw: async () => [], booking: {
      findUnique: async () => booking, findUniqueOrThrow: async () => booking,
      updateMany: async ({ data }) => { Object.assign(booking, data); return { count: 1 }; },
      findMany: async (args) => { query = args; return []; }
    }, serviceOrder: { aggregate: async () => ({ _sum: { totalVnd: 0 } }), updateMany: async () => ({ count: 0 }) }, auditLog: { create: async ({ data }) => audit.push(data) }, $transaction: async fn => fn(db)
  };
  const service = new BookingService(db, {});
  service.get = async () => booking;
  return { service, booking, audit, query: () => query };
}
test('API rejects agreement at or beyond paid limit, allows one-night arrival', async () => {
  const f = fixture();
  await assert.rejects(f.service.noteLateArrival('DGH-TEST', { expectedArrivalAt: '2099-12-11T07:00:00Z', reason: 'Delayed flight' }, 'staff'), /coverage/);
  assert.equal(f.audit.length, 0);
  await f.service.noteLateArrival('DGH-TEST', { expectedArrivalAt: '2099-12-11T06:00:00Z', reason: 'Delayed flight', contactMethod: 'PHONE' }, 'staff');
  assert.equal(f.booking.expectedArrivalAt.toISOString(), '2099-12-11T06:00:00.000Z');
  assert.equal(f.audit[0].actorId, 'staff');
});
test('API permits paid extension and full Non-refundable within stay, never at checkout', async () => {
  const f = fixture(4500000);
  await f.service.noteLateArrival('DGH-TEST', { expectedArrivalAt: '2099-12-12T06:00:00Z', reason: 'Delayed flight' }, 'staff');
  const g = fixture(input.total, { ratePlan: 'NON_REFUNDABLE' });
  await g.service.noteLateArrival('DGH-TEST', { expectedArrivalAt: '2099-12-13T04:00:00Z', reason: 'Delayed flight' }, 'staff');
  await assert.rejects(g.service.noteLateArrival('DGH-TEST', { expectedArrivalAt: p.checkOutAt, reason: 'Delayed flight' }, 'staff'), /check-out/);
});
test('contact without agreed arrival protects from automatic no-show and does not extend agreement', async () => {
  const f = fixture();
  await f.service.noteLateArrival('DGH-TEST', { reason: 'Called, pending payment', contactMethod: 'PHONE' }, 'staff');
  assert.equal(f.booking.expectedArrivalAt, null);
  assert.equal(f.audit[0].operation, 'ARRIVAL_CONTACT_RECORDED');
  await assert.rejects(f.service.noShow('DGH-TEST', { reason: 'Automatic' }), /staff review/);
  await f.service.processNoShows();
  assert.equal(f.query().where.expectedArrivalAt, null);
  assert.equal(f.query().where.lateArrivalNote, null);
  await f.service.noteLateArrival('DGH-TEST', { expectedArrivalAt: '2099-12-11T06:00:00Z', reason: 'Agreed' }, 'staff');
  await f.service.noteLateArrival('DGH-TEST', { reason: 'Called again' }, 'staff');
  assert.equal(f.booking.expectedArrivalAt.toISOString(), '2099-12-11T06:00:00.000Z');
});

test('No-show after 24 hours retains first net night for Flexible or whole booking for Non-refundable', async () => {
  const old = new Date(Date.now() - 48 * 3600000);
  const f = fixture(2700000, { noShowDeadlineAt: old });
  const flex = await f.service.noShow('DGH-TEST', { reason: 'No contact' });
  assert.equal(flex.noShowFeeVnd, 2700000);
  assert.equal(f.booking.status, 'NO_SHOW');
  const g = fixture(input.total, { ratePlan: 'NON_REFUNDABLE', noShowDeadlineAt: old });
  const non = await g.service.noShow('DGH-TEST', { reason: 'No contact' });
  assert.equal(non.noShowFeeVnd, input.total);
  assert.equal(g.booking.status, 'NO_SHOW');
});
test('staff cannot mark no-show before agreed arrival, but can review a missed arrival', async () => {
  const old = new Date(Date.now() - 48 * 3600000);
  const f = fixture(2700000, { noShowDeadlineAt: old, expectedArrivalAt: new Date(Date.now() + 3600000), lateArrivalNote: 'Called' });
  await assert.rejects(f.service.noShow('DGH-TEST', { reason: 'Too early' }, 'staff'), /deadline/);
  f.booking.expectedArrivalAt = new Date(Date.now() - 3600000);
  await assert.rejects(f.service.noShow('DGH-TEST', { reason: 'Auto' }), /staff review/);
  await f.service.noShow('DGH-TEST', { reason: 'Reviewed missed arrival' }, 'staff');
  assert.equal(f.booking.status, 'NO_SHOW');
});
