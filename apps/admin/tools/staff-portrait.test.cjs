const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');

const sourceRoot = path.join(__dirname, '..', 'src');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dylan-staff-portrait-'));
for (const name of ['lib/domain', 'lib/staff-access', 'lib/pagination', 'pages/housekeeping-workflow', 'pages/staff-portrait-model']) {
  const source = fs.readFileSync(path.join(sourceRoot, `${name}.ts`), 'utf8');
  const output = path.join(dir, `${name}.js`);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText);
}
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const { accountStatus, visibleStaff, mayManage, staffCounts, filterStaff, initials, roleCapabilities, accessChanges } = require(path.join(dir, 'pages/staff-portrait-model.js'));
const { roles, manageableRoles, canAccess } = require(path.join(dir, 'lib/staff-access.js'));
const { nav } = require(path.join(dir, 'lib/domain.js'));
const { pageMeta } = require(path.join(dir, 'lib/pagination.js'));
const account = (id, role, isActive = true, pendingActivation = false) => ({
  id, role, isActive, pendingActivation, fullName: `Employee ${id}`, email: `${id}@example.com`, createdAt: '',
});
const staff = [account('admin', 'ADMIN'), account('manager', 'MANAGER'), account('reception', 'RECEPTIONIST'), account('house', 'HOUSEKEEPING', false, true), account('locked', 'HOUSEKEEPING', false)];

test('scope and counts respect existing permissions', () => {
  assert.equal(visibleStaff(staff, 'ADMIN').length, 5);
  assert.deepEqual(visibleStaff(staff, 'MANAGER').map(x => x.id), ['reception', 'house', 'locked']);
  assert.deepEqual(visibleStaff(staff, 'RECEPTIONIST'), []);
  assert.deepEqual(visibleStaff(staff, 'HOUSEKEEPING'), []);
  assert.deepEqual(staffCounts(visibleStaff(staff, 'MANAGER')), { all: 3, active: 1, pending: 1, locked: 1 });
});

test('pending activation is distinguished from locked accounts', () => {
  assert.equal(accountStatus(staff[3]), 'pending');
  assert.equal(accountStatus(staff[4]), 'locked');
  assert.equal(accountStatus(staff[0]), 'active');
  assert.equal(accountStatus(account('edge', 'ADMIN', true, true)), 'pending');
});

test('self actions are forbidden and target roles follow current role map', () => {
  for (const role of roles) {
    const actor = account('self', role);
    assert.equal(mayManage(actor, actor), false);
    for (const target of roles) {
      assert.equal(mayManage(actor, account('other', target)), manageableRoles(role).includes(target));
    }
  }
});

test('name, email, role and status filters compose before pagination', () => {
  const scoped = visibleStaff(staff, 'MANAGER');
  assert.deepEqual(filterStaff(scoped, ' HOUSE@EXAMPLE.COM ', 'HOUSEKEEPING', 'pending').map(x => x.id), ['house']);
  assert.deepEqual(filterStaff(scoped, 'employee', 'HOUSEKEEPING', 'active'), []);
  const filtered = filterStaff(scoped, '', 'HOUSEKEEPING', 'all');
  assert.equal(pageMeta(filtered.length, 4, 5).page, 1);
  assert.equal(filtered.length, 2);
});

test('avatar initials handle unicode and empty names', () => {
  assert.equal(initials('  Linh Cao  '), 'LC');
  assert.equal(initials('Đỗ Anh'), 'ĐA');
  assert.equal(initials(' '), '—');
});

test('passport module summary uses existing navigation access rules', () => {
  for (const role of roles) {
    assert.deepEqual(roleCapabilities(role).filter(x => x.key.startsWith('/')).map(x => x.key), nav.filter(x => canAccess(role, x.path)).map(x => x.path));
  }
});

test('housekeeping capability and role-change diff reflect updated inspection RBAC', () => {
  const keys = role => roleCapabilities(role).map(x => x.key);
  assert.ok(keys('HOUSEKEEPING').includes('clean'));
  assert.ok(!keys('HOUSEKEEPING').includes('inspect'));
  assert.ok(!keys('RECEPTIONIST').includes('clean'));
  assert.ok(keys('MANAGER').includes('inspect'));
  const diff = accessChanges('HOUSEKEEPING', 'RECEPTIONIST');
  assert.ok(diff.added.some(x => x.key === '/front-desk'));
  assert.ok(diff.removed.some(x => x.key === 'clean'));
  assert.deepEqual(accessChanges('ADMIN', 'ADMIN'), { added: [], removed: [] });
  assert.ok(accessChanges('MANAGER', 'ADMIN').added.some(x => x.key === 'manage:ADMIN'));
});

test('editor and page retain API contracts and accessible role selection', () => {
  const page = fs.readFileSync(path.join(sourceRoot, 'pages/staff.tsx'), 'utf8');
  const editor = fs.readFileSync(path.join(sourceRoot, 'pages/staff-portrait-editor.tsx'), 'utf8');
  for (const endpoint of ['/admin/staff', '/resend-invitation', '/active', '/role']) assert.ok(page.includes(endpoint));
  assert.match(page, /locale: language/);
  assert.match(page, /mutationLock\.current/);
  assert.match(page, /<LedgerPagination/);
  assert.match(editor, /permitted\.map/);
  assert.match(editor, /aria-pressed/);
  assert.doesNotMatch(editor, /NativeSelect/);
  assert.match(editor, /role !== account\.role/);
  for (const [filename, source] of [['staff.tsx', page], ['staff-portrait-editor.tsx', editor]]) {
    const result = ts.transpileModule(source, { fileName: filename, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
    assert.deepEqual(result.diagnostics, []);
  }
});
