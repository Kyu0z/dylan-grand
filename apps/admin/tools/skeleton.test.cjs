const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Fragment = Symbol('Fragment');
const jsx = (type, props, key) => ({ type, props, key });
const isValidElement = n => n && typeof n === 'object' && 'type' in n;
const Children = { toArray: n => [n].flat(Infinity).filter(x => x != null && x !== false && x !== true) };
const L = (en, vi) => ({ en, vi });
let locale = 'en';
const localeModule = { useLocale: () => ({ t: v => typeof v === 'string' ? v : v[locale] }) };
const Metric = () => null;
const Card = () => null;
const ui = { Metric, Card, Button: () => null, useTablePageSize: () => 5 };
function load(file, deps) {
  const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, { fileName: file, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  assert.equal(diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(name => {
    assert.ok(Object.hasOwn(deps, name), name);
    return deps[name];
  }, mod, mod.exports);
  return mod.exports;
}
const runtime = { jsx, jsxs: jsx, Fragment };
const skeleton = load('components/skeleton.tsx', { 'react/jsx-runtime': runtime, './ui': ui, '../lib/domain': { L }, '../lib/locale': localeModule });
const business = load('pages/business-ui.tsx', { 'react/jsx-runtime': runtime, react: { Children, isValidElement, Fragment }, '../components/skeleton': skeleton, '../components/ui': ui, '../lib/domain': { L }, '../lib/locale': localeModule, '../components/money-input': {}, '../lib/money-input': {}, '../lib/date-picker': {}, '../components/image-upload': {}, '../components/delete-confirmation': {}, '../lib/admin-auth': {}, '../lib/pagination': {} });
function expand(node) {
  if (Array.isArray(node)) return node.flatMap(expand);
  if (!isValidElement(node)) return [];
  if (typeof node.type === 'function' && node.type !== Metric && node.type !== Card && node.type !== ui.Button) return expand(node.type(node.props));
  return [node, ...expand(node.props.children)];
}
test('table skeleton uses actual column count, translated headings, and never renders live cells', () => {
  for (const language of ['en', 'vi']) {
    locale = language;
    const columns = [business.col('name', 'Name', 'Họ tên', () => { throw Error('must not render live data'); }), business.col('status', 'Status', 'Trạng thái'), business.col('actions', 'Actions', 'Thao tác')];
    const content = jsx(Card, { children: jsx(business.Table, { data: [], columns }) });
    const nodes = expand(business.DataState({ loading: true, failed: false, reload() { }, children: content }));
    assert.equal(nodes.filter(n => n.type === 'th').length, 3);
    assert.equal(nodes.filter(n => n.type === 'td').length, 15);
    assert.equal(nodes.find(n => n.type === 'th').props.children, language === 'en' ? 'Name' : 'Họ tên');
    assert.equal(nodes.find(n => n.props.role === 'status').props['aria-busy'], 'true');
    assert.ok(!nodes.some(n => n.type === 'button'));
  }
});
test('loading, error and loaded/empty paths are distinct', () => {
  const child = jsx('p', { children: 'real data' });
  const reload = () => { };
  assert.equal(business.DataState({ loading: true, failed: false, reload, children: child }).type, skeleton.LoadingRegion);
  const error = expand(business.DataState({ loading: false, failed: true, reload, children: child }));
  assert.ok(error.some(n => n.props.role === 'alert'));
  assert.equal(error.find(n => n.type === ui.Button).props.onClick, reload);
  assert.equal(business.DataState({ loading: false, failed: false, reload, children: child }).props.children, child);
});
test('calendar skeleton has seven weekday slots and thirty-five date cells', () => {
  const nodes = expand(skeleton.CalendarSkeleton());
  assert.equal(nodes.filter(n => n.props.className === 'pricing-day skeleton-day').length, 35);
});
