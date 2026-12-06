const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const filename = path.join(__dirname, '../src/core/booking.service.ts');
const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true } });
assert.equal(diagnostics.length, 0);
const m = { exports: {} };
new Function('require', 'module', 'exports', outputText)(name => {
  if (name === '@nestjs/common') return { Injectable: () => () => {}, NotFoundException: Error, BadRequestException: Error };
  if (name === './util') return { sha: value => `hash:${value}` };
  if (name === './pricing-rules') return { bookedPolicy: () => ({}) };
  if (name === './payment-policy') return { snapshot: () => null, arrivalState: () => ({ canCancel: false }) };
  return {};
}, m, m.exports);
const { BookingService } = m.exports;
const record = { id: 'booking1', code: 'DGH-QA', customerId: 'owner', lookupTokenHash: 'hash:private-key', status: 'CHECKED_OUT', guest: { name: 'Guest', email: 'guest@example.test' }, payments: [], totalVnd: 100, review: { id: 'r1', stars: 4, comment: 'Quiet room', response: 'Thank you', createdAt: new Date('2026-12-01') } };
function service(booking = record) {
  const project = ({ include }) => {
    const select = include.review.select;
    return { ...booking, review: booking.review ? Object.fromEntries(Object.keys(select).map(key => [key, booking.review[key]])) : null };
  };
  const result = new BookingService({ booking: {
    findFirst: async query => query.where.customerId === booking.customerId && query.where.code === booking.code ? project(query) : null,
    findUnique: async query => query.where.code === booking.code ? project(query) : null,
    findMany: async query => query.where.customerId === booking.customerId ? [project(query)] : [],
  } }, {});
  result.expirePendingHolds = async () => {};
  return result;
}
test('owned bookings return private review including response without internal fields', async () => {
  const s = service();
  for (const result of [await s.customerDetail('owner', record.code), (await s.customerList('owner')).items[0], await s.lookup(record.code, 'private-key')]) {
    assert.equal(result.hasReview, true);
    assert.deepEqual(result.review, record.review);
    assert.equal('lookupTokenHash' in result, false);
  }
});
test('foreign customer and wrong lookup token cannot access private review', async () => {
  const s = service();
  await assert.rejects(s.customerDetail('other', record.code));
  await assert.rejects(s.lookup(record.code, 'wrong-key'));
  assert.deepEqual((await s.customerList('other')).items, []);
});
test('unreviewed booking explicitly returns null and hasReview false', async () => {
  const result = await service({ ...record, review: null }).customerDetail('owner', record.code);
  assert.equal(result.hasReview, false);
  assert.equal(result.review, null);
});
