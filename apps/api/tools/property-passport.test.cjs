const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const decorator = () => () => {};
const nest = { BadRequestException: Error, Controller: decorator, Get: decorator, Patch: decorator, Body: decorator, Param: decorator, Query: decorator, Req: decorator };
function load(relative, dependencies) {
  const file = path.join(__dirname, '../src', relative);
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
  });
  assert.equal(result.diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(name => dependencies[name] ?? {}, mod, mod.exports);
  return mod.exports;
}
const pagination = load('core/pagination.ts', { '@nestjs/common': nest });
const { AdminHotelController } = load('modules/admin/hotel.controller.ts', {
  '@nestjs/common': nest,
  '@nestjs/swagger': { ApiBearerAuth: decorator, ApiOperation: decorator, ApiTags: decorator },
  '../../common/auth/auth.guard': { Roles: decorator },
  '../../core/pagination': pagination,
});
const records = Array.from({ length: 248 }, (_, i) => ({
  id: String(i).padStart(3, '0'),
  name: `Guest ${i}`,
  email: `guest${i}@example.test`,
  topic: i === 4 ? 'Concierge' : 'Experiences',
  message: i === 4 ? 'A quiet garden' : 'A wonderful stay',
  resolved: i % 2 === 0,
  createdAt: new Date('2026-12-06'),
}));
function matches(row, where = {}) {
  return (where.resolved === undefined || where.resolved === row.resolved) &&
    (!where.OR || where.OR.some(condition => {
      const [key, filter] = Object.entries(condition)[0];
      assert.equal(filter.mode, 'insensitive');
      return row[key].toLowerCase().includes(filter.contains.toLowerCase());
    }));
}
function setup() {
  const calls = [];
  const db = { contactInquiry: {
    count: async ({ where }) => records.filter(row => matches(row, where)).length,
    findMany: async ({ where, orderBy, skip = 0, take }) => {
      calls.push({ where, orderBy, skip, take });
      return records.filter(row => matches(row, where)).sort((a, b) => Number(a.resolved) - Number(b.resolved) || b.id.localeCompare(a.id)).slice(skip, skip + take);
    },
  } };
  return { controller: new AdminHotelController({}, db), calls };
}
test('legacy unpaged contract remains an array with the original cap', async () => {
  const { controller } = setup();
  const result = await controller.inquiries();
  assert.equal(result.length, 200);
  assert.equal(result[0].resolved, false);
});
test('all enquiries paginate beyond 200 and status totals cover the whole inbox', async () => {
  const { controller, calls } = setup();
  const result = await controller.inquiries('42', '5', 'all', '');
  assert.equal(result.pagination.totalItems, 248);
  assert.equal(result.items.length, 5);
  assert.equal(calls[0].skip, 205);
  assert.deepEqual(result.counts, { pending: 124, done: 124 });
  assert.deepEqual(calls[0].orderBy, [{ resolved: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }]);
});
test('status filter is applied before pagination and global counts remain unchanged', async () => {
  const { controller } = setup();
  for (const [status, resolved] of [['pending', false], ['done', true]]) {
    const result = await controller.inquiries('2', '10', status);
    assert.equal(result.pagination.totalItems, 124);
    assert.equal(result.items.length, 10);
    assert.ok(result.items.every(row => row.resolved === resolved));
    assert.deepEqual(result.counts, { pending: 124, done: 124 });
  }
});
test('search is case insensitive across name, email, subject and body; combines with status', async () => {
  const { controller } = setup();
  for (const query of [' GUEST 4 ', 'guest4@example.test', 'CONCIERGE', 'Quiet Garden']) {
    const result = await controller.inquiries('1', '50', 'done', query);
    assert.ok(result.items.some(row => row.id === '004'));
    assert.ok(result.items.every(row => row.resolved));
  }
  const result = await controller.inquiries('1', '5', 'pending', 'Quiet Garden');
  assert.equal(result.pagination.totalItems, 0);
  assert.deepEqual(result.items, []);
});
test('invalid filters and oversized search are rejected', async () => {
  const { controller } = setup();
  for (const args of [['1', '5', 'invalid'], ['1', '5', ['all']], ['1', '5', 'all', 'x'.repeat(201)], ['1', '5', 'all', ['search']], ['0', '5', 'all']]) {
    await assert.rejects(controller.inquiries(...args));
  }
});
test('page is clamped when records move out of a filtered list', async () => {
  const { controller } = setup();
  const result = await controller.inquiries('99', '5', 'done');
  assert.equal(result.pagination.page, 25);
  assert.equal(result.items.length, 4);
});
