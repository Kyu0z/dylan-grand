import { paginate, type PageRequest } from './pagination';
import { transactionEmailsEnabled } from './email-delivery';
import { assertPromotionUnused, assertServiceUnused, promotionValues, serviceValues } from './catalog-management';
import { createWithCode, normalizeCatalogCode, promotionCode } from './catalog-code';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ExtraServiceDto, FolioAdjustmentDto, ManualPaymentDto, ManualRefundDto, PromotionDto, ReviewDto, ReviewResponseDto, ServiceOrderDto, UpdateExtraServiceDto, UpdatePromotionDto } from './contracts';
import { assertVnd, day } from './util';
import { arrivalState, hotelInstant, isHoldPolicy, snapshot } from './payment-policy';
@Injectable()
export class FinanceService {
  constructor(private readonly db: PrismaService) { }
  private async getBooking(code: string) {
    const b = await this.db.booking.findUnique({ where: { code } });
    if (!b)
      throw new NotFoundException('Booking not found.');
    return b;
  }
  private sums(txs: {
    kind: string;
    amountVnd: number;
  }[]) {
    const received = txs.filter((t) => t.kind === 'PAYMENT').reduce((a, b) => a + b.amountVnd, 0);
    const refunded = txs.filter((t) => t.kind === 'REFUND').reduce((a, b) => a + b.amountVnd, 0);
    return { received, refunded, netReceived: received - refunded };
  }
  async folio(code: string) {
    const b = await this.db.booking.findUnique({ where: { code }, include: { guest: { select: { name: true, email: true, phone: true } }, room: { select: { number: true } }, payments: { orderBy: { createdAt: 'asc' } }, adjustments: true, services: { include: { service: true } } } });
    if (!b)
      throw new NotFoundException('Booking not found.');
    const dueVnd = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(b.status) ? b.cancelFeeVnd : b.totalVnd;
    const totals = this.sums(b.payments);
    const balanceVnd = dueVnd - totals.netReceived;
    const paymentStatus = balanceVnd < 0 ? 'REFUND_PENDING' : totals.refunded > 0 ? (totals.netReceived <= 0 ? 'REFUNDED' : 'PARTIALLY_REFUNDED') :
      totals.netReceived <= 0 ? 'UNPAID' : balanceVnd <= 0 ? 'PAID' : 'PARTIALLY_PAID';
    const arrival = arrivalState({ ...b, paidVnd: totals.netReceived });
    const order = await this.db.paymentOrder.findUnique({ where: { bookingId: b.id }, select: { id: true, provider: true, status: true, amountVnd: true, transactionRef: true } });
    const refundInProgress = Boolean(order && await this.db.onlineRefundRequest.count({ where: { paymentOrderId: order.id, status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } }));
    const refundableBySource = !order ? Math.max(0, -balanceVnd) : order.provider === 'VNPAY' && order.transactionRef ? Math.max(0, order.amountVnd - b.payments.filter(p => p.method === 'VNPAY' && p.kind === 'REFUND').reduce((sum, p) => sum + p.amountVnd, 0)) : order.provider === 'MOCK' ? Math.max(0, b.payments.filter(p => p.method === 'MOCK').reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0)) : 0;
    const refundLimitVnd = refundInProgress ? 0 : Math.min(Math.max(0, -balanceVnd), refundableBySource);
    const restrictArrival = b.status === 'CONFIRMED' && arrival.modern;
    return {
      arrivalPaymentLocked: restrictArrival && (arrival.expired || !arrival.paymentReviewRequired),
      manualHoldInitialPaymentValid: b.status !== 'PENDING' || (Number.isSafeInteger(snapshot(b.paymentPolicySnapshot)?.payNowVnd) && (snapshot(b.paymentPolicySnapshot)?.payNowVnd ?? 0) > 0),
      initialPaymentShortfallVnd: b.status === 'PENDING' ? Math.max(0, (snapshot(b.paymentPolicySnapshot)?.payNowVnd ?? 0) - totals.netReceived) : restrictArrival && !arrival.expired ? Math.max(0, arrival.requiredVnd - totals.netReceived) : 0,
      arrivalMutationLocked: restrictArrival && arrival.expired,
      code, guest: b.guest, room: b.room, bookingStatus: b.status, dueVnd, roomTotalVnd: b.roomTotalVnd, discountVnd: b.discountVnd,
      extraTotalVnd: b.extraTotalVnd, cancellationFeeVnd: b.cancelFeeVnd, ...totals, balanceVnd, paymentStatus,
      refundInProgress, refundLimitVnd, paymentOrder: order ? { provider: order.provider, status: order.status, amountVnd: order.amountVnd } : null, services: b.services, adjustments: b.adjustments, transactions: b.payments
    };
  }
  async adjustFolio(code: string, dto: FolioAdjustmentDto, actorId: string) {
    if (dto.amountVnd === 0)
      throw new BadRequestException('Adjustment cannot be zero.');
    const booking = await this.getBooking(code);
    if (['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(booking.status))
      throw new ConflictException('Cannot adjust cancelled, expired, or no-show booking.');
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${booking.id}`}))`;
      if (dto.idempotencyKey) {
        const previous = await tx.folioAdjustment.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
        if (previous) {
          if (previous.bookingId === booking.id && previous.amountVnd === dto.amountVnd && previous.reason === dto.reason)
            return;
          throw new ConflictException('Idempotency key already used for a different operation.');
        }
      }
      const current = await tx.booking.findUnique({ where: { id: booking.id } });
      if (await tx.onlineRefundRequest.count({ where: { paymentOrder: { bookingId: booking.id }, status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } })) throw new ConflictException('Existing refund requires reconciliation.');
      if (!current || !['CONFIRMED', 'CHECKED_IN'].includes(current.status) || current.totalVnd + dto.amountVnd < 0)
        throw new ConflictException('Adjustment would make folio negative.');
      if (current.status === 'CONFIRMED' && isHoldPolicy(snapshot(current.paymentPolicySnapshot))) {
        const payments = await tx.paymentTransaction.findMany({ where: { bookingId: current.id } });
        if (arrivalState({ ...current, paidVnd: this.sums(payments).netReceived }).expired) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
      }
      if (dto.expectedDueVnd !== undefined && current.totalVnd !== dto.expectedDueVnd) throw new ConflictException('Folio changed. Review the latest balance.');
      if (dto.expectedNetReceivedVnd !== undefined && this.sums(await tx.paymentTransaction.findMany({ where: { bookingId: current.id } })).netReceived !== dto.expectedNetReceivedVnd) throw new ConflictException('Folio changed. Review the latest balance.');
      assertVnd(current.totalVnd + dto.amountVnd);
      await tx.folioAdjustment.create({ data: { bookingId: booking.id, amountVnd: dto.amountVnd, reason: dto.reason, actorId, idempotencyKey: dto.idempotencyKey } });
      await tx.booking.update({ where: { id: booking.id }, data: { totalVnd: { increment: dto.amountVnd } } });
      await tx.auditLog.create({ data: { actorId, operation: 'FOLIO_ADJUSTMENT', entity: 'Booking', entityId: booking.id, detail: { amountVnd: dto.amountVnd, reason: dto.reason } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.folio(code);
  }
  payments(page?: PageRequest, filters: { kind?: string; method?: string; from?: string; to?: string; search?: string } = {}) {
    const { kind, method, from, to } = filters;
    const search = filters.search?.trim() ?? '';
    if (search.length > 120) throw new BadRequestException('Invalid search.');
    const contains = { contains: search, mode: 'insensitive' as const };
    if (kind && !['PAYMENT', 'REFUND'].includes(kind) || method && !['CASH', 'BANK_TRANSFER', 'VNPAY', 'MOCK'].includes(method)) throw new BadRequestException('Invalid transaction filter.');
    const start = from ? hotelInstant(day(from), '00:00') : undefined;
    const end = to ? hotelInstant(day(to), '00:00') : undefined;
    if (start && end && start >= end) throw new BadRequestException('Invalid transaction date range.');
    const where: Prisma.PaymentTransactionWhereInput = { ...(search ? { OR: [{ booking: { code: contains } }, { reference: contains }] } : {}), ...(kind ? { kind: kind as 'PAYMENT' | 'REFUND' } : {}), ...(method ? { method: method as 'CASH' | 'BANK_TRANSFER' | 'VNPAY' | 'MOCK' } : {}), ...(start || end ? { createdAt: { gte: start, lt: end } } : {}) };
    const query = { where, include: { booking: { select: { code: true } } }, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }] };
    if (!page) return this.db.paymentTransaction.findMany(query);
    return paginate(page, () => this.db.paymentTransaction.count({ where }), (skip, take) => this.db.paymentTransaction.findMany({ ...query, skip, take }));
  }
  async refundCandidates(page: PageRequest) {
    // Credit balances are obligations to review, not authorization to send money.
    // Exclude unresolved online requests so the same amount is not offered twice.
    const eligible = Prisma.sql`FROM "Booking" b
      JOIN (SELECT "bookingId", SUM(CASE WHEN kind = 'PAYMENT' THEN "amountVnd" ELSE -"amountVnd" END) AS net
        FROM "PaymentTransaction" GROUP BY "bookingId") p ON p."bookingId" = b.id
      LEFT JOIN "PaymentOrder" o ON o."bookingId" = b.id
      WHERE p.net > CASE WHEN b.status IN ('CANCELLED','NO_SHOW','EXPIRED') THEN b."cancelFeeVnd" ELSE b."totalVnd" END
      AND NOT EXISTS (SELECT 1 FROM "OnlineRefundRequest" r WHERE r."paymentOrderId" = o.id AND r.status IN ('PROCESSING','REVIEW_REQUIRED'))`;
    return paginate(page, async () => {
      const result = await this.db.$queryRaw<{ count: bigint }[]>(Prisma.sql`SELECT COUNT(*) AS count ${eligible}`);
      return Number(result[0]?.count ?? 0);
    }, async (skip, take) => {
      const records = await this.db.$queryRaw<{ code: string; bookingStatus: string; provider: string | null; amount: bigint }[]>(Prisma.sql`SELECT b.code, b.status::text AS "bookingStatus", o.provider,
        p.net - CASE WHEN b.status IN ('CANCELLED','NO_SHOW','EXPIRED') THEN b."cancelFeeVnd" ELSE b."totalVnd" END AS amount
        ${eligible} ORDER BY b."createdAt" DESC, b.id DESC OFFSET ${skip} LIMIT ${take}`);
      return records.map(({ amount, ...record }) => ({ ...record, amountVnd: Number(amount) }));
    });
  }
  async servicePrice(code: string) {
    const service = await this.db.extraService.findFirst({ where: { code, isActive: true }, select: { code: true, name: true, nameVi: true, priceVnd: true, unit: true } });
    if (!service) throw new NotFoundException('Service unavailable.');
    return service;
  }
  async recordPayment(code: string, dto: ManualPaymentDto, actorId: string) {
    const b = await this.getBooking(code);
    if (['EXPIRED'].includes(b.status))
      throw new ConflictException('Cannot receive payment for expired hold.');
    if (dto.method === 'BANK_TRANSFER' && !dto.reference?.trim())
      throw new BadRequestException('Bank reference is required for bank transfers.');
    const existed = await this.db.paymentTransaction.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
    if (existed) {
      if (existed.bookingId === b.id && existed.kind === 'PAYMENT' && existed.amountVnd === dto.amountVnd && existed.method === dto.method && (existed.reference ?? '') === (dto.reference ?? '') && (existed.note ?? '') === (dto.note ?? ''))
        return this.folio(code);
      throw new ConflictException('Idempotency key already used for a different operation.');
    }
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id } });
      if (current.status === 'PENDING' && await tx.paymentOrder.findUnique({ where: { bookingId: b.id } })) throw new ConflictException('Online holds require verified online payment.');
      const transactions = await tx.paymentTransaction.findMany({ where: { bookingId: b.id } });
      const totals = this.sums(transactions);
      if (current.status === 'CONFIRMED' && isHoldPolicy(snapshot(current.paymentPolicySnapshot))) {
        const state = arrivalState({ ...current, paidVnd: totals.netReceived });
        if (state.expired) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
        if (!state.paymentReviewRequired) throw new ConflictException('Remaining balance is due at check-out. Additional pre-arrival payments are not accepted.');
        if (dto.amountVnd !== state.requiredVnd - totals.netReceived) throw new ConflictException('Resolve the exact outstanding initial payment before arrival.');
      }
      if (current.status === 'EXPIRED' || (current.status === 'PENDING' && current.holdExpiresAt && current.holdExpiresAt <= new Date()))
        throw new ConflictException('Cannot receive payment for expired hold.');
      const due = ['CANCELLED', 'NO_SHOW'].includes(current.status) ? current.cancelFeeVnd : current.totalVnd;
      const pending = current.status === 'PENDING';
      const required = snapshot(current.paymentPolicySnapshot)?.payNowVnd;
      if (pending && (!current.holdExpiresAt || current.holdExpiresAt <= new Date())) throw new ConflictException('Cannot receive payment for expired hold.');
      if (pending && (!required || !Number.isSafeInteger(required) || required <= 0)) throw new ConflictException('Initial payment terms require review.');
      if (pending && dto.amountVnd > required! - totals.netReceived) throw new ConflictException('Payment exceeds the required initial payment.');
      if (dto.amountVnd > due - totals.netReceived)
        throw new ConflictException('Payment exceeds outstanding folio balance.');
      await tx.paymentTransaction.create({
        data: {
          bookingId: b.id, kind: 'PAYMENT', method: dto.method as 'CASH' | 'BANK_TRANSFER',
          amountVnd: dto.amountVnd, idempotencyKey: dto.idempotencyKey, reference: dto.reference,
          note: dto.note, actorId,
        }
      });
      await tx.auditLog.create({ data: { actorId, operation: 'RECORD_MANUAL_PAYMENT', entity: 'Booking', entityId: b.id, detail: { amountVnd: dto.amountVnd, method: dto.method } } });
      if (pending && totals.netReceived + dto.amountVnd >= required!) {
        const confirmed = await tx.booking.updateMany({ where: { id: b.id, status: 'PENDING', holdExpiresAt: { gt: new Date() } }, data: { status: 'CONFIRMED', holdExpiresAt: null, confirmationEmailState: transactionEmailsEnabled() ? 'PENDING' : null } });
        if (!confirmed.count) throw new ConflictException('Cannot receive payment for expired hold.');
        await tx.auditLog.create({ data: { actorId, operation: 'CONFIRM_BOOKING', entity: 'Booking', entityId: b.id, detail: { source: 'MANUAL_PAYMENT' } } });
      }
      return { code, recorded: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).then(() => this.folio(code));
  }
  async recordRefund(code: string, dto: ManualRefundDto, actorId: string) {
    const b = await this.getBooking(code);
    if (!dto.externallyCompleted)
      throw new BadRequestException('The actual refund must be completed and verified before recording it.');
    if (dto.method === 'BANK_TRANSFER' && !dto.reference?.trim())
      throw new BadRequestException('Bank refund reference is required.');
    const existing = await this.db.paymentTransaction.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
    if (existing) {
      if (existing.bookingId === b.id && existing.kind === 'REFUND' && existing.amountVnd === dto.amountVnd && existing.method === dto.method && (existing.reference ?? '') === (dto.reference ?? '') && (existing.note ?? '') === (dto.note ?? ''))
        return this.folio(code);
      throw new ConflictException('Idempotency key conflict.');
    }
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id } });
      if (await tx.paymentOrder.findUnique({ where: { bookingId: b.id } })) throw new ConflictException('Use the online refund workflow for this reservation.');
      const transactions = await tx.paymentTransaction.findMany({ where: { bookingId: b.id } });
      const totals = this.sums(transactions);
      const due = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(current.status) ? current.cancelFeeVnd : current.totalVnd;
      if (dto.amountVnd > Math.max(0, totals.netReceived - due))
        throw new ConflictException('Refund exceeds refundable overpayment. Cancel/adjust the booking first if appropriate.');
      await tx.paymentTransaction.create({ data: { bookingId: b.id, kind: 'REFUND', refundEmailState: transactionEmailsEnabled() ? 'PENDING' : null, method: dto.method as 'CASH' | 'BANK_TRANSFER', amountVnd: dto.amountVnd, idempotencyKey: dto.idempotencyKey, reference: dto.reference, note: dto.note, actorId } });
      await tx.auditLog.create({ data: { actorId, operation: 'RECORD_MANUAL_REFUND', entity: 'Booking', entityId: b.id, detail: { amountVnd: dto.amountVnd, method: dto.method } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.folio(code);
  }
  services() { return this.db.extraService.findMany({ orderBy: { code: 'asc' } }); }
  async createService(dto: ExtraServiceDto) {
    const { code } = dto;
    const data = serviceValues(dto);
    return createWithCode({
      explicit: code, base: normalizeCatalogCode(dto.name, 'service'), separator: '_',
      create: (generatedCode) => this.db.extraService.create({ data: { ...data, code: generatedCode } }),
      conflictMessage: 'Service code already exists.'
    });
  }
  async orderService(code: string, dto: ServiceOrderDto, actorId: string) {
    const b = await this.getBooking(code);
    const existing = await this.db.serviceOrder.findUnique({ where: { clientRequestId: dto.clientRequestId } });
    if (existing) {
      if (existing.bookingId === b.id && existing.quantity === dto.quantity && (await this.db.extraService.findUnique({ where: { code: dto.serviceCode } }))?.id === existing.serviceId)
        return { order: existing, folio: await this.folio(code), idempotentReplay: true };
      throw new ConflictException('Service request ID already used for another operation.');
    }
    if (!['CONFIRMED', 'CHECKED_IN'].includes(b.status))
      throw new ConflictException('Services can only be added to confirmed/in-house stays.');
    const order = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUnique({ where: { id: b.id } });
      if (!current || !['CONFIRMED', 'CHECKED_IN'].includes(current.status))
        throw new ConflictException('Stay is closed; cannot add service.');
      if (current.status === 'CONFIRMED' && isHoldPolicy(snapshot(current.paymentPolicySnapshot))) {
        const payments = await tx.paymentTransaction.findMany({ where: { bookingId: current.id } });
        if (arrivalState({ ...current, paidVnd: this.sums(payments).netReceived }).expired) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
      }
      const service = await tx.extraService.findUnique({ where: { code: dto.serviceCode } });
      if (!service || !service.isActive)
        throw new NotFoundException('Service unavailable.');
      if (dto.expectedUnitPriceVnd !== undefined && dto.expectedUnitPriceVnd !== service.priceVnd) throw new ConflictException('Service price changed. Review the latest price.');
      if (dto.expectedDueVnd !== undefined && current.totalVnd !== dto.expectedDueVnd) throw new ConflictException('Folio changed. Review the latest balance.');
      if (dto.expectedNetReceivedVnd !== undefined && this.sums(await tx.paymentTransaction.findMany({ where: { bookingId: current.id } })).netReceived !== dto.expectedNetReceivedVnd) throw new ConflictException('Folio changed. Review the latest balance.');
      const amount = service.priceVnd * dto.quantity;
      assertVnd(amount);
      assertVnd(current.totalVnd + amount);
      const order = await tx.serviceOrder.create({ data: { clientRequestId: dto.clientRequestId, bookingId: b.id, serviceId: service.id, quantity: dto.quantity, unitPriceVnd: service.priceVnd, totalVnd: amount } });
      await tx.booking.update({ where: { id: b.id }, data: { extraTotalVnd: { increment: amount }, totalVnd: { increment: amount } } });
      await tx.auditLog.create({ data: { actorId, operation: 'ORDER_SERVICE', entity: 'Booking', entityId: b.id, detail: { service: service.code, amount } } });
      return order;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { order, folio: await this.folio(code) };
  }
  async updateServiceOrder(id: string, status: 'FULFILLED' | 'CANCELLED', actorId: string) {
    const order = await this.db.serviceOrder.findUnique({ where: { id }, include: { booking: true } });
    if (!order)
      throw new NotFoundException('Service order not found.');
    if (order.status !== 'REQUESTED')
      throw new ConflictException('Only requested services may be fulfilled or cancelled.');
    if (order.booking.status === 'CHECKED_OUT')
      throw new ConflictException('Stay is closed.');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${order.bookingId}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: order.bookingId } });
      if (!['CONFIRMED', 'CHECKED_IN'].includes(current.status))
        throw new ConflictException('Stay is closed.');
      if (current.status === 'CONFIRMED' && isHoldPolicy(snapshot(current.paymentPolicySnapshot))) {
        const payments = await tx.paymentTransaction.findMany({ where: { bookingId: current.id } });
        if (arrivalState({ ...current, paidVnd: this.sums(payments).netReceived }).expired) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
      }
      const changed = await tx.serviceOrder.updateMany({ where: { id, status: 'REQUESTED' }, data: { status } });
      if (!changed.count)
        throw new ConflictException('Service order was already processed.');
      if (status === 'CANCELLED' && current.totalVnd < order.totalVnd)
        throw new ConflictException('Reverse the folio credit before cancelling this service.');
      if (status === 'CANCELLED')
        await tx.booking.update({ where: { id: order.bookingId }, data: { extraTotalVnd: { decrement: order.totalVnd }, totalVnd: { decrement: order.totalVnd } } });
      await tx.auditLog.create({ data: { actorId, operation: `SERVICE_${status}`, entity: 'ServiceOrder', entityId: id } });
      return tx.serviceOrder.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async setPromotionActive(code: string, isActive: boolean, actorId: string) { return this.db.$transaction(async (tx) => { await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`promo-${code}`}))`; const record = await tx.promotion.update({ where: { code }, data: { isActive } }); await tx.auditLog.create({ data: { actorId, operation: 'PROMOTION_ACTIVE', entity: 'Promotion', entityId: record.id, detail: { isActive } } }); return record; }); }
  async setServiceActive(code: string, isActive: boolean, actorId: string) { return this.db.$transaction(async (tx) => { const record = await tx.extraService.update({ where: { code }, data: { isActive } }); await tx.auditLog.create({ data: { actorId, operation: 'SERVICE_ACTIVE', entity: 'ExtraService', entityId: record.id, detail: { isActive } } }); return record; }); }
  promotions() { return this.db.promotion.findMany({ orderBy: { createdAt: 'desc' } }); }
  async generatePromotionCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      const code = promotionCode();
      if (!(await this.db.promotion.findUnique({ where: { code }, select: { id: true } })))
        return { code };
    }
    throw new ConflictException('Promotion code already exists.');
  }
  async createPromotion(dto: PromotionDto) {
    const data = promotionValues(dto);
    return createWithCode({
      explicit: dto.code,
      create: (generatedCode) => this.db.promotion.create({ data: { ...data, code: generatedCode } }),
      conflictMessage: 'Promotion code already exists.'
    });
  }
  async updatePromotion(code: string, dto: UpdatePromotionDto, actorId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`promo-${code}`}))`;
      const current = await tx.promotion.findUnique({ where: { code } });
      if (!current)
        throw new NotFoundException('Promotion not found.');
      const data = promotionValues(dto, current.usageCount);
      const record = await tx.promotion.update({ where: { id: current.id }, data });
      await tx.auditLog.create({ data: { actorId, operation: 'UPDATE_PROMOTION', entity: 'Promotion', entityId: record.id, detail: { code } } });
      return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async deletePromotion(code: string, actorId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`promo-${code}`}))`;
      const current = await tx.promotion.findUnique({ where: { code } });
      if (!current)
        throw new NotFoundException('Promotion not found.');
      const bookings = await tx.booking.count({ where: { promoCode: code } });
      assertPromotionUnused(current.usageCount, bookings);
      await tx.promotion.delete({ where: { id: current.id } });
      await tx.auditLog.create({ data: { actorId, operation: 'DELETE_PROMOTION', entity: 'Promotion', entityId: current.id, detail: { code } } });
      return { message: 'Promotion deleted successfully.' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async updateService(code: string, dto: UpdateExtraServiceDto, actorId: string) {
    const data = serviceValues(dto);
    return this.db.$transaction(async (tx) => {
      const current = await tx.extraService.findUnique({ where: { code } });
      if (!current)
        throw new NotFoundException('Service not found.');
      const record = await tx.extraService.update({ where: { id: current.id }, data });
      await tx.auditLog.create({ data: { actorId, operation: 'UPDATE_EXTRA_SERVICE', entity: 'ExtraService', entityId: record.id, detail: { code, previousPriceVnd: current.priceVnd, priceVnd: record.priceVnd } } });
      return record;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async deleteService(code: string, actorId: string) {
    return this.db.$transaction(async (tx) => {
      const current = await tx.extraService.findUnique({ where: { code } });
      if (!current)
        throw new NotFoundException('Service not found.');
      assertServiceUnused(await tx.serviceOrder.count({ where: { serviceId: current.id } }));
      await tx.extraService.delete({ where: { id: current.id } });
      await tx.auditLog.create({ data: { actorId, operation: 'DELETE_EXTRA_SERVICE', entity: 'ExtraService', entityId: current.id, detail: { code } } });
      return { message: 'Extra service deleted successfully.' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async guests(page?: PageRequest, search = '') {
    const include = { bookings: { select: { code: true, status: true, totalVnd: true } } } as const;
    const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
    const mapGuest = (g: Prisma.GuestGetPayload<{ include: typeof include; }>) => ({ ...g, stays: g.bookings.filter(b => b.status === 'CHECKED_OUT').length });
    if (!page) return (await this.db.guest.findMany({ include, orderBy })).map(mapGuest);
    if (!search) return paginate(page, () => this.db.guest.count(), async (skip, take) => (await this.db.guest.findMany({ include, orderBy, skip, take })).map(mapGuest));
    const where = Prisma.sql`WHERE strpos(lower(name || ' ' || email), lower(${search})) > 0`;
    return this.db.$transaction(async tx => paginate(page,
      async () => Number((await tx.$queryRaw<{ total: bigint; }[]>(Prisma.sql`SELECT count(*) AS total FROM "Guest" ${where}`))[0]?.total ?? 0),
      async (skip, take) => {
        const ids = await tx.$queryRaw<{ id: string; }[]>(Prisma.sql`SELECT id FROM "Guest" ${where} ORDER BY "createdAt" DESC, id DESC LIMIT ${take} OFFSET ${skip}`);
        const guests = await tx.guest.findMany({ where: { id: { in: ids.map(row => row.id) } }, include });
        const byId = new Map(guests.map(guest => [guest.id, guest]));
        return ids.flatMap(({ id }) => { const guest = byId.get(id); return guest ? [mapGuest(guest)] : []; });
      }
    ), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async publicReviews() {
    const rows = await this.db.review.findMany({ where: { isVisible: true }, select: { id: true, stars: true, comment: true, response: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows;
  }
  async guestDetail(id: string) {
    const guest = await this.db.guest.findUnique({
      where: { id },
      select: {
        id: true, name: true, email: true, phone: true, createdAt: true,
        bookings: {
          orderBy: [{ checkIn: 'desc' }, { id: 'desc' }],
          select: {
            code: true, status: true, totalVnd: true, checkIn: true, checkOut: true,
            createdAt: true, checkedInAt: true, checkedOutAt: true,
            room: { select: { number: true } },
            roomType: { select: { nameEn: true, nameVi: true } },
            review: { select: { id: true, stars: true, createdAt: true } },
          },
        },
      },
    });
    if (!guest) throw new NotFoundException('Guest not found.');
    return guest;
  }
  async reviews(page?: PageRequest, guestId = '', status = '', stars = '') {
    const where: Prisma.ReviewWhereInput = {};
    if (guestId) where.booking = { guestId };
    if (status === 'visible') where.isVisible = true;
    else if (status === 'hidden') where.isVisible = false;
    else if (status === 'awaiting') where.OR = [{ response: null }, { response: '' }];
    else if (status === 'responded') where.AND = [{ response: { not: null } }, { response: { not: '' } }];
    else if (status) throw new BadRequestException('Invalid review status.');
    if (stars) {
      if (!/^[1-5]$/.test(stars)) throw new BadRequestException('Invalid review rating.');
      where.stars = Number(stars);
    }
    const query = {
      where,
      include: { booking: { select: { code: true, guest: { select: { id: true, name: true } }, roomType: { select: { nameEn: true, nameVi: true } } } } },
      orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    };
    if (!page) return this.db.review.findMany(query);
    const [result, summary] = await Promise.all([
      paginate(page, () => this.db.review.count({ where }), (skip, take) => this.db.review.findMany({ ...query, skip, take })),
      this.db.review.aggregate({ where: guestId ? { booking: { guestId } } : {}, _avg: { stars: true }, _count: { _all: true } }),
    ]);
    return { ...result, counts: { averageRating: summary._avg.stars ?? 0, ratingCount: summary._count._all } };
  }
  async review(code: string, dto: ReviewDto, customerId?: string) {
    const b = await this.db.booking.findUnique({ where: { code } });
    if (!b || (!(customerId && b.customerId === customerId) && b.lookupTokenHash !== (await import('./util.js')).sha(dto.lookupToken ?? ''))) {
      throw new NotFoundException('Booking not found.');
    }
    if (b.status !== 'CHECKED_OUT')
      throw new ConflictException('Reviews require a completed stay.');
    if (await this.db.review.findUnique({ where: { bookingId: b.id } }))
      throw new ConflictException('This stay already has a review.');
    return this.db.review.create({ data: { bookingId: b.id, stars: dto.stars, comment: dto.comment.trim() } });
  }
  async reviewResponse(id: string, dto: ReviewResponseDto, actorId: string) {
    if (dto.response === undefined && dto.isVisible === undefined) throw new BadRequestException('No review changes supplied.');
    const r = await this.db.review.findUnique({ where: { id } });
    if (!r)
      throw new NotFoundException('Review not found.');
    const updated = await this.db.review.update({ where: { id }, data: { ...(dto.response !== undefined ? { response: dto.response.trim() } : {}), ...(dto.isVisible !== undefined ? { isVisible: dto.isVisible } : {}) } });
    await this.db.auditLog.create({ data: { actorId, operation: 'RESPOND_REVIEW', entity: 'Review', entityId: id } });
    return updated;
  }
}
