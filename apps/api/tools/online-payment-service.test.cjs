const { test } = require('node:test');
const assert = require('node:assert/strict');
const { OnlinePaymentService } = require('../dist/core/online-payment.service');
const { signature } = require('../dist/core/payment-gateway');
function fixture({ late = false, provider = 'VNPAY' } = {}) {
  const booking = { id: 'b1', code: 'DGH-TEST', status: 'PENDING', holdExpiresAt: new Date(Date.now() + (late ? -1 : 1) * 600000), paymentPolicySnapshot: null, customerId: 'u1' };
  const order = { id: 'order1', bookingId: 'b1', booking, provider, merchant: provider === 'MOCK' ? 'LOCAL_MOCK' : 'TEST1234', environment: provider === 'MOCK' ? 'test' : 'sandbox', amountVnd: 2250000, channel: 'VNPAYQR', expiresAt: booking.holdExpiresAt, createdAt: new Date(), status: 'PENDING', transactionRef: null };
  const ledger = []; const audit = [];
  const tx = {
    $queryRaw: async () => [{ locked: 1 }],
    paymentOrder: { findUnique: async ({ where }) => where.id === order.id ? order : null, findUniqueOrThrow: async () => order, update: async ({ data }) => Object.assign(order, data) },
    booking: { findUnique: async () => ({ ...booking, paymentOrder: order }), update: async ({ data }) => Object.assign(booking, data) },
    paymentTransaction: { findUnique: async ({ where }) => ledger.find(x => x.idempotencyKey === where.idempotencyKey), create: async ({ data }) => { ledger.push(data); return data; } },
    auditLog: { create: async ({ data }) => audit.push(data) },
    $transaction: async fn => fn(tx)
  }; return { service: new OnlinePaymentService(tx), booking, order, ledger, audit, tx };
}
function vnpayEnv() { Object.assign(process.env, { PAYMENT_PROVIDER: 'VNPAY', PAYMENT_MODE: 'sandbox', VNPAY_TMN_CODE: 'TEST1234', VNPAY_HASH_SECRET: 'secret', VNPAY_RETURN_URL: 'http://localhost:3000/payment/return' }); }
function ipn(changes = {}) { const p = { vnp_TmnCode: 'TEST1234', vnp_TxnRef: 'order1', vnp_Amount: '225000000', vnp_ResponseCode: '00', vnp_TransactionStatus: '00', vnp_TransactionNo: '1234', ...changes }; return { ...p, vnp_SecureHash: signature(p, 'secret') }; }
test('signed IPN confirms booking and records money exactly once', async () => { vnpayEnv(); const f = fixture(); assert.equal((await f.service.ipn(ipn())).RspCode, '00'); assert.equal(f.booking.status, 'CONFIRMED'); assert.equal(f.ledger.length, 1); assert.equal((await f.service.ipn(ipn())).RspCode, '02'); assert.equal(f.ledger.length, 1); });
test('invalid signature, amount or merchant cannot confirm booking', async () => { vnpayEnv(); const f = fixture(); assert.equal((await f.service.ipn({ ...ipn(), vnp_Amount: '1' })).RspCode, '97'); assert.equal((await f.service.ipn(ipn({ vnp_Amount: '1' }))).RspCode, '04'); assert.equal((await f.service.ipn(ipn({ vnp_TmnCode: 'WRONG' }))).RspCode, '97'); assert.equal(f.booking.status, 'PENDING'); assert.equal(f.ledger.length, 0); });
test('late successful IPN records receipt but never confirms released reservation', async () => { vnpayEnv(); const f = fixture({ late: true }); f.booking.status = 'EXPIRED'; await f.service.ipn(ipn()); assert.equal(f.booking.status, 'EXPIRED'); assert.equal(f.order.status, 'REVIEW_REQUIRED'); assert.equal(f.ledger.length, 1); });
test('second distinct successful transaction is recorded for review, not silently lost', async () => { vnpayEnv(); const f = fixture(); await f.service.ipn(ipn()); await f.service.ipn(ipn({ vnp_TransactionNo: '1235' })); assert.equal(f.ledger.length, 2); await f.service.ipn(ipn({ vnp_TransactionNo: '1235' })); assert.equal(f.ledger.length, 2); });
test('failed IPN cannot confirm or downgrade success', async () => { vnpayEnv(); const f = fixture(); await f.service.ipn(ipn({ vnp_ResponseCode: '24', vnp_TransactionStatus: '02' })); assert.equal(f.booking.status, 'PENDING'); await f.service.ipn(ipn()); await f.service.ipn(ipn({ vnp_ResponseCode: '24', vnp_TransactionStatus: '02' })); assert.equal(f.booking.status, 'CONFIRMED'); assert.equal(f.ledger.length, 1); });
test('mock payment requires ownership and enabled local mock', async () => { Object.assign(process.env, { PAYMENT_PROVIDER: 'MOCK', PAYMENT_ENABLE_MOCK: 'true', NODE_ENV: 'development' }); const f = fixture({ provider: 'MOCK' }); await assert.rejects(f.service.simulate('DGH-TEST', undefined, 'wrong', 'SUCCESS')); assert.equal((await f.service.simulate('DGH-TEST', undefined, 'u1', 'FAILURE')).status, 'FAILED'); assert.equal(f.ledger.length, 0); await f.service.simulate('DGH-TEST', undefined, 'u1', 'SUCCESS'); assert.equal(f.booking.status, 'CONFIRMED'); assert.equal(f.ledger.length, 1); process.env.NODE_ENV = 'production'; await assert.rejects(f.service.simulate('DGH-TEST', undefined, 'u1', 'SUCCESS')); });

test('payment status requires booking access and uses verified database state', async () => {
  vnpayEnv(); const f = fixture();
  await assert.rejects(f.service.status('DGH-TEST', undefined, 'wrong'));
  const before = await f.service.status('DGH-TEST', undefined, 'u1');
  assert.equal(before.paymentStatus, 'PENDING');
  assert.equal(before.orderId, 'order1');
  await f.service.ipn(ipn());
  const after = await f.service.status('DGH-TEST', undefined, 'u1');
  assert.equal(after.paymentStatus, 'SUCCEEDED');
  assert.equal(after.bookingStatus, 'CONFIRMED');
});
test('IPN database lookup failure returns retry response', async () => {
  vnpayEnv(); const f = fixture();
  f.tx.paymentOrder.findUnique = async () => { throw new Error('database unavailable'); };
  assert.equal((await f.service.ipn(ipn())).RspCode, '99');
  assert.equal(f.ledger.length, 0);
});
