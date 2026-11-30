// Run from apps/web. Tests the REST and session helpers without a live API.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ts = require('typescript');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dylan-guard-'));
for (const name of ['toast', 'api-client', 'customer-auth']) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', `${name}.ts`), 'utf8');
  const result = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  fs.writeFileSync(path.join(dir, `${name}.js`), result.outputText);
}
const { apiRequest } = require(path.join(dir, 'api-client.js'));
const { refreshCustomerSession, getCustomerToken } = require(path.join(dir, 'customer-auth.js'));
const realFetch = globalThis.fetch;
const store = new Map();
globalThis.sessionStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) };
globalThis.window = new EventTarget();
const rejected = [];
window.addEventListener('dylan-session-rejected', event => rejected.push(event.detail));
const respond = (body, status) => new Response(JSON.stringify(body), { status });
const key = 'dylan-grand-customer-session-v1';
const profile = { id: 'u1', email: 'customer@example.test', fullName: 'Customer', phone: '' };
function session(token = 'token', expiry = Date.now() + 60000) { store.set(key, JSON.stringify({ accessToken: token, expiresAt: expiry, profile })); }

test('only invalid authenticated requests trigger session rejection; guest lookup not found does not', async () => {
  rejected.length = 0;
  globalThis.fetch = async () => respond({ message: 'Unauthorized' }, 401);
  await assert.rejects(apiRequest('/me/bookings', { token: 'token', notifications: 'none' }));
  assert.deepEqual(rejected, [{ token: 'token', path: '/me/bookings', status: 401 }]);
  await assert.rejects(apiRequest('/auth/login', { notifications: 'none' }));
  globalThis.fetch = async () => respond({ message: 'Not found' }, 404);
  await assert.rejects(apiRequest('/bookings/lookup', { notifications: 'none' }));
  assert.equal(rejected.length, 1);
});

test('concurrent checks use one server request and verified profile', async () => {
  session(); let calls = 0;
  globalThis.fetch = async () => { calls++; return respond(profile, 200); };
  assert.deepEqual(await Promise.all([refreshCustomerSession(), refreshCustomerSession()]), ['authenticated', 'authenticated']);
  assert.equal(calls, 1);
});

test('invalid session clears credentials; an unavailable server retains session but blocks private view', async () => {
  session(); globalThis.fetch = async () => respond({ message: 'Unauthorized' }, 401);
  assert.equal(await refreshCustomerSession(), 'anonymous');
  assert.equal(getCustomerToken(), undefined);
  session(); globalThis.fetch = async () => { throw new Error('offline'); };
  assert.equal(await refreshCustomerSession(), 'unavailable');
  assert.equal(getCustomerToken(), 'token');
});

test('a late response from the previous session cannot clear a newly signed-in user', async () => {
  session('old'); let complete;
  globalThis.fetch = () => new Promise(resolve => { complete = resolve; });
  const check = refreshCustomerSession();
  session('new'); complete(respond({ message: 'Unauthorized' }, 401));
  assert.equal(await check, 'authenticated');
  assert.equal(getCustomerToken(), 'new');
});

test('expired local session does not make a private API request', async () => {
  session('expired', Date.now() - 1000);
  globalThis.fetch = async () => assert.fail('expired token must not be sent');
  assert.equal(await refreshCustomerSession(), 'anonymous');
});

test.after(() => { globalThis.fetch = realFetch; delete globalThis.window; delete globalThis.sessionStorage; fs.rmSync(dir, { recursive: true, force: true }); });
