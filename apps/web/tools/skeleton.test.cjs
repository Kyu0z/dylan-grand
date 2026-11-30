const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const jsx = (type, props, key) => ({ type, props, key });
let locale = 'en';
const source = fs.readFileSync(path.join(__dirname, '../src/components/skeleton.tsx'), 'utf8');
const { outputText, diagnostics } = ts.transpileModule(source, { fileName: 'skeleton.tsx', reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
assert.equal(diagnostics.length, 0);
const moduleStub = { exports: {} };
new Function('require','module','exports',outputText)(name => {
  if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: Symbol('Fragment') };
  if (name === './language-provider') return { useI18n: () => ({ locale }) };
  throw Error(name);
}, moduleStub, moduleStub.exports);
const s = moduleStub.exports;
function expand(node) {
  if (Array.isArray(node)) return node.flatMap(expand);
  if (!node || typeof node !== 'object') return [];
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return [node, ...expand(node.props.children)];
}
test('room skeleton mirrors requested number of cards and uses no interactive controls', () => {
  const nodes = expand(s.RoomSkeleton({ variant: 'availability', count: 2 }));
  assert.equal(nodes.filter(n => n.type === 'article').length, 2);
  assert.ok(nodes.some(n => n.props.className?.includes('md:grid-cols-[minmax(0,43fr)_minmax(0,57fr)]')));
  assert.ok(!nodes.some(n => ['button','input','a'].includes(n.type)));
});
test('editorial booking services omit image placeholders unlike experiences cards', () => {
  const booking = expand(s.ServiceSkeleton({ editorial: true }));
  const experiences = expand(s.ServiceSkeleton({ editorial: false }));
  assert.equal(booking.filter(n => n.type === 'article').length, 3);
  assert.ok(!booking.some(n => n.props.className?.includes('aspect-[3/2]')));
  assert.equal(experiences.filter(n => n.props.className?.includes('aspect-[3/2]')).length, 2);
});
test('loading region is localized and announced as busy', () => {
  for (const language of ['en', 'vi']) {
    locale = language;
    const node = s.LoadingRegion({ children: null });
    assert.equal(node.props.role, 'status');
    assert.equal(node.props['aria-busy'], 'true');
    assert.equal(node.props['aria-label'], locale === 'vi' ? 'Đang tải dữ liệu' : 'Loading data');
  }
});
