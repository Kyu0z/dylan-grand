const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ConciergeBudget, containsPrivateData } = require(process.env.CONCIERGE_TEST_MODULE || '../dist/modules/concierge/concierge-limits.js');
const now = Date.parse('2026-12-11T08:00:00Z');

test('reserve four calls and reject concurrent requests for the same client', () => {
  const b = new ConciergeBudget();
  const release = b.acquire('one', 100, now);
  assert.equal(typeof release, 'function');
  assert.equal(b.acquire('one', 100, now), null);
  release();
  assert.equal(typeof b.acquire('one', 100, now), 'function');
});

test('reject a third concurrent request globally', () => {
  const b = new ConciergeBudget();
  b.acquire('one', 100, now);
  b.acquire('two', 100, now);
  assert.equal(b.acquire('three', 100, now), null);
});

test('daily worst-case reservation resets on UTC day boundary', () => {
  const b = new ConciergeBudget();
  b.acquire('one', 4, now)();
  assert.equal(b.acquire('two', 4, now + 60000), null);
  assert.equal(typeof b.acquire('two', 4, now + 86400000), 'function');
});

test('client and global minute limits apply without refunding reserved quota', () => {
  const b = new ConciergeBudget();
  for (let i = 0; i < 3; i++) b.acquire('one', 100, now)();
  assert.equal(b.acquire('one', 100, now), null);
  assert.equal(b.acquire('two', 100, now), null);
  assert.equal(typeof b.acquire('two', 100, now + 60000), 'function');
});

test('private data screening blocks common secrets and keeps date ranges valid', () => {
  for (const text of ['test@example.com', 'DGH-1234567890AB', '0912 345 678', 'a'.repeat(64), 'gsk_abcdefghijklmnop']) assert.equal(containsPrivateData(text), true, text);
  for (const text of ['2026-12-20 - 2026-12-23', '20/12/2026 đến 23/12/2026', '5.000.000 VND', '2 adults and 1 child']) assert.equal(containsPrivateData(text), false, text);
});
