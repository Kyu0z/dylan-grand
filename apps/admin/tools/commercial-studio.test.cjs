// Run from repository root: node --test apps/admin/tools/commercial-studio.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('src/pages/commercial-studio.tsx');
const business = read('src/pages/business.tsx');
const dialog = read('src/pages/business-ui.tsx');
const css = read('src/pages/commercial-studio.css');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error).length, 0);
const moduleStub = { exports: {} };
const jsx = (type, props, key) => ({ type, props, key });
const localRequire = name => {
  if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
  if (name === 'react') return { useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}], useEffect: () => {} };
  if (name === '../lib/domain') return { L: (en, vi) => ({ en, vi }) };
  if (name === '../lib/locale') return { useLocale: () => ({ language: 'vi', t: value => value.vi }) };
  if (name === './business-ui') return { str: value => typeof value === 'string' || typeof value === 'number' ? String(value) : '', num: value => Number(value || 0) };
  if (name === '../lib/date-picker') {
    const compiled = ts.transpileModule(read('src/lib/date-picker.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const dateModule = { exports: {} };
    new Function('module', 'exports', compiled.outputText)(dateModule, dateModule.exports);
    return dateModule.exports;
  }
  return {};
};
new Function('require', 'module', 'exports', compiled.outputText)(localRequire, moduleStub, moduleStub.exports);
const { promotionStatus, filterCommercial, usageProgress, VoucherEditor, ServiceAtelierEditor } = moduleStub.exports;
const start = Date.parse('2026-12-07T00:00:00+07:00');
const end = Date.parse('2026-12-31T00:00:00+07:00');
const offer = { code: 'DG-WINTER', isActive: true, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), usageCount: 0, usageLimit: 5 };

test('effective promotion boundaries match booking validation', () => {
  assert.equal(promotionStatus(offer, start - 1), 'upcoming');
  assert.equal(promotionStatus(offer, start), 'active');
  assert.equal(promotionStatus(offer, end - 1), 'active');
  assert.equal(promotionStatus(offer, end), 'expired');
});
test('inactive, exhausted, invalid date and overlapping reasons are distinguished', () => {
  assert.equal(promotionStatus({ ...offer, isActive: false }, start), 'off');
  assert.equal(promotionStatus({ ...offer, usageCount: 5 }, start), 'exhausted');
  assert.equal(promotionStatus({ ...offer, startsAt: '' }, start), 'unknown');
  assert.equal(promotionStatus({ ...offer, usageCount: 5 }, end), 'expired');
  assert.equal(promotionStatus({ ...offer, isActive: false }, end), 'off');
});
test('promotion search and effective status filter combine before pagination', () => {
  const data = [offer, { ...offer, code: 'DG-OLD', isActive: false }, { ...offer, code: 'DG-WINTER-USED', usageCount: 5 }];
  assert.deepEqual(filterCommercial(data, 'offers', ' winter ', 'active', start).map(r => r.code), ['DG-WINTER']);
  assert.deepEqual(filterCommercial(data, 'offers', '', 'exhausted', start).map(r => r.code), ['DG-WINTER-USED']);
});
test('service search supports both names, code and unit alongside status', () => {
  const data = [{ code: 'TEA', name: 'Afternoon tea', nameVi: 'Trà chiều', unit: 'Per guest', unitVi: 'Mỗi khách', isActive: true }, { code: 'SPA', name: 'Spa', isActive: false }];
  for (const query of ['TRÀ CHIỀU', 'afternoon', 'tea', 'mỗi khách', 'per guest']) assert.equal(filterCommercial(data, 'services', query, 'active', start).length, 1);
  assert.equal(filterCommercial(data, 'services', 'spa', 'active', start).length, 0);
});
test('usage progress handles empty, zero, exhausted and anomalous values safely', () => {
  assert.equal(usageProgress(0, 0), 0);
  assert.equal(usageProgress(2, 5), 40);
  assert.equal(usageProgress(6, 5), 100);
  assert.equal(usageProgress(-1, 5), 0);
});
function renderedFields(Editor, keys, record, values = {}) {
  const rendered = [];
  const tree = Editor({ record, fields: keys.map(key => ({ key })), values, busy: false, renderField: field => { rendered.push(field); return null; } });
  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object' || !node.props) return;
    if (typeof node.type === 'function' && ['EditorSection', 'EditorFields'].includes(node.type.name)) return walk(node.type(node.props));
    walk(node.props.children);
  }
  walk(tree);
  return rendered;
}
test('voucher editor preserves all fields, immutable code and exclusive end picker minimum', () => {
  const keys = ['code', 'discountPercent', 'startsAt', 'endsAt', 'usageLimit', 'isActive'];
  const fields = renderedFields(VoucherEditor, keys, undefined, { startsAt: '2026-12-07T10:00' });
  assert.deepEqual(fields.map(f => f.key).sort(), [...keys].sort());
  assert.equal(fields.find(f => f.key === 'endsAt').minDate, '2026-12-07T10:01');
  const editKeys = keys.slice(1);
  assert.deepEqual(renderedFields(VoucherEditor, editKeys, offer).map(f => f.key).sort(), [...editKeys].sort());
});
test('service editor renders every original field once, including upload and publication', () => {
  const keys = ['name', 'nameVi', 'unit', 'unitVi', 'priceVnd', 'eyebrowEn', 'eyebrowVi', 'descriptionEn', 'descriptionVi', 'imageUrl', 'isActive'];
  assert.deepEqual(renderedFields(ServiceAtelierEditor, keys).map(f => f.key).sort(), [...keys].sort());
  assert.deepEqual(renderedFields(ServiceAtelierEditor, keys, { code: 'TEA' }).map(f => f.key).sort(), [...keys].sort());
});
test('integration keeps manager permissions, existing endpoints and shared form lifecycle', () => {
  assert.match(business, /<CommercialStudio data=\{d\} manager=\{o.manager\}/);
  assert.match(business, /renderEditor: context => <VoucherEditor/);
  assert.match(business, /renderEditor: context => <ServiceAtelierEditor/);
  assert.match(business, /min: Math.max\(1, num\(r\?\.usageCount\)\)/);
  assert.match(business, /map\(key => \[key, str\(v\[key\]\).trim\(\) \|\| null\]\)/);
  assert.match(business, /createDeleteAction\(/);
  assert.match(dialog, /'\/admin\/promotions\/services\/images'/);
  assert.match(dialog, /type="submit" form=\{formId\}/);
  assert.match(dialog, /disabled=\{busy \|\| generating \|\| changed\}/);
  assert.match(source, /pageMeta\(filtered.length, page, pageSize\)/);
  assert.match(source, /<LedgerPagination/);
  assert.match(css, /\.modal:has\(\.voucher-editor\)/);
});
test('filter alignment fixes are scoped and preserve payment accessible select label', () => {
  const global = read('src/styles.css');
  const payment = read('src/pages/payment-workspace.css');
  assert.match(business, /table-toolbar housekeeping-filters/);
  assert.match(global, /\.table-toolbar\.housekeeping-filters\s*\{[^}]*align-items: end/);
  assert.match(global, /\.housekeeping-filters > \.form-field \.control-button \{ height: 44px; min-height: 44px;/);
  assert.match(payment, /\.finance-filters\.online > \.form-field > \.form-label \{ display: none; \}/);
  assert.match(payment, /\.finance-filters\.online > \.form-field \.control-button \{ height: 44px; min-height: 44px;/);
  assert.match(read('src/pages/payment-workspace.tsx'), /<NativeSelect label=\{tr\('Status', 'Trạng thái'\)\} value=\{onlineStatus\}/);
  assert.match(read('src/components/ui.tsx'), /aria-label=\{typeof label === 'string' \? label : undefined\}/);
});
