const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const jsx = (type, props) => ({ type, props });
const components = Object.fromEntries(['Badge', 'Button', 'Card', 'Empty', 'Icon', 'LedgerPagination', 'LoadingRegion', 'Skeleton'].map(name => [name, function component() {}]));
let language = 'vi';
const file = 'pages/property-passport.tsx';
const result = ts.transpileModule(source(file), { fileName: file, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
assert.equal(result.diagnostics.length, 0);
const mod = { exports: {} };
const deps = {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  '../components/ui': components,
  '../components/ledger-pagination': components,
  '../components/skeleton': components,
  '../lib/domain': { L: (en, vi) => ({ en, vi }) },
  '../lib/locale': { useLocale: () => ({ language, t: value => value[language] }) },
  '../lib/date-picker': { hotelNow: instant => new Date(instant.getTime() + 7 * 3600000).toISOString() },
  './business-ui': { str: value => typeof value === 'string' || typeof value === 'number' ? String(value) : '', displayDate: value => value.slice(0, 10).split('-').reverse().join('/') },
  './property-passport.css': {},
};
new Function('require', 'module', 'exports', result.outputText)(name => deps[name], mod, mod.exports);
const { PropertyPassport, ConciergeLetters } = mod.exports;
function nodes(value) {
  return Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === 'object' && value.props ? [value, ...nodes(value.props.title), ...nodes(value.props.subtitle), ...nodes(value.props.action), ...nodes(value.props.children)] : [];
}
function words(value) {
  return Array.isArray(value) ? value.map(words).join(' ') : value && typeof value === 'object' && value.props ? [value.props.title, value.props.subtitle, value.props.action, value.props.children].map(words).join(' ') : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}
const property = { nameEn: 'Dylan Grand Hotel', nameVi: 'Khách sạn Dylan Grand', email: 'hotel@example.test', phone: '12345', address: 'Oxfordshire', descriptionEn: 'English description', descriptionVi: 'Mô tả tiếng Việt', checkInTime: '14:00', checkOutTime: '12:00' };
const rows = [{ id: 'pending', name: 'Syrena', email: 'guest@example.test', topic: 'Experiences', message: 'Full message\nSecond line', resolved: false, createdAt: '2026-12-05T20:00:00Z' }, { id: 'done', name: 'Guest', email: 'other@example.test', topic: 'Stay', message: 'Handled message', resolved: true, createdAt: '2026-12-01T00:00:00Z', resolvedAt: '2026-12-02T00:00:00Z' }];
const paging = { page: 1, pageSize: 5, totalPages: 2, totalItems: 7, onPage() {}, onPageSize() {} };
const setup = overrides => ConciergeLetters({ data: { data: { counts: { pending: 5, done: 2 } }, items: rows, pagination: paging, pageSize: 5, loading: false, failed: false }, status: 'all', search: '', onStatusChange() {}, onSearchChange() {}, onResolve() {}, ...overrides });

test('Property Passport retains every field and the real brand asset', () => {
  const tree = PropertyPassport({ data: { data: property }, onEdit() {} });
  for (const value of Object.values(property)) assert.ok(words(tree).includes(value), value);
  const image = nodes(tree).find(node => node.type === 'img');
  assert.equal(image.props.src, '/brand/dylan-art-deco-stacked.svg');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', image.props.src)));
});
test('Edit stays available for loaded property and disabled while loading', () => {
  let edits = 0;
  const tree = PropertyPassport({ data: { data: property }, onEdit: () => edits++ });
  const button = nodes(tree).find(node => node.type === components.Button);
  assert.equal(button.props.disabled, undefined);
  button.props.onClick();
  assert.equal(edits, 1);
  const loading = PropertyPassport({ data: { data: null, loading: true }, onEdit() {} });
  assert.equal(nodes(loading).find(node => node.type === components.Button).props.disabled, true);
  assert.ok(nodes(loading).some(node => node.type === components.LoadingRegion));
});
test('letters expose full text, sender details, status and hotel-local date', () => {
  const tree = setup();
  for (const value of ['Syrena', 'guest@example.test', 'Full message\nSecond line', '06/12/2026', 'Chờ xử lý', 'Đã xử lý', '02/12/2026']) assert.ok(words(tree).includes(value), value);
  assert.equal(nodes(tree).filter(node => node.type === 'article').length, 2);
});
test('only unresolved enquiries have a resolve button, invoking the original row', () => {
  const changes = [];
  const tree = setup({ onResolve: row => changes.push(row.id) });
  const buttons = nodes(tree).filter(node => node.type === components.Button);
  assert.equal(buttons.length, 1);
  buttons[0].props.onClick();
  assert.deepEqual(changes, ['pending']);
});
test('status and search controls are controlled and existing pagination is reused', () => {
  const filters = [], searches = [];
  const tree = setup({ status: 'pending', search: 'guest', onStatusChange: value => filters.push(value), onSearchChange: value => searches.push(value) });
  const buttons = nodes(tree).filter(node => node.type === 'button');
  assert.deepEqual(buttons.map(node => node.props['aria-pressed']), [false, true, false]);
  buttons.forEach(node => node.props.onClick());
  assert.deepEqual(filters, ['all', 'pending', 'done']);
  const input = nodes(tree).find(node => node.type === 'input');
  assert.equal(input.props.value, 'guest');
  input.props.onChange({ target: { value: 'new query' } });
  assert.deepEqual(searches, ['new query']);
  assert.equal(nodes(tree).find(node => node.type === components.LedgerPagination).props.totalItems, 7);
});
test('English content and empty state use real locale translations', () => {
  language = 'en';
  try {
    const tree = setup({ data: { items: [], data: { counts: { pending: 0, done: 0 } }, pagination: paging } });
    assert.ok(words(tree).includes('Guest enquiries'));
    assert.equal(nodes(tree).find(node => node.type === components.Empty).props.message, 'No matching enquiries.');
  } finally { language = 'vi'; }
});
test('Hotel retains server pagination, action endpoints and confirmation; cockpit remains wired', () => {
  const business = source('pages/business.tsx');
  assert.match(business, /usePagedData\('\/admin\/hotel\/inquiries', \{ status: inquiryStatus, q: inquiryQuery \}\)/);
  assert.match(business, /\/admin\/hotel\/inquiries\/\$\{pathId\(r.id\)\}\/resolve`\s*,\s*'PATCH'/);
  assert.match(business, /Mark this guest enquiry as handled\./);
  assert.match(business, /<InventoryDateCockpit/);
  assert.match(business, /<PaymentWorkspace/);
  assert.match(business, /<GuestWorkspace/);
});
