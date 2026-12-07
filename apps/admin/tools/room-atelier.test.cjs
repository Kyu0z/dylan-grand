// Run from apps/admin: node --test tools/room-atelier.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = filename => fs.readFileSync(path.join(__dirname, '../src/pages', filename), 'utf8');
const source = read('room-atelier.tsx');
const business = read('business.tsx');
const dialog = read('business-ui.tsx');
const css = read('room-atelier.css');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error).length, 0);
const moduleStub = { exports: {} };
const jsx = (type, props, key) => ({ type, props, key });
const localRequire = name => {
  if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
  if (name === 'react') return { useState: initial => [initial, () => {}] };
  if (name === '../lib/domain') return { L: (en, vi) => ({ en, vi }) };
  if (name === '../lib/locale') return { useLocale: () => ({ language: 'vi', t: value => value.vi }) };
  if (name === './business-ui') return { str: value => typeof value === 'string' || typeof value === 'number' ? String(value) : '', num: Number, obj: value => value ?? {}, rows: value => value ?? [] };
  return {};
};
new Function('require', 'module', 'exports', compiled.outputText)(localRequire, moduleStub, moduleStub.exports);
const { filterRoomCollection, RoomAtelierEditor } = moduleStub.exports;
const rooms = [
  { code: 'deluxe', nameEn: 'Deluxe King', nameVi: 'Phòng Deluxe King', isPublished: true },
  { code: 'suite', nameEn: 'Grand Suite', nameVi: 'Phòng Grand Suite', isPublished: false },
];
const codes = items => items.map(item => item.code);

test('search matches code and both names, ignoring case and whitespace', () => {
  assert.deepEqual(codes(filterRoomCollection(rooms, ' DELUXE ', 'all')), ['deluxe']);
  assert.deepEqual(codes(filterRoomCollection(rooms, 'PHÒNG GRAND', 'all')), ['suite']);
  assert.deepEqual(codes(filterRoomCollection(rooms, 'not found', 'all')), []);
});

test('publication filter and search combine over the complete list', () => {
  assert.deepEqual(codes(filterRoomCollection(rooms, '', 'published')), ['deluxe']);
  assert.deepEqual(codes(filterRoomCollection(rooms, '', 'draft')), ['suite']);
  assert.deepEqual(codes(filterRoomCollection(rooms, 'suite', 'published')), []);
  assert.deepEqual(codes(filterRoomCollection(rooms, '', 'all')), ['deluxe', 'suite']);
});

const createKeys = ['nameEn', 'nameVi', 'maxGuests', 'baseRateVnd', 'sizeSqm', 'bedsEn', 'bedsVi', 'viewEn', 'viewVi', 'descriptionEn', 'descriptionVi', 'amenities', 'imageUrls', 'isPublished'];
const fieldKeys = (room, keys) => {
  const rendered = [];
  RoomAtelierEditor({ room, fields: keys.map(key => ({ key })), values: {}, busy: false, renderField: field => { rendered.push(field.key); return null; } });
  return rendered;
};

test('creation editor renders every existing field exactly once', () => {
  assert.deepEqual(fieldKeys({}, createKeys).sort(), [...createKeys].sort());
});

test('edit editor renders all editable fields without reintroducing base price', () => {
  const editKeys = createKeys.filter(key => key !== 'baseRateVnd');
  assert.deepEqual(fieldKeys({ code: 'deluxe', baseRateVnd: 2250000 }, editKeys).sort(), [...editKeys].sort());
  assert.match(business, /r\.code \? \[\] : \[\{ \.\.\.amountField, key: 'baseRateVnd'/);
});

test('room editor reuses existing submission, image upload and validation', () => {
  assert.match(business, /renderEditor: context => <RoomAtelierEditor/);
  assert.match(business, /method: r\.code \? 'PATCH' : 'POST'/);
  assert.match(business, /\.\.\.own\(v, f\)/);
  assert.match(business, /imageUrls: str\(v\.imageUrls\)\.split/);
  assert.match(dialog, /for \(const f of visibleFields\)/);
  assert.match(dialog, /'\/admin\/room-types\/images'/);
  assert.match(dialog, /onImagesChange=\{images => change\(f\.key, images\.join/);
});

test('fixed footer is opt-in and submits the same form; other modals retain their actions', () => {
  assert.match(dialog, /const editorFooter = action\.renderEditor \?/);
  assert.match(dialog, /type="submit" form=\{formId\}/);
  assert.match(dialog, /<form id=\{formId\} className="live-form" onSubmit=\{submit\}/);
  assert.match(dialog, /!action\.renderEditor && <div className="live-actions">/);
  assert.match(css, /\.modal:has\(\.room-atelier-editor\)/);
});

test('catalogue preserves signature pagination and derives the cover from the actual first photo', () => {
  assert.match(source, /useState\(5\)/);
  assert.match(source, /pageMeta\(filtered\.length, page, pageSize\)/);
  assert.match(source, /<LedgerPagination \{\.\.\.meta\}/);
  assert.match(source, /const cover = str\(images\[0\]\)/);
  assert.match(source, /key=\{cover\} src=\{cover\}/);
  assert.match(source, /onError=\{\(\) => setFailed\(true\)\}/);
});
