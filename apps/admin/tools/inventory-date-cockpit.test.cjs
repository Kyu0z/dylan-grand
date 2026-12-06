const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
function load(file, dependencies) {
  const result = ts.transpileModule(source(file), {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  assert.equal(result.diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(name => dependencies[name], mod, mod.exports);
  return mod.exports;
}

// Extract the actual date helpers from business-ui without loading the admin app.
const ast = ts.createSourceFile('business-ui.tsx', source('pages/business-ui.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const helpers = ast.statements.filter(node =>
  ts.isFunctionDeclaration(node) && node.name?.text === 'plusDays' ||
  ts.isVariableStatement(node) && ['str', 'date', 'displayDate', 'today'].includes(node.declarationList.declarations[0].name.getText(ast)),
).map(node => node.getText(ast)).join('\n');
const helperJS = ts.transpileModule(helpers, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const dateHelpers = {};
new Function('exports', 'hotelNow', helperJS)(dateHelpers, () => '2026-12-06T20:00');
const jsx = (type, props) => ({ type, props });
const components = Object.fromEntries(['Button', 'Card', 'Icon', 'SearchBox', 'TextInput'].map(name => [name, function component() {}]));
let language = 'vi';
const { InventoryDateCockpit } = load('pages/inventory-date-cockpit.tsx', {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  '../components/ui': components,
  '../lib/domain': { L: (en, vi) => ({ en, vi }) },
  '../lib/locale': { useLocale: () => ({ language, t: value => value[language] }) },
  './business-ui': dateHelpers,
  './inventory-date-cockpit.css': {},
});
const nodes = value => Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === 'object' && value.props ? [value, ...nodes(value.props.children)] : [];
const words = value => Array.isArray(value) ? value.map(words).join('') : value && typeof value === 'object' && value.props ? words(value.props.children) : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
function setup(overrides = {}) {
  const changes = { from: [], length: [], search: [] };
  const tree = InventoryDateCockpit({
    from: '2026-12-06', length: 7, search: '',
    onFromChange: value => changes.from.push(value),
    onLengthChange: value => changes.length.push(value),
    onSearchChange: value => changes.search.push(value),
    ...overrides,
  });
  return { tree, elements: nodes(tree), changes };
}

test('date focal point and visible inclusive period are based on the selected date', () => {
  const { tree } = setup();
  assert.match(words(tree), /06\/12\/2026 – 12\/12\/2026/);
  const yearBoundary = setup({ from: '2026-12-28', length: 14 });
  assert.match(words(yearBoundary.tree), /28\/12\/2026 – 10\/01\/2027/);
});

test('previous and next retain the existing 7-day and 14-day jumps', () => {
  for (const length of [7, 14]) {
    const { elements, changes } = setup({ length });
    const nav = elements.filter(node => node.props.className === 'btn btn-secondary inventory-cockpit-step');
    assert.equal(nav.length, 2);
    nav.forEach(node => node.props.onClick());
    assert.deepEqual(changes.from, [dateHelpers.plusDays('2026-12-06', -length), dateHelpers.plusDays('2026-12-06', length)]);
  }
});

test('period segments are controlled, accessible and only offer existing lengths', () => {
  const { elements, changes } = setup({ length: 14 });
  const periods = elements.filter(node => node.type === 'button' && 'aria-pressed' in node.props);
  assert.deepEqual(periods.map(node => node.props['aria-pressed']), [false, true]);
  periods.forEach(node => node.props.onClick());
  assert.deepEqual(changes.length, [7, 14]);
});

test('custom date input keeps existing clear behavior; Today uses hotel date', () => {
  const { elements, changes } = setup({ from: '2026-11-30' });
  const picker = elements.find(node => node.type === components.TextInput);
  assert.equal(picker.props.type, 'date');
  assert.equal(picker.props.value, '2026-11-30');
  picker.props.onChange({ target: { value: '' } });
  picker.props.onChange({ target: { value: '2027-01-01' } });
  elements.find(node => node.props.className === 'inventory-cockpit-today').props.onClick();
  assert.deepEqual(changes.from, ['2027-01-01', '2026-12-06']);
});

test('room number search keeps its existing controlled value and callback', () => {
  const { elements, changes } = setup({ search: '20' });
  const search = elements.find(node => node.type === components.SearchBox);
  assert.equal(search.props.value, '20');
  search.props.onChange('203');
  assert.deepEqual(changes.search, ['203']);
});

test('toolbar supports EN and VI without emoji icons', () => {
  try {
    language = 'en';
    assert.match(words(setup().tree), /December 2026/);
    assert.match(words(setup().tree), /7 days/);
    language = 'vi';
    assert.match(words(setup().tree), /7 ngày/);
    assert.doesNotMatch(source('pages/inventory-date-cockpit.tsx'), /\p{Extended_Pictographic}/u);
  } finally {
    language = 'vi';
  }
});

test('inventory uses existing query, page state, permissions and both original tables', () => {
  const business = source('pages/business.tsx').split('function Inventory() {')[1].split('function Pricing() {')[0];
  assert.ok(business.includes('`/admin/inventory?checkIn=${from}&checkOut=${to}`'));
  assert.ok(business.includes('const to = plusDays(from, length)'));
  assert.ok(business.includes('onFromChange={setFrom}'));
  assert.ok(business.includes('onLengthChange={setLength}'));
  assert.ok(business.includes('onSearchChange={setSearch}'));
  assert.ok(business.includes('action={o.manager && <Button'));
  assert.ok(business.includes('resetKey={`${from}:${length}:${search}`}'));
  assert.ok(business.includes('rooms.filter(r => str(r.number).includes(search))'));
  assert.equal((business.match(/<Table pinnedFirst/g) || []).length, 2);
});
