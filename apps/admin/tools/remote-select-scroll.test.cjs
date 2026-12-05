const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const postcss = require('postcss');

const ui = fs.readFileSync(path.join(__dirname, '../src/components/ui.tsx'), 'utf8');
const css = postcss.parse(fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8'));
const tree = ts.createSourceFile('ui.tsx', ui, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const select = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'NativeSelect');

function declarations(selector) {
  const result = {};
  css.walkRules(selector, rule => {
    rule.walkDecls(decl => { result[decl.prop] = decl.value; });
  });
  return result;
}

test('search is outside the options scroll container and is not sticky', () => {
  const source = select.getText(tree);
  assert.match(source, /remote-select-panel/);
  assert.match(source, /className="remote-select-search"[\s\S]*?<\/div>\s*<\/div>\}\s*<div\s+className="select-options-scroll"/);
  assert.equal(declarations('.remote-select-search').position, undefined);
  assert.equal(declarations('.remote-select-search').flex, '0 0 auto');
  assert.equal(declarations('.select-panel.remote-select-panel').overflow, 'hidden');
  assert.equal(declarations('.select-panel.remote-select-panel')['flex-direction'], 'column');
  assert.equal(declarations('.remote-select-panel > .select-options-scroll')['overflow-y'], 'auto');
  assert.equal(declarations('.remote-select-panel > .select-options-scroll')['min-height'], '0');
});

test('infinite loading follows the inner scroll container and respects request guards', () => {
  let handler;
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(tree) === 'onScroll') handler = node.initializer.expression;
    ts.forEachChild(node, visit);
  }
  visit(select);
  assert.ok(handler);
  assert.match(handler.parent.parent.parent.getText(tree), /className="select-options-scroll"/);
  const createHandler = new Function('remote', `return (${handler.getText(tree)});`);
  let calls = 0;
  const remote = { loading: false, failed: false, hasMore: true, loadMore: () => calls++ };
  const scroll = createHandler(remote);
  const panel = { scrollHeight: 400, scrollTop: 0, clientHeight: 200 };
  scroll({ currentTarget: panel });
  assert.equal(calls, 0);
  panel.scrollTop = 172;
  scroll({ currentTarget: panel });
  assert.equal(calls, 1);
  for (const [key, value] of [['loading', true], ['failed', true], ['hasMore', false]]) {
    const blocked = createHandler({ ...remote, [key]: value });
    blocked({ currentTarget: panel });
  }
  createHandler(undefined)({ currentTarget: panel });
  assert.equal(calls, 1);
});

test('non-search selects retain their original scroll behavior', () => {
  assert.match(select.getText(tree), /remote \? ' remote-select-panel' : ''/);
  assert.equal(declarations('.select-panel')['overflow-y'], 'auto');
  assert.equal(tree.parseDiagnostics.length, 0);
});
