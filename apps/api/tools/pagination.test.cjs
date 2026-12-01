const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(relative, dependencies = {}) {
  const file = path.join(__dirname, '../src', relative);
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true } });
  assert.equal(result.diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(name => dependencies[name] ?? {}, mod, mod.exports);
  return mod.exports;
}
const nest = { BadRequestException: Error, Injectable: () => target => target };
const lib = load('core/pagination.ts', { '@nestjs/common': nest });
const { readPagination, paginate } = lib;
test('pagination validates 5/10/20/50 and retains legacy unpaged contract', () => {
  assert.equal(readPagination(), undefined);
  assert.deepEqual(readPagination('1'), { page: 1, pageSize: 5 });
  for (const size of ['5', '10', '20', '50']) assert.equal(readPagination('2', size).pageSize, Number(size));
  for (const args of [['0', '5'], ['1.2', '5'], ['1', '100'], ['1', '0'], ['9007199254740992', '5'], [['1'], '5']]) assert.throws(() => readPagination(...args));
});
test('page 42 of 248 records passes the correct DB skip/take; final page clamps', async () => {
  let skipTake;
  const find = async (skip, take) => { skipTake = [skip, take]; return Array.from({ length: Math.min(take, 248 - skip) }, (_, i) => skip + i + 1); };
  const first = await paginate({ page: 42, pageSize: 5 }, async () => 248, find);
  assert.deepEqual(skipTake, [205, 5]); assert.deepEqual(first.items, [206, 207, 208, 209, 210]);
  const last = await paginate({ page: 100, pageSize: 5 }, async () => 248, find);
  assert.equal(last.pagination.page, 50); assert.deepEqual(last.items, [246, 247, 248]);
});
test('empty result reports zero pages and never produces a negative offset', async () => {
  const result = await paginate({ page: 7, pageSize: 20 }, async () => 0, async (skip, take) => { assert.equal(skip, 0); assert.equal(take, 20); return []; });
  assert.deepEqual(result, { items: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } });
});
const mockRows = Array.from({ length: 248 }, (_, i) => ({ id: String(i), createdAt: new Date(0) }));
const model = () => ({ count: async () => mockRows.length, findMany: async ({ skip = 0, take = mockRows.length }) => mockRows.slice(skip, skip + take) });
const { OnlinePaymentService } = load('core/online-payment.service.ts', { '@nestjs/common': nest, './pagination': lib });
test('online order and refund lists can retrieve beyond the old 200-record cap', async () => {
  const service = new OnlinePaymentService({ paymentOrder: model(), onlineRefundRequest: model() });
  for (const name of ['orders', 'refunds']) {
    const result = await service[name]({ page: 42, pageSize: 5 });
    assert.equal(result.pagination.totalItems, 248); assert.equal(result.items[0].id, '205');
    assert.equal((await service[name]()).length, 200);
  }
});
const sql = (strings, ...values) => ({ strings: [...strings], values });
const prisma = { sql, TransactionIsolationLevel: { RepeatableRead: 'RepeatableRead' } };
const { BookingService } = load('core/booking.service.ts', {
  '@nestjs/common': nest, './pagination': lib,
  '../generated/prisma/client': { Prisma: prisma },
  './util': { hotelToday: () => '2026-11-30' },
  './payment-policy': load('core/payment-policy.ts'),
});
const booking = (id, status = 'CONFIRMED') => ({ id, status, code: `DGH-${id}`, lookupTokenHash: 'secret', payloadHash: 'secret', clientRequestId: 'secret', totalVnd: 100, cancelFeeVnd: 0, payments: [{ kind: 'PAYMENT', amountVnd: 30 }], checkIn: new Date('2026-11-30'), checkOut: new Date('2026-12-02') });
test('reservation pagination preserves filter precedence, parameterized search, page order and token redaction', async () => {
  const queries = [];
  const tx = { $queryRaw: async q => { queries.push(q); return queries.length === 1 ? [{ total: 6n }] : [{ id: 'b' }, { id: 'a' }]; }, booking: { findMany: async args => { assert.deepEqual(args.where.id.in, ['b', 'a']); return [booking('a'), booking('b')]; } } };
  const service = new BookingService({ $transaction: async (fn, opts) => { assert.equal(opts.isolationLevel, 'RepeatableRead'); return fn(tx); } });
  service.expirePendingHolds = async () => { };
  const result = await service.pagedList({ page: 1, pageSize: 5 }, 'CONFIRMED', "guest%_'", 'PARTIALLY_PAID');
  assert.equal(result.pagination.totalItems, 6);
  assert.deepEqual(result.items.map(r => r.id), ['b', 'a']);
  assert.equal(result.items[0].balanceVnd, 70);
  assert.equal(result.items[0].lookupTokenHash, undefined);
  const base = queries[0].values[0];
  assert.ok(base.values.includes("guest%_'"));
  assert.ok(base.strings.join('').includes("WHEN due - paid < 0 THEN 'REFUND_PENDING'"));
  assert.deepEqual(queries[1].values.slice(-2), [5, 0]);
});
test('front desk paginates selected tab while KPI counts cover all four tabs', async () => {
  const counts = [];
  const tx = { booking: { count: async ({ where }) => { counts.push(where); return 12; }, findMany: async ({ where, skip, take }) => { if (where.status === 'CONFIRMED') return []; assert.equal(where.status, 'CHECKED_IN'); assert.equal(skip, 5); assert.equal(take, 5); return [booking('a', 'CHECKED_IN')]; } } };
  const service = new BookingService({ $transaction: async fn => fn(tx) });
  service.expirePendingHolds = async () => { };
  const result = await service.pagedFrontDesk({ page: 2, pageSize: 5 }, 'inHouse');
  assert.deepEqual(result.counts, { arrivals: 12, upcoming: 12, inHouse: 12, departures: 12, awaitingNoShow: 0 });
  assert.equal(counts.length, 4); assert.equal(result.pagination.totalItems, 12);
  await assert.rejects(() => service.pagedFrontDesk({ page: 1, pageSize: 5 }, '__proto__'));
});
test('arrivals sort expired holds before pagination and KPI remains unfiltered', async () => {
  const p = load('core/payment-policy.ts');
  const now = Date.now();
  const make = (id, expired) => ({ ...booking(id), guest: { name: id }, room: { number: '101' }, ratePlan: 'FLEXIBLE', paymentPolicySnapshot: { version: p.POLICY_VERSION, paymentChoice: 'DEPOSIT', firstNightAmountVnd: 30, payNowVnd: 30, requiredDepositVnd: 30, initialTotalVnd: 100, balanceDue: 'CHECK_OUT', checkInAt: new Date(now - (expired ? 48 : 1) * 3600000).toISOString(), checkOutAt: new Date(now + 96 * 3600000).toISOString() } });
  const arrivals = [make('normal', false), ...Array.from({ length: 6 }, (_, i) => make(`expired-${i}`, true))];
  const tx = { booking: { count: async () => arrivals.length, findMany: async () => arrivals } };
  const service = new BookingService({ $transaction: async fn => fn(tx) });
  service.expirePendingHolds = async () => {};
  const result = await service.pagedFrontDesk({ page: 1, pageSize: 5 }, 'arrivals');
  assert.equal(result.counts.awaitingNoShow, 6); assert.equal(result.pagination.totalItems, 7); assert.ok(result.items.every(row => row.arrival.canNoShow));
  const searched = await service.pagedFrontDesk({ page: 1, pageSize: 5 }, 'arrivals', 'normal');
  assert.equal(searched.counts.awaitingNoShow, 6); assert.equal(searched.pagination.totalItems, 1); assert.equal(searched.items[0].id, 'normal');
});
