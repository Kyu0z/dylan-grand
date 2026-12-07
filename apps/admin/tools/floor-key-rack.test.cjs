// Run from the repository root: node --test apps/admin/tools/floor-key-rack.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = name => fs.readFileSync(path.join(__dirname, '../src/pages', name), 'utf8');
const source = read('floor-key-rack.tsx');
const business = read('business.tsx');
const dialog = read('business-ui.tsx');
const css = read('floor-key-rack.css');
const physical = business.slice(business.indexOf('function Physical()'), business.indexOf('const routeQuery'));
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error).length, 0);
const moduleStub = { exports: {} };
const jsx = (type, props, key) => ({ type, props, key });
const str = value => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const deluxe = { code: 'deluxe', nameEn: 'Deluxe King', nameVi: 'Phòng Deluxe King' };
const suite = { code: 'suite', nameEn: 'Grand Suite', nameVi: 'Phòng Grand Suite' };
const localRequire = name => {
  if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
  if (name === 'react') return { useState: initial => [initial, () => {}], useEffect: () => {} };
  if (name === '../lib/domain') return { L: (en, vi) => ({ en, vi }) };
  if (name === '../lib/locale') return { useLocale: () => ({ language: 'vi', t: value => typeof value === 'string' ? value : value.vi }) };
  if (name === './business-ui') return { str, obj: value => value ?? {}, rows: value => value ?? [], useData: () => ({ data: [deluxe, suite] }) };
  return {};
};
new Function('require', 'module', 'exports', compiled.outputText)(localRequire, moduleStub, moduleStub.exports);
const { filterPhysicalRooms, groupPhysicalRooms, physicalRoomMetrics, RoomRegistrationEditor } = moduleStub.exports;
const rooms = [
  { number: '401', floor: 4, roomType: suite, sellable: false, cleaningStatus: 'INSPECTED' },
  { number: '210', floor: 2, roomType: deluxe, sellable: true, cleaningStatus: 'DIRTY' },
  { number: '202', floor: 2, roomType: deluxe, sellable: true, cleaningStatus: 'INSPECTED' },
  { number: '001', floor: 0, roomType: suite, sellable: false, cleaningStatus: 'DIRTY' },
  { number: '301', floor: 3, roomType: suite, sellable: true, cleaningStatus: 'CLEAN' },
];
const filters = { search: '', floor: '', type: '', cleaning: '', sale: '' };
const find = values => filterPhysicalRooms(rooms, { ...filters, ...values }).map(room => room.number);

test('search works for room number, code and bilingual type names', () => {
  assert.deepEqual(find({ search: ' 202 ' }), ['202']);
  assert.deepEqual(find({ search: 'DELUXE' }), ['202', '210']);
  assert.deepEqual(find({ search: 'PHÒNG GRAND' }), ['001', '301', '401']);
  assert.deepEqual(find({ search: 'missing' }), []);
});

test('filters combine independently, including ground floor zero', () => {
  assert.deepEqual(find({ floor: '0', type: 'suite', cleaning: 'DIRTY', sale: 'no' }), ['001']);
  assert.deepEqual(find({ floor: '2', cleaning: 'INSPECTED', sale: 'yes' }), ['202']);
  assert.deepEqual(find({ floor: '2', sale: 'no' }), []);
  assert.deepEqual(find({ type: 'suite', sale: 'yes' }), ['301']);
});

test('floor and room ordering is numeric and does not mutate source data', () => {
  const before = rooms.map(room => room.number);
  assert.deepEqual(find({}), ['001', '202', '210', '301', '401']);
  assert.deepEqual(rooms.map(room => room.number), before);
});

test('grouping after slicing preserves page size, order and individual room identity', () => {
  const sorted = filterPhysicalRooms(rooms, filters);
  const groups = groupPhysicalRooms(sorted.slice(0, 2));
  assert.deepEqual(groups.map(group => [group.floor, group.rooms.map(room => room.number)]), [['0', ['001']], ['2', ['202']]]);
  assert.deepEqual(groupPhysicalRooms(sorted.slice(2, 4)).map(group => [group.floor, group.rooms.map(room => room.number)]), [['2', ['210']], ['3', ['301']]]);
  assert.deepEqual(groupPhysicalRooms([]), []);
  assert.match(source, /pageMeta\(filtered\.length, page, pageSize\)/);
  assert.match(source, /groupPhysicalRooms\(filtered\.slice/);
  assert.match(source, /useState\(5\)/);
  assert.match(source, /<LedgerPagination \{\.\.\.meta\}/);
});

test('global KPIs distinguish housekeeping from selling status', () => {
  assert.deepEqual(physicalRoomMetrics(rooms), { total: 5, sellable: 3, stopped: 2, dirty: 2 });
  assert.deepEqual(physicalRoomMetrics([]), { total: 0, sellable: 0, stopped: 0, dirty: 0 });
  assert.match(source, /physicalRoomMetrics\(all\)/);
});

const text = node => {
  if (Array.isArray(node)) return node.map(text).join(' ');
  if (node && typeof node === 'object') return text(node.props?.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
};

test('registration renders original fields once and previews chosen type and floor zero', () => {
  const keys = ['number', 'roomTypeCode', 'floor'];
  const rendered = [];
  const tree = RoomRegistrationEditor({ fields: keys.map(key => ({ key })), values: { number: '001', floor: 0, roomTypeCode: 'suite' }, busy: true, renderField: field => { rendered.push(field.key); return null; } });
  assert.deepEqual(rendered.sort(), [...keys].sort());
  assert.equal(tree.props.disabled, true);
  assert.match(text(tree), /001/);
  assert.match(text(tree), /Tầng\s+00/);
  assert.match(text(tree), /Phòng Grand Suite/);
  const empty = RoomRegistrationEditor({ fields: [], values: {}, busy: false, renderField: () => null });
  assert.match(text(empty), /Chọn hạng phòng/);
});

test('creation and selling changes retain existing endpoint, fields, validation and confirmation', () => {
  assert.match(physical, /field\('number', 'Room number', 'Số phòng', \{ maxLength: 20 \}\)/);
  assert.match(physical, /optionSource: 'room-types'/);
  assert.match(physical, /kind: 'number', min: 0, max: 200/);
  assert.match(physical, /renderEditor: context => <RoomRegistrationEditor/);
  assert.match(physical, /method: 'POST', body: own\(v, fields\)/);
  assert.match(physical, /`\/admin\/physical-rooms\/\$\{pathId\(r\.number\)\}`/);
  assert.match(physical, /'PATCH', \[\], \(\) => \(\{ sellable: !r\.sellable \}\)/);
  assert.match(physical, /Existing reservations may prevent this action/);
  assert.match(dialog, /type="submit" form=\{formId\}/);
  assert.match(source, /disabled=\{data\.refreshing \|\| data\.refreshFailed\}/);
});

test('scoped styles use theme tokens, responsive grids and SVG icons', () => {
  assert.match(css, /\.modal:has\(\.keyrack-registration\)/);
  assert.match(css, /@container \(max-width: 1120px\)/);
  assert.match(css, /var\(--success-soft\)/);
  assert.match(css, /var\(--danger-soft\)/);
  assert.match(css, /\.floor-key-rack svg, \.keyrack-registration svg/);
  assert.doesNotMatch(source, /[\u{1F300}-\u{1FAFF}]/u);
});
