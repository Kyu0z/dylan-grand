import { paginate, type PageRequest } from './pagination';
import { transactionEmailsEnabled } from './email-delivery';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import { gatewayConfig, MockGateway, VnpayGateway, verifySignature, vnpayTransaction } from './payment-gateway';
import { BOOKABLE_PAYMENT_CHANNELS, snapshot } from './payment-policy';
import { sha } from './util';
import { randomBytes } from 'node:crypto';

@Injectable()
export class OnlinePaymentService {
  constructor(private readonly db: PrismaService) { }
  methods() {
    const config = gatewayConfig();
    return { methods: config ? [...BOOKABLE_PAYMENT_CHANNELS] : [], provider: config?.provider ?? null, environment: config?.environment ?? null, onlineGatewayEnabled: !!config, cardPaymentsEnabled: !!config };
  }
  private async authorized(code: string, lookupToken?: string, customerId?: string) {
    const b = await this.db.booking.findUnique({ where: { code }, include: { paymentOrder: true } });
    if (!b || !(customerId && b.customerId === customerId) && (!lookupToken || sha(lookupToken) !== b.lookupTokenHash)) throw new NotFoundException('Booking not found.');
    if (!b.paymentOrder) throw new NotFoundException('Payment order not found.');
    return b;
  }
  async status(code: string, lookupToken?: string, customerId?: string) {
    const b = await this.authorized(code, lookupToken, customerId);
    const order = b.paymentOrder!;
    return { code: b.code, bookingStatus: b.status, orderId: order.id, paymentStatus: order.status, amountVnd: order.amountVnd, expiresAt: order.expiresAt };
  }
  async start(code: string, lookupToken: string | undefined, customerId: string | undefined, ip: string) {
    const b = await this.authorized(code, lookupToken, customerId);
    const order = b.paymentOrder!;
    const config = gatewayConfig();
    if (!config || config.provider !== order.provider || config.environment !== order.environment || config.merchant !== order.merchant) throw new ServiceUnavailableException('Payment provider is unavailable.');
    if (b.status !== 'PENDING' || order.status !== 'PENDING' || order.expiresAt <= new Date()) throw new ConflictException('Payment hold is no longer active.');
    const provider = config.provider === 'MOCK' ? new MockGateway() : new VnpayGateway(config);
    const paymentUrl = provider.create(order, ip.replace(/^::ffff:/, ''), snapshot(b.paymentPolicySnapshot)?.locale ?? 'en');
    // No mutable amount from the client; reusing the same provider order is intentional.
    return { provider: order.provider, environment: order.environment, paymentUrl, expiresAt: order.expiresAt, amountVnd: order.amountVnd };
  }
  async simulate(code: string, lookupToken: string | undefined, customerId: string | undefined, outcome: 'SUCCESS' | 'FAILURE') {
    const config = gatewayConfig();
    if (config?.provider !== 'MOCK') throw new NotFoundException();
    const b = await this.authorized(code, lookupToken, customerId);
    const order = b.paymentOrder!;
    if (order.provider !== 'MOCK' || order.environment !== 'test') throw new NotFoundException();
    if (b.status !== 'PENDING' || order.status !== 'PENDING' || order.expiresAt <= new Date()) throw new ConflictException('Payment hold is no longer active.');
    if (outcome === 'FAILURE') return { status: 'FAILED', retryable: true }; // same hold, no ledger entry
    await this.settle(order.id, 'MOCK', config.merchant, order.amountVnd, `mock-${order.id}`);
    return { status: 'SUCCEEDED' };
  }
  async ipn(query: Record<string, unknown>) {
    const config = gatewayConfig();
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(query)) {
      if (!/^vnp_[A-Za-z]+$/.test(k) || typeof v !== 'string') return { RspCode: '97', Message: 'Invalid signature' };
      params[k] = v;
    }
    if (config?.provider !== 'VNPAY' || !verifySignature(params, config.secret) || params.vnp_TmnCode !== config.merchant) return { RspCode: '97', Message: 'Invalid signature' };
    try {
      const order = await this.db.paymentOrder.findUnique({ where: { id: params.vnp_TxnRef ?? '' } });
      if (!order || order.provider !== 'VNPAY' || order.environment !== config.environment || order.merchant !== config.merchant) return { RspCode: '01', Message: 'Order not found' };
      if (!/^\d+$/.test(params.vnp_Amount ?? '') || Number(params.vnp_Amount) !== order.amountVnd * 100) return { RspCode: '04', Message: 'Invalid amount' };
      if (params.vnp_ResponseCode !== '00' || params.vnp_TransactionStatus !== '00') {
        // Preserve hold for a retry; never downgrade a verified successful payment.
        await this.db.auditLog.create({ data: { operation: 'ONLINE_PAYMENT_UNSUCCESSFUL', entity: 'Booking', entityId: order.bookingId, detail: { responseCode: params.vnp_ResponseCode ?? '', transactionStatus: params.vnp_TransactionStatus ?? '' } } });
        return { RspCode: '00', Message: 'Confirm Success' };
      }
      if (!/^\d{1,15}$/.test(params.vnp_TransactionNo ?? '')) return { RspCode: '99', Message: 'Invalid transaction' };
      const duplicate = await this.settle(order.id, 'VNPAY', config.merchant, order.amountVnd, params.vnp_TransactionNo);
      return { RspCode: duplicate ? '02' : '00', Message: duplicate ? 'Order already confirmed' : 'Confirm Success' };
    } catch { return { RspCode: '99', Message: 'Retry processing' }; }
  }
  private async settle(id: string, provider: 'VNPAY' | 'MOCK', merchant: string, amountVnd: number, transactionRef: string) {
    return this.db.$transaction(async tx => {
      const order = await tx.paymentOrder.findUniqueOrThrow({ where: { id } });
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${order.bookingId}`}))`;
      const current = await tx.paymentOrder.findUniqueOrThrow({ where: { id }, include: { booking: true } });
      if (current.provider !== provider || current.merchant !== merchant || current.amountVnd !== amountVnd) throw new BadRequestException('Payment identity mismatch.');
      if (current.transactionRef) {
        if (current.transactionRef !== transactionRef) {
          // A second successful provider transaction must not silently disappear.
          const key = `${provider}-${merchant}-${transactionRef}`;
          const existing = await tx.paymentTransaction.findUnique({ where: { idempotencyKey: key } });
          if (!existing) {
            await tx.paymentTransaction.create({ data: { bookingId: current.bookingId, kind: 'PAYMENT', method: provider, amountVnd, idempotencyKey: key, reference: transactionRef, note: 'Duplicate charge; reconciliation required' } });
            await tx.auditLog.create({ data: { operation: 'ONLINE_DUPLICATE_CHARGE', entity: 'Booking', entityId: current.bookingId, detail: { orderId: id, transactionRef, amountVnd } } });
          } else if (existing.bookingId !== current.bookingId) throw new ConflictException('Transaction reference already belongs to another booking.');
        }
        return true;
      }
      const key = `${provider}-${merchant}-${transactionRef}`;
      const b = current.booking;
      const timely = b.status === 'PENDING' && !!b.holdExpiresAt && b.holdExpiresAt > new Date() && current.expiresAt > new Date();
      await tx.paymentTransaction.create({ data: { bookingId: b.id, kind: 'PAYMENT', method: provider, amountVnd, idempotencyKey: key, reference: transactionRef, note: timely ? 'Verified online payment' : 'Late payment; reconciliation required' } });
      await tx.paymentOrder.update({ where: { id }, data: { transactionRef, status: timely ? 'SUCCEEDED' : 'REVIEW_REQUIRED' } });
      if (timely) await tx.booking.update({ where: { id: b.id }, data: { status: 'CONFIRMED', holdExpiresAt: null, confirmationEmailState: transactionEmailsEnabled() ? 'PENDING' : null } });
      await tx.auditLog.create({ data: { operation: timely ? 'ONLINE_PAYMENT_CONFIRMED' : 'ONLINE_PAYMENT_LATE', entity: 'Booking', entityId: b.id, detail: { orderId: id, provider, transactionRef, amountVnd } } });
      return false;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  orders(page?: PageRequest, filters: { search?: string; status?: string } = {}) {
    const search = filters.search?.trim() ?? '';
    if (search.length > 120 || filters.status && !['PENDING', 'SUCCEEDED', 'EXPIRED', 'CANCELLED', 'REVIEW_REQUIRED', 'FAILED'].includes(filters.status)) throw new BadRequestException('Invalid payment filter.');
    const contains = { contains: search, mode: 'insensitive' as const };
    const where: Prisma.PaymentOrderWhereInput = { ...(filters.status ? { status: filters.status } : {}), ...(search ? { OR: [{ booking: { code: contains } }, { transactionRef: contains }, { id: contains }] } : {}) };
    const query = { where, select: { id: true, booking: { select: { code: true } }, provider: true, channel: true, environment: true, amountVnd: true, status: true, transactionRef: true, expiresAt: true, createdAt: true }, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }] };
    if (!page) return this.db.paymentOrder.findMany({ ...query, take: 200 });
    return paginate(page, () => this.db.paymentOrder.count({ where }), (skip, take) => this.db.paymentOrder.findMany({ ...query, skip, take }));
  }
  async reconcile(id: string, actorId: string) {
    const order = await this.db.paymentOrder.findUnique({ where: { id } });
    const config = gatewayConfig();
    if (!order || config?.provider !== 'VNPAY' || order.provider !== 'VNPAY' || order.merchant !== config.merchant || order.environment !== config.environment) throw new NotFoundException('VNPAY order is not available.');
    let response: Record<string, unknown>;
    try { response = await vnpayTransaction(config, order, randomBytes(16).toString('hex')); }
    catch { throw new ServiceUnavailableException('Unable to verify VNPAY payment. No payment status was changed.'); }
    if (String(response.vnp_ResponseCode) === '00' && String(response.vnp_TransactionStatus) === '00' && String(response.vnp_TransactionType) === '01') {
      if (Number(response.vnp_Amount) !== order.amountVnd * 100 || !/^\d{1,15}$/.test(String(response.vnp_TransactionNo))) throw new ConflictException('VNPAY query payment identity mismatch.');
      await this.settle(id, 'VNPAY', config.merchant, order.amountVnd, String(response.vnp_TransactionNo));
    }
    await this.db.auditLog.create({ data: { actorId, operation: 'VNPAY_RECONCILIATION', entity: 'Booking', entityId: order.bookingId, detail: { orderId: id, responseCode: String(response.vnp_ResponseCode), transactionStatus: String(response.vnp_TransactionStatus) } } });
    return { responseCode: String(response.vnp_ResponseCode), transactionStatus: String(response.vnp_TransactionStatus), order: await this.db.paymentOrder.findUnique({ where: { id }, select: { status: true, transactionRef: true } }) };
  }
  async vnpayRefund(code: string, amountVnd: number, key: string, actorId: string) {
    const config = gatewayConfig();
    if (config?.provider !== 'VNPAY') throw new NotFoundException('VNPAY sandbox is unavailable.');
    // Reserve the refundable amount before an external call. Unknown outcomes require reconciliation, never a blind retry.
    const reserved = await this.db.$transaction(async tx => {
      const booking = await tx.booking.findUniqueOrThrow({ where: { code } });
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${booking.id}`}))`;
      const b = await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { payments: true, paymentOrder: true } });
      const order = b.paymentOrder;
      if (!order || order.provider !== 'VNPAY' || order.merchant !== config.merchant || order.environment !== config.environment || !order.transactionRef) throw new ConflictException('Verified VNPAY payment is required.');
      const existing = await tx.onlineRefundRequest.findUnique({ where: { idempotencyKey: key } });
      if (existing) {
        if (existing.paymentOrderId !== order.id || existing.amountVnd !== amountVnd) throw new ConflictException('Idempotency key conflict.');
        return { request: existing, order, replay: true, full: false };
      }
      if (await tx.onlineRefundRequest.count({ where: { paymentOrderId: order.id, status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } })) throw new ConflictException('Existing refund requires reconciliation.');
      const net = b.payments.reduce((n, p) => n + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
      const refunded = b.payments.filter(p => p.kind === 'REFUND' && p.method === 'VNPAY').reduce((n, p) => n + p.amountVnd, 0);
      const due = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(b.status) ? b.cancelFeeVnd : b.totalVnd;
      if (amountVnd <= 0 || amountVnd > Math.min(net - due, order.amountVnd - refunded)) throw new ConflictException('Refund exceeds refundable balance.');
      const request = await tx.onlineRefundRequest.create({ data: { paymentOrderId: order.id, amountVnd, idempotencyKey: key, status: 'PROCESSING', actorId } });
      await tx.auditLog.create({ data: { actorId, operation: 'APPROVE_VNPAY_REFUND', entity: 'Booking', entityId: b.id, detail: { requestId: request.id, amountVnd } } });
      return { request, order, replay: false, full: refunded === 0 && amountVnd === order.amountVnd };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (reserved.replay) return { status: reserved.request.status, id: reserved.request.id };
    let response: Record<string, unknown>;
    try { response = await vnpayTransaction(config, reserved.order, reserved.request.id, { amountVnd, actorId, full: reserved.full }); }
    catch {
      await this.db.onlineRefundRequest.update({ where: { id: reserved.request.id }, data: { status: 'REVIEW_REQUIRED' } });
      return { status: 'REVIEW_REQUIRED', id: reserved.request.id };
    }
    const success = String(response.vnp_ResponseCode) === '00' && String(response.vnp_TransactionStatus) === '00' && String(response.vnp_TransactionType) === (reserved.full ? '02' : '03') && Number(response.vnp_Amount) === amountVnd * 100 && /^\d{1,15}$/.test(String(response.vnp_TransactionNo));
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${reserved.order.bookingId}`}))`;
      const status = success ? 'SUCCEEDED' : 'REVIEW_REQUIRED';
      const changed = await tx.onlineRefundRequest.updateMany({ where: { id: reserved.request.id, status: 'PROCESSING' }, data: { status, providerRef: typeof response.vnp_TransactionNo === 'string' ? response.vnp_TransactionNo.slice(0, 100) : undefined } });
      if (changed.count && success) await tx.paymentTransaction.create({ data: { bookingId: reserved.order.bookingId, kind: 'REFUND', refundEmailState: transactionEmailsEnabled() ? 'PENDING' : null, method: 'VNPAY', amountVnd, idempotencyKey: `refund-${reserved.request.id}`, reference: String(response.vnp_TransactionNo), actorId, note: 'Verified VNPAY sandbox refund' } });
      await tx.auditLog.create({ data: { actorId, operation: `VNPAY_REFUND_${status}`, entity: 'Booking', entityId: reserved.order.bookingId, detail: { requestId: reserved.request.id, amountVnd } } });
      return { status, id: reserved.request.id };
    });
  }
  refunds(page?: PageRequest, review = false, status?: string) {
    if (status && !['PROCESSING', 'REVIEW_REQUIRED', 'SUCCEEDED', 'FAILED'].includes(status)) throw new BadRequestException('Invalid refund filter.');
    const where: Prisma.OnlineRefundRequestWhereInput = status ? { status } : review ? { status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } : {};
    const query = { where, select: { id: true, amountVnd: true, status: true, providerRef: true, actorId: true, createdAt: true, updatedAt: true, paymentOrder: { select: { id: true, booking: { select: { code: true } }, provider: true, environment: true, transactionRef: true } } }, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }] };
    if (!page) return this.db.onlineRefundRequest.findMany({ ...query, take: 200 });
    return paginate(page, () => this.db.onlineRefundRequest.count({ where }), (skip, take) => this.db.onlineRefundRequest.findMany({ ...query, skip, take }));
  }
  async refundDetails(id: string) {
    const request = await this.db.onlineRefundRequest.findUnique({ where: { id }, select: { id: true, amountVnd: true, status: true, providerRef: true, actorId: true, createdAt: true, updatedAt: true, paymentOrder: { select: { id: true, booking: { select: { code: true } }, transactionRef: true, provider: true, environment: true } } } });
    if (!request) throw new NotFoundException('Refund request not found.');
    return request;
  }
  async mockRefund(code: string, amountVnd: number, key: string, actorId: string) {
    if (gatewayConfig()?.provider !== 'MOCK') throw new NotFoundException();
    return this.db.$transaction(async tx => {
      const booking = await tx.booking.findUniqueOrThrow({ where: { code } });
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${booking.id}`}))`;
      const b = await tx.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { payments: true, paymentOrder: true } });
      if (b.paymentOrder?.provider !== 'MOCK' || b.paymentOrder.environment !== 'test') throw new ConflictException('Only mock transactions can be simulated.');
      const existing = await tx.paymentTransaction.findUnique({ where: { idempotencyKey: key } });
      if (existing) {
        if (existing.bookingId !== b.id || existing.kind !== 'REFUND' || existing.amountVnd !== amountVnd || existing.method !== 'MOCK') throw new ConflictException('Idempotency key conflict.');
        return { status: 'REFUNDED' };
      }
      const net = b.payments.reduce((n, p) => n + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
      const mockNet = b.payments.filter(p => p.method === 'MOCK').reduce((n, p) => n + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
      const due = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(b.status) ? b.cancelFeeVnd : b.totalVnd;
      if (amountVnd <= 0 || amountVnd > Math.min(mockNet, net - due)) throw new ConflictException('Refund exceeds refundable balance.');
      await tx.paymentTransaction.create({ data: { bookingId: b.id, kind: 'REFUND', refundEmailState: transactionEmailsEnabled() ? 'PENDING' : null, method: 'MOCK', amountVnd, idempotencyKey: key, actorId, note: 'Approved development refund' } });
      await tx.auditLog.create({ data: { actorId, operation: 'MOCK_REFUND', entity: 'Booking', entityId: b.id, detail: { amountVnd } } });
      return { status: 'REFUNDED' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
