const { test } = require('node:test');
const assert = require('node:assert/strict');
const { containsPrivateData, describeConciergeError } = require(process.env.CONCIERGE_TEST_MODULE || '../dist/modules/concierge/concierge-limits.js');

test('private data screening blocks common secrets and keeps date ranges valid', () => {
  for (const text of ['test@example.com', 'DGH-1234567890AB', '0912 345 678', 'a'.repeat(64), 'gsk_abcdefghijklmnop']) assert.equal(containsPrivateData(text), true, text);
  for (const text of ['2026-12-20 - 2026-12-23', '20/12/2026 đến 23/12/2026', '5.000.000 VND', '2 adults and 1 child']) assert.equal(containsPrivateData(text), false, text);
});


test('classifies upstream rate limiting without leaking prompt data', () => {
  const result = describeConciergeError({ name: 'AI_APICallError', statusCode: 429, message: 'private@example.com' });
  assert.equal(result.code, 'CONCIERGE_PROVIDER_RATE_LIMIT');
  assert.equal(result.status, 429);
  assert.equal(result.log, 'AI_APICallError (HTTP 429)');
});

test('classifies nested provider errors and handles unexpected error types', () => {
  assert.equal(describeConciergeError({ cause: { statusCode: 429 } }).status, 429);
  assert.equal(describeConciergeError(new Error('secret')).log, 'Error');
  assert.equal(describeConciergeError(null).status, 503);
});
