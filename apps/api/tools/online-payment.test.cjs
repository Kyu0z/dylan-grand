const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const policy = require('../dist/core/payment-policy');
const gateway = require('../dist/core/payment-gateway');
const input = { lines: [{ amountVnd: 3250000 }, { amountVnd: 3250000 }, { amountVnd: 2250000 }], discount: 875000, total: 7875000, rate: 'FLEXIBLE', checkIn: new Date('2026-12-12'), checkOut: new Date('2026-12-15'), checkInTime: '14:00', checkOutTime: '12:00', freeHours: 48, locale: 'vi' };
test('first-night deposit uses net weekend price, not percentage of total', () => {
  const result = policy.paymentPolicy(input);
  assert.equal(result.requiredDepositVnd, 2925000);
  assert.equal(result.payNowVnd, 2925000);
  assert.equal(result.firstNightAmountVnd, 2925000);
});
test('Flexible full payment and Non-refundable mandatory full', () => {
  assert.equal(policy.paymentPolicy({ ...input, choice: 'FULL' }).payNowVnd, input.total);
  assert.equal(policy.paymentPolicy({ ...input, rate: 'NON_REFUNDABLE', freeHours: null, choice: 'DEPOSIT' }).payNowVnd, input.total);
});
test('one night, no extras: deposit equals total; extra services are excluded', () => {
  assert.equal(policy.paymentPolicy({ ...input, lines: [{ amountVnd: 2250000 }], discount: 0, total: 2250000 }).payNowVnd, 2250000);
  assert.equal(policy.paymentPolicy({ ...input, lines: [{ amountVnd: 2250000 }], discount: 0, total: 2530000 }).payNowVnd, 2250000);
});
test('deterministic discount rounding, including high safe VND values', () => {
  assert.equal(policy.netFirstNight([{ amountVnd: 100 }, { amountVnd: 200 }], 100), 67);
  assert.equal(policy.netFirstNight([{ amountVnd: 2000000000 }], 1999999999), 1);
});
test('arrival and cancellation deadlines use hotel timezone; 24h capped by checkout', () => {
  const result = policy.paymentPolicy(input);
  assert.equal(result.checkInAt, '2026-12-12T07:00:00.000Z');
  assert.equal(result.cancellationDeadlineAt, '2026-12-10T07:00:00.000Z');
  assert.equal(policy.noShowDeadline(new Date(result.checkInAt), new Date(result.checkOutAt)).toISOString(), '2026-12-13T07:00:00.000Z');
  assert.equal(policy.noShowDeadline(new Date(result.checkInAt), new Date('2026-12-13T05:00:00Z')).toISOString(), '2026-12-13T05:00:00.000Z');
});
test('VNPAY canonical form and signature reject tampering', () => {
  const p = { vnp_TxnRef: 'ABC', vnp_OrderInfo: 'Test hotel', vnp_Amount: '12300' };
  const expected = 'vnp_Amount=12300&vnp_OrderInfo=Test+hotel&vnp_TxnRef=ABC';
  assert.equal(gateway.canonical(p), expected);
  const signed = { ...p, vnp_SecureHash: crypto.createHmac('sha512', 'test').update(expected).digest('hex') };
  assert.equal(gateway.verifySignature(signed, 'test'), true);
  assert.equal(gateway.verifySignature({ ...signed, vnp_Amount: '1' }, 'test'), false);
  assert.equal(gateway.verifySignature(signed, 'other'), false);
});
test('all three VNPAY channels, correct amount unit and expiry', () => {
  const config = { provider: 'VNPAY', environment: 'sandbox', merchant: 'TEST1234', secret: 'test', returnUrl: 'http://localhost:3000/payment/return' };
  const adapter = new gateway.VnpayGateway(config);
  for (const channel of ['VNPAYQR', 'VNBANK', 'INTCARD']) {
    const url = new URL(adapter.create({ id: 'order1', channel, amountVnd: 2250000, createdAt: new Date('2026-12-01T07:00:00Z'), expiresAt: new Date('2026-12-01T07:15:00Z') }, '127.0.0.1', 'vi'));
    const params = Object.fromEntries(url.searchParams);
    assert.equal(url.hostname, 'sandbox.vnpayment.vn');
    assert.equal(params.vnp_BankCode, channel); assert.equal(params.vnp_Amount, '225000000'); assert.equal(params.vnp_ExpireDate, '20261201141500');
    assert.equal(gateway.verifySignature(params, 'test'), true);
  }
});
test('mock fails closed in production and when unconfigured', () => {
  const old = { ...process.env };
  try {
    process.env.PAYMENT_PROVIDER = 'MOCK'; process.env.PAYMENT_ENABLE_MOCK = 'true'; process.env.NODE_ENV = 'production';
    assert.equal(gateway.gatewayConfig(), null);
    process.env.NODE_ENV = 'development'; assert.equal(gateway.gatewayConfig().provider, 'MOCK');
    delete process.env.PAYMENT_ENABLE_MOCK; assert.equal(gateway.gatewayConfig(), null);
    process.env.PAYMENT_PROVIDER = 'VNPAY'; process.env.PAYMENT_MODE = 'production'; assert.equal(gateway.gatewayConfig(), null);
  } finally { for (const k of Object.keys(process.env)) if (!(k in old)) delete process.env[k]; Object.assign(process.env, old); }
});
test('query and refund pipe signatures preserve field order', () => {
  assert.equal(gateway.pipeSignature({ a: 'one', b: 'two' }, ['b', 'a'], 'x'), crypto.createHmac('sha512', 'x').update('two|one').digest('hex'));
});
