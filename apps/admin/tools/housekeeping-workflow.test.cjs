// Run with Node's built-in test runner; requires the project's TypeScript dependency.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
const compiled = ts.transpileModule(read('pages/housekeeping-workflow.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
const mod = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputText)(() => ({ L: (en, vi) => ({ en, vi }) }), mod, mod.exports);
const { housekeepingActions, housekeepingActionLabel, housekeepingActionDetail, housekeepingStatusLabel } = mod.exports;
const business = read('pages/business.tsx');
const page = business.slice(business.indexOf('function Housekeeping()'), business.indexOf('function Guests()'));

test('Housekeeping can complete cleaning, but cannot inspect or reject a clean room', () => {
  assert.deepEqual(housekeepingActions('DIRTY', 'HOUSEKEEPING'), ['CLEAN']);
  assert.deepEqual(housekeepingActions('CLEAN', 'HOUSEKEEPING'), []);
  assert.deepEqual(housekeepingActions('INSPECTED', 'HOUSEKEEPING'), ['DIRTY']);
});
test('Manager and Admin can inspect or request re-cleaning only when clean', () => {
  for (const role of ['ADMIN', 'MANAGER']) {
    assert.deepEqual(housekeepingActions('DIRTY', role), ['CLEAN']);
    assert.deepEqual(housekeepingActions('CLEAN', role), ['INSPECTED', 'DIRTY']);
    assert.deepEqual(housekeepingActions('INSPECTED', role), ['DIRTY']);
  }
});
test('Reception and unknown roles are read-only; unknown statuses never offer mutations', () => {
  for (const role of ['RECEPTIONIST', 'CUSTOMER', undefined, 'UNKNOWN']) {
    for (const status of ['DIRTY', 'CLEAN', 'INSPECTED']) assert.deepEqual(housekeepingActions(status, role), []);
  }
  assert.deepEqual(housekeepingActions('UNKNOWN', 'ADMIN'), []);
});
test('bilingual action labels describe distinct operations and confirmation', () => {
  assert.equal(housekeepingActionLabel('DIRTY', 'CLEAN').vi, 'Hoàn tất dọn phòng');
  assert.equal(housekeepingActionLabel('CLEAN', 'DIRTY').vi, 'Yêu cầu dọn lại');
  assert.equal(housekeepingActionLabel('INSPECTED', 'DIRTY').vi, 'Đánh dấu cần dọn');
  assert.equal(housekeepingActionLabel('CLEAN', 'INSPECTED').en, 'Confirm inspection');
  assert.match(housekeepingActionDetail('204', 'DIRTY', 'CLEAN').vi, /chờ kiểm tra/);
  assert.match(housekeepingStatusLabel('CLEAN').en, /awaiting inspection/);
});
test('page uses current session role, guarded actions, expected status and waiting notice', () => {
  assert.match(page, /const role = user\?\.role/);
  assert.match(page, /housekeepingActions\(r\.cleaningStatus, role\)/);
  assert.match(page, /expectedStatus: r\.cleaningStatus/);
  assert.match(page, /Chờ quản lý kiểm tra/);
  assert.match(page, /disabled=\{disabled\}/);
  assert.match(page, /d\.refreshing \|\| d\.refreshFailed/);
  assert.match(page, /<Table pinnedFirst resetKey=/);
  assert.match(page, /table-toolbar housekeeping-filters/);
});
test('table width is fixed only inside housekeeping board', () => {
  assert.match(page, /<Card className="housekeeping-board"/);
  assert.match(read('styles.css'), /\.housekeeping-board \.data-table \{\s*table-layout: fixed;/);
  assert.match(read('styles.css'), /\.housekeeping-board \.live-actions \{ justify-content: flex-start; flex-wrap: wrap; \}/);
});
