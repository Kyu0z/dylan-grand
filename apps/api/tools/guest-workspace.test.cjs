const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Isolated source tests: no database, provider, or Nest application startup.
const nest = { Injectable: () => target => target, BadRequestException: Error, ConflictException: Error, NotFoundException: Error };
function load(relative, dependencies) {
  const file = path.join(__dirname, '../src', relative);
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
  });
  assert.equal(compiled.diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled.outputText)(name => dependencies[name] ?? {}, mod, mod.exports);
  return mod.exports;
}
const pagination = load('core/pagination.ts', { '@nestjs/common': nest });
const { FinanceService } = load('core/finance.service.ts', { '@nestjs/common': nest, './pagination': pagination });

test('guest profile returns only selected booking fields and rejects missing guests', async () => {
  let query;
  const service = new FinanceService({ guest: { findUnique: async value => { query = value; return value.where.id === 'g1' ? { id: 'g1', bookings: [] } : null; } } });
  assert.equal((await service.guestDetail('g1')).id, 'g1');
  assert.equal(query.select.bookings.select.checkIn, true);
  assert.equal(query.select.bookings.select.lookupTokenHash, undefined);
  await assert.rejects(service.guestDetail('missing'), /Guest not found/);
});

test('review filters apply to server pagination and rating summary keeps guest scope', async () => {
  let filter, list, aggregate;
  const service = new FinanceService({ review: {
    count: async q => { filter = q.where; return 6; },
    findMany: async q => { list = q; return [{ id: 'r1' }]; },
    aggregate: async q => { aggregate = q; return { _avg: { stars: 4.5 }, _count: { _all: 8 } }; },
  } });
  const result = await service.reviews({ page: 2, pageSize: 5 }, 'g1', 'hidden', '4');
  assert.deepEqual(filter, { booking: { guestId: 'g1' }, isVisible: false, stars: 4 });
  assert.deepEqual(list.where, filter);
  assert.equal(list.skip, 5);
  assert.deepEqual(aggregate.where, { booking: { guestId: 'g1' } });
  assert.deepEqual(result.counts, { averageRating: 4.5, ratingCount: 8 });
  await assert.rejects(service.reviews(undefined, '', 'invalid'), /Invalid review status/);
  await assert.rejects(service.reviews(undefined, '', '', '6'), /Invalid review rating/);
});

test('publish, hide and reply update only the intended fields and keep audit logs', async () => {
  let stored = { id: 'r1', isVisible: false, response: 'Old response' };
  let audits = 0;
  const service = new FinanceService({ review: {
    findUnique: async () => stored,
    update: async ({ data }) => (stored = { ...stored, ...data }),
  }, auditLog: { create: async () => { audits++; } } });
  await service.reviewResponse('r1', { isVisible: true }, 'staff');
  assert.equal(stored.response, 'Old response');
  await service.reviewResponse('r1', { isVisible: false }, 'staff');
  await service.reviewResponse('r1', { response: ' New response ' }, 'staff');
  assert.deepEqual(stored, { id: 'r1', isVisible: false, response: 'New response' });
  assert.equal(audits, 3);
  await assert.rejects(service.reviewResponse('r1', {}, 'staff'), /No review changes/);
});
