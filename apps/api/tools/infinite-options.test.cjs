// Isolated tests: run with node --test tools/infinite-options.test.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const decorator = () => () => {};
const nest = { Injectable: decorator, Controller: decorator, Get: decorator, Query: decorator, Header: decorator, BadRequestException: Error, NotFoundException: Error };
function load(file) {
  const filename = path.join(__dirname, '../src', file);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true } });
  assert.equal(compiled.diagnostics.length, 0);
  const m = { exports: {} };
  new Function('require', 'module', 'exports', compiled.outputText)(name => name === '@nestjs/common' ? nest : name === '@nestjs/swagger' ? { ApiTags: decorator, ApiBearerAuth: decorator } : name.endsWith('/auth.guard') ? { Roles: decorator } : {}, m, m.exports);
  return m.exports;
}
const { BookingService } = load('core/booking.service.ts');
const { AdminOptionsController } = load('modules/admin/options.controller.ts');
const bookings = Array.from({ length: 42 }, (_, i) => ({ id: `id${String(i).padStart(2, '0')}`, code: `DGH-${String(i).padStart(2, '0')}`, customerId: i === 41 ? 'other' : 'owner', status: i % 2 === 0 ? 'CONFIRMED' : 'CHECKED_OUT', createdAt: new Date('2026-12-02'), guest: { name: `Guest ${i}` }, room: { number: `QA-${i}` } }));
function matches(record, filter) {
  return Object.entries(filter ?? {}).every(([key, value]) => {
    if (key === 'OR') return value.some(part => matches(record, part));
    const actual = record[key];
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      return Object.entries(value).every(([op, expected]) => {
        if (op === 'mode') return true;
        if (op === 'gt') return actual > expected;
        if (op === 'lt') return actual < expected;
        if (op === 'contains') return String(actual ?? '').toLowerCase().includes(expected.toLowerCase());
        return matches(actual ?? {}, { [op]: expected });
      });
    }
    return actual instanceof Date && value instanceof Date ? actual.valueOf() === value.valueOf() : actual === value;
  });
}
function model(records, calls = []) {
  return {
    findMany: async query => {
      calls.push(query);
      assert.equal(query.take, 6, 'five results plus one lookahead');
      const order = Array.isArray(query.orderBy) ? query.orderBy : [query.orderBy];
      return records.filter(record => matches(record, query.where)).sort((a, b) => {
        for (const item of order) { const [key, direction] = Object.entries(item)[0]; if (a[key] > b[key]) return direction === 'asc' ? 1 : -1; if (a[key] < b[key]) return direction === 'asc' ? -1 : 1; }
        return 0;
      }).slice(0, query.take);
    },
    findFirst: async ({ where }) => records.find(record => matches(record, where)) ?? null,
    findUnique: async ({ where }) => records.find(record => matches(record, where)) ?? null,
  };
}
function customer() {
  const service = new BookingService({ booking: model(bookings) }, {});
  service.expirePendingHolds = async () => {};
  service.customerBooking = record => ({ code: record.code });
  return service;
}
test('41 owned bookings: five per page, last one, stable order for equal timestamps', async () => {
  const service = customer(); let cursor; const all = [], sizes = [];
  do { const result = await service.customerList('owner', cursor); all.push(...result.items.map(b => b.code)); sizes.push(result.items.length); cursor = result.nextCursor ?? undefined; } while (cursor);
  assert.deepEqual(sizes, [5,5,5,5,5,5,5,5,1]);
  assert.equal(new Set(all).size, 41);
  assert.deepEqual(all, bookings.slice(0,41).reverse().map(b => b.code));
});
test('cursor cannot cross ownership', async () => { await assert.rejects(customer().customerList('owner','DGH-41')); });
test('invalid cursor is rejected', async () => { for (const value of ['', 'x'.repeat(41), ['DGH-01'], 'missing']) await assert.rejects(customer().customerList('owner',value)); });
test('detail is owned and missing booking is rejected', async () => { assert.deepEqual(await customer().customerDetail('owner','DGH-00'), { code:'DGH-00' }); await assert.rejects(customer().customerDetail('owner','DGH-41')); });
test('empty account ends immediately', async () => { assert.deepEqual(await customer().customerList('none'), {items:[],nextCursor:null}); });
const rooms = Array.from({length: 13},(_,i)=>({ code:`R${String(i).padStart(2,'0')}`, nameEn:`Room ${i}`,nameVi:`Phòng ${i}`,isPublished:i%2===0 }));
const services = rooms.map(r=>({code:r.code,name:r.nameEn,nameVi:r.nameVi,isActive:r.isPublished}));
const physical = rooms.map(r=>({number:r.code}));
const ctrl = () => new AdminOptionsController({ booking:model(bookings),roomType:model(rooms),extraService:model(services),physicalRoom:model(physical) });
for (const method of ['allRoomTypes','publishedRoomTypes','physicalRooms','reservations','services']) {
  test(`${method}: pages bounded, unique and terminal`, async()=>{let cursor;const all=[];do {const result=await ctrl()[method](cursor);assert.ok(result.items.length<=5);all.push(...result.items.map(r=>r.value));cursor=result.nextCursor??undefined;}while(cursor);assert.equal(all.length,new Set(all).size);assert.equal(all.length,method==='reservations'?42:['publishedRoomTypes','services'].includes(method)?7:13);});
}
test('server search finds reservation outside first page',async()=>{const result=await ctrl().reservations(undefined,'QA-40');assert.deepEqual(result.items.map(r=>r.value),['DGH-40']);assert.equal(result.nextCursor,null);});
test('preselected record outside first page resolved separately',async()=>{const result=await ctrl().reservations(undefined,undefined,'DGH-40');assert.equal(result.items.length,5);assert.equal(result.selected.value,'DGH-40');});
test('inactive services not selectable even as pinned value',async()=>{const result=await ctrl().services(undefined,undefined,'R01');assert.equal(result.selected,null);assert.ok(result.items.every(r=>Number(r.value.slice(1))%2===0));});
test('unpublished room excluded from public options',async()=>{const result=await ctrl().publishedRoomTypes(undefined,undefined,'R01');assert.equal(result.selected,null);});
test('Vietnamese search, empty result, and input bounds',async()=>{assert.deepEqual((await ctrl().allRoomTypes(undefined,'Phòng 12')).items.map(r=>r.value),['R12']);assert.deepEqual((await ctrl().physicalRooms(undefined,'missing')).items,[]);await assert.rejects(ctrl().reservations(undefined,'x'.repeat(121)));});


test('customer status filter applies before pagination, preserving five per page and ownership', async () => {
  const service = customer(); let cursor; const all = [];
  do {
    const result = await service.customerList('owner', cursor, 'CHECKED_OUT');
    assert.ok(result.items.length <= 5);
    all.push(...result.items.map(b => b.code));
    cursor = result.nextCursor ?? undefined;
  } while (cursor);
  assert.deepEqual(all, bookings.filter(b => b.customerId === 'owner' && b.status === 'CHECKED_OUT').reverse().map(b => b.code));
});
test('invalid status filter and foreign cursor are rejected', async () => {
  for (const status of ['ALL', '', 'UNKNOWN', ['CONFIRMED']]) await assert.rejects(customer().customerList('owner', undefined, status));
  await assert.rejects(customer().customerList('owner', 'DGH-41', 'CHECKED_OUT'));
});
test('a cursor whose status changes remains a stable owned anchor', async () => {
  const result = await customer().customerList('owner', 'DGH-38', 'CHECKED_OUT');
  assert.deepEqual(result.items.map(b => b.code), ['DGH-37', 'DGH-35', 'DGH-33', 'DGH-31', 'DGH-29']);
});
