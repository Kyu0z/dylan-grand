import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentChannel } from './payment-policy';
export type GatewayConfig = { provider: 'MOCK' | 'VNPAY'; environment: 'test' | 'sandbox'; merchant: string; secret: string; returnUrl: string };
export function gatewayConfig(): GatewayConfig | null {
  const provider = process.env.PAYMENT_PROVIDER;
  // Fail closed: this release cannot process real money. Mock only in explicit local development.
  if (provider === 'MOCK' && process.env.NODE_ENV !== 'production' && process.env.PAYMENT_ENABLE_MOCK === 'true') return { provider, environment: 'test', merchant: 'LOCAL_MOCK', secret: '', returnUrl: '' };
  if (provider === 'VNPAY' && process.env.PAYMENT_MODE === 'sandbox' && process.env.VNPAY_TMN_CODE && process.env.VNPAY_HASH_SECRET && process.env.VNPAY_RETURN_URL) {
    let url: URL;
    try { url = new URL(process.env.VNPAY_RETURN_URL); } catch { return null; }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) return null;
    return { provider, environment: 'sandbox', merchant: process.env.VNPAY_TMN_CODE, secret: process.env.VNPAY_HASH_SECRET, returnUrl: url.toString() };
  }
  return null;
}
export type GatewayOrder = { id: string; amountVnd: number; channel: string; createdAt: Date; expiresAt: Date };
export interface PaymentGateway { create(order: GatewayOrder, ip: string, locale: 'en' | 'vi'): string | null; }
export function canonical(params: Record<string, string>) {
  return Object.keys(params).filter(k => k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType').sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(params[k]).replace(/%20/g, '+')}`).join('&');
}
export function signature(params: Record<string, string>, secret: string) { return createHmac('sha512', secret).update(canonical(params)).digest('hex'); }
export function verifySignature(params: Record<string, string>, secret: string) {
  const hash = params.vnp_SecureHash;
  return typeof hash === 'string' && /^[a-f0-9]{128}$/i.test(hash) && timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(signature(params, secret), 'hex'));
}
export function vnpDate(date: Date) { return new Date(date.valueOf() + 7 * 3600_000).toISOString().replace(/[-:T]/g, '').slice(0, 14); }
export class MockGateway implements PaymentGateway { create(_order: GatewayOrder, _ip: string, _locale: 'en' | 'vi') { return null; } }
export class VnpayGateway implements PaymentGateway {
  constructor(private readonly config: GatewayConfig) { }
  create(order: GatewayOrder, ip: string, locale: 'en' | 'vi') {
    const params = { vnp_Version: '2.1.0', vnp_Command: 'pay', vnp_TmnCode: this.config.merchant, vnp_Amount: String(order.amountVnd * 100), vnp_CurrCode: 'VND', vnp_TxnRef: order.id, vnp_OrderInfo: `Dylan Grand Hotel ${order.id}`, vnp_OrderType: 'other', vnp_Locale: locale === 'vi' ? 'vn' : 'en', vnp_ReturnUrl: this.config.returnUrl, vnp_IpAddr: ip, vnp_CreateDate: vnpDate(order.createdAt), vnp_ExpireDate: vnpDate(order.expiresAt), vnp_BankCode: order.channel as PaymentChannel };
    return `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?${canonical(params)}&vnp_SecureHash=${signature(params, this.config.secret)}`;
  }
}

const queryRequestFields = ['vnp_RequestId', 'vnp_Version', 'vnp_Command', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_TransactionDate', 'vnp_CreateDate', 'vnp_IpAddr', 'vnp_OrderInfo'];
const refundRequestFields = ['vnp_RequestId', 'vnp_Version', 'vnp_Command', 'vnp_TmnCode', 'vnp_TransactionType', 'vnp_TxnRef', 'vnp_Amount', 'vnp_TransactionNo', 'vnp_TransactionDate', 'vnp_CreateBy', 'vnp_CreateDate', 'vnp_IpAddr', 'vnp_OrderInfo'];
const responseFields = ['vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo', 'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo'];
export function pipeSignature(params: Record<string, unknown>, fields: string[], secret: string) {
  return createHmac('sha512', secret).update(fields.map(key => String(params[key] ?? '')).join('|')).digest('hex');
}
export async function vnpayTransaction(config: GatewayConfig, order: GatewayOrder & { transactionRef?: string | null }, requestId: string, refund?: { amountVnd: number; actorId: string; full: boolean }) {
  const params: Record<string, string> = {
    vnp_RequestId: requestId, vnp_Version: '2.1.0', vnp_Command: refund ? 'refund' : 'querydr', vnp_TmnCode: config.merchant, vnp_TxnRef: order.id,
    vnp_TransactionDate: vnpDate(order.createdAt), vnp_CreateDate: vnpDate(new Date()), vnp_IpAddr: process.env.VNPAY_SERVER_IP || '127.0.0.1', vnp_OrderInfo: `${refund ? 'Refund' : 'Query'} ${order.id}`,
    ...(refund ? { vnp_TransactionType: refund.full ? '02' : '03', vnp_Amount: String(refund.amountVnd * 100), vnp_TransactionNo: order.transactionRef ?? '', vnp_CreateBy: refund.actorId } : {})
  };
  params.vnp_SecureHash = pipeSignature(params, refund ? refundRequestFields : queryRequestFields, config.secret);
  const response = await fetch('https://sandbox.vnpayment.vn/merchant_webapi/api/transaction', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error('VNPAY transaction request failed');
  const result = await response.json() as Record<string, unknown>;
  const hash = result.vnp_SecureHash;
  const fields = refund ? responseFields : [...responseFields, 'vnp_PromotionCode', 'vnp_PromotionAmount'];
  if (typeof hash !== 'string' || !/^[a-f0-9]{128}$/i.test(hash) || !timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(pipeSignature(result, fields, config.secret), 'hex')) || String(result.vnp_TmnCode) !== config.merchant || String(result.vnp_TxnRef) !== order.id || result.vnp_Command !== params.vnp_Command) throw new Error('Unverified VNPAY transaction response');
  return result;
}
