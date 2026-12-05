const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const read = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const source = read('pages/payment-workspace.tsx');
const tree = ts.createSourceFile('payment-workspace.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const rowFunction = tree.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'detailRow');
const compiled = ts.transpileModule(`${rowFunction.getText(tree)}\nmodule.exports = detailRow;`, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
class MockElement {
  constructor(control = false) { this.control = control; }
  closest() { return this.control ? this : null; }
}
const mod = { exports: {} };
new Function('module', 'Element', compiled)(mod, MockElement);
const detailRow = mod.exports;

test('clicking the non-control part of a row opens details; nested controls do not', () => {
  let opened = 0;
  const props = detailRow('Detail', () => opened++);
  props.onClick({ target: new MockElement() });
  props.onClick({ target: new MockElement(true) });
  assert.equal(opened, 1);
  assert.equal(props.tabIndex, 0);
});

test('Enter and Space open a focused row, without hijacking child buttons', () => {
  let opened = 0;
  let prevented = 0;
  const props = detailRow('Detail', () => opened++);
  const row = {};
  for (const key of ['Enter', ' ', 'Tab']) props.onKeyDown({ target: row, currentTarget: row, key, preventDefault: () => prevented++ });
  props.onKeyDown({ target: {}, currentTarget: row, key: 'Enter', preventDefault: () => prevented++ });
  assert.equal(opened, 2);
  assert.equal(prevented, 2);
});

test('both payment tables use row details without the old eye button', () => {
  assert.equal((source.match(/\.\.\.detailRow\(/g) || []).length, 2);
  assert.doesNotMatch(source, /EyeButton/);
  assert.match(read('pages/payment-workspace.css'), /cursor:\s*url\(/);
});

test('guest review controls send independent changes and retain role checks', () => {
  const guest = read('pages/guest-workspace.tsx');
  assert.match(guest, /user\?\.role === ['"]ADMIN['"] \|\| user\?\.role === ['"]MANAGER['"]/);
  assert.match(guest, /\{ response: response\.trim\(\) \}\s*:\s*\{ isVisible: action\.kind === ['"]publish['"] \}/);
  assert.match(guest, /icon=['"]eye['"]/);
  assert.match(guest, /icon=['"]eye-off['"]/);
});
