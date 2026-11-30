const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(relative, dependencies = {}) {
  const file = path.join(__dirname, '../src', relative);
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  assert.equal(result.diagnostics.length, 0);
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', result.outputText)(name => dependencies[name], mod, mod.exports);
  return mod.exports;
}
const lib = load('lib/pagination.ts');
const { pageMeta, pageRange, PAGE_SIZES } = lib;
test('default sizes and partial final page are exact', () => {
  assert.deepEqual(PAGE_SIZES, [5, 10, 20, 50]);
  assert.deepEqual(pageMeta(248, 50, 5), { page: 50, pageSize: 5, totalItems: 248, totalPages: 50 });
  assert.deepEqual(pageRange(pageMeta(248, 50, 5)), { first: 246, last: 248 });
  assert.deepEqual(pageRange(pageMeta(248, 1, 50)), { first: 1, last: 50 });
});
test('empty list and deletion of last row clamp to a valid page', () => {
  assert.deepEqual(pageMeta(0, 99, 5), { page: 1, pageSize: 5, totalItems: 0, totalPages: 0 });
  assert.deepEqual(pageRange(pageMeta(0, 1, 5)), { first: 0, last: 0 });
  assert.equal(pageMeta(20, 5, 5).page, 4);
});
const jsx = (type, props) => ({ type, props });
const NativeSelect = () => null;
let lang = 'en';
const { LedgerPagination } = load('components/ledger-pagination.tsx', {
  'react/jsx-runtime': { jsx, jsxs: jsx }, './ui': { NativeSelect }, '../lib/pagination': lib,
  '../lib/locale': { useLocale: () => ({ language: lang, t: value => value[lang] }) },
  '../lib/domain': { L: (en, vi) => ({ en, vi }) },
});
function nodes(value) { return Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === 'object' && value.props ? [value, ...nodes(value.props.children)] : []; }
test('Signature Ledger has custom localized page-size select and boundary-aware controls', () => {
  for (lang of ['en', 'vi']) {
    let page, size;
    const tree = nodes(LedgerPagination({ ...pageMeta(248, 1, 5), onPage: v => page = v, onPageSize: v => size = v }));
    const select = tree.find(n => n.type === NativeSelect);
    assert.equal(select.props.label, lang === 'en' ? 'Rows per page' : 'Số dòng mỗi trang');
    assert.deepEqual(select.props.choices.map(c => c.value), ['5', '10', '20', '50']);
    select.props.onChange({ target: { value: '20' } }); assert.equal(size, 20);
    const buttons = tree.filter(n => n.type === 'button');
    assert.deepEqual(buttons.map(b => b.props.disabled), [true, true, false, false]);
    buttons[3].props.onClick(); assert.equal(page, 50);
  }
});
