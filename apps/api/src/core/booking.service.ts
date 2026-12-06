import { paginate, type PageRequest } from './pagination';
import { transactionEmailsEnabled } from './email-delivery';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import { CustomerBookingDto, BookingQuoteDto, AssignRoomDto, CancelBookingDto, ExtendStayDto, ExtendStayQuoteDto, LateArrivalDto, NoShowDto } from './contracts';
import { HotelService } from './hotel.service';
import { bookingLookupToken, day, hotelToday, isSerializationFailure, isUnique, nights, roundMoney, sha, token, HOLD_MINUTES, assertVnd } from './util';

import { bookedPolicy, feeAmount, policyFingerprint } from './pricing-rules';
import { gatewayConfig } from './payment-gateway';
import { paymentPolicy, snapshot, noShowDeadline, hotelInstant, POLICY_VERSION, lateArrivalLimit, isBookablePaymentChannel, checkInRequiredVnd, netRoomNightTotals, arrivalState, isHoldPolicy, guaranteedRoomCharge } from './payment-policy';
const ACTIVE = ['CONFIRMED', 'CHECKED_IN'] as const;
const bookingInclude = { paymentOrder: { select: { id: true, provider: true, channel: true, status: true, amountVnd: true, expiresAt: true } }, guest: true, room: { select: { number: true, cleaningStatus: true } }, roomType: { select: { code: true, nameEn: true, nameVi: true, imageUrls: true } }, payments: true, services: true, review: { select: { id: true } } } as const;
const customerBookingInclude = {
  ...bookingInclude,
  review: { select: { id: true, stars: true, comment: true, response: true, createdAt: true } },
} as const;
const CUSTOMER_BOOKING_STATUSES = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED'] as const;
type CustomerBookingStatus = typeof CUSTOMER_BOOKING_STATUSES[number];
function isCustomerBookingStatus(value: unknown): value is CustomerBookingStatus {
  return CUSTOMER_BOOKING_STATUSES.some(status => status === value);
}

@Injectable()
export class BookingService {
  constructor(private readonly db: PrismaService, private readonly hotel: HotelService) { }

  async get(code: string) {
    await this.expirePendingHolds();
    const b = await this.db.booking.findUnique({ where: { code }, include: bookingInclude });
    if (!b) throw new NotFoundException('Booking not found.');
    return this.safeBooking(b);
  }

  private safeBooking<T extends { lookupTokenHash: string; payloadHash: string; clientRequestId: string; }>(b: T): Omit<T, 'lookupTokenHash' | 'payloadHash' | 'clientRequestId'> & { paidVnd: number; balanceVnd: number; lateArrivalLimitAt: Date | null; checkInRequiredVnd: number; arrival: ReturnType<typeof arrivalState>; canCancel: boolean; } {
    const { lookupTokenHash: _lookupTokenHash, payloadHash: _payloadHash, clientRequestId: _clientRequestId, ...safe } = b;
    const record = safe as typeof safe & { totalVnd?: number; cancelFeeVnd?: number; status?: string; payments?: { kind: string; amountVnd: number; }[]; };
    const paidVnd = (record.payments ?? []).reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
    const dueVnd = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(record.status ?? '') ? record.cancelFeeVnd ?? 0 : record.totalVnd ?? 0;
    const arrival = record as typeof record & { ratePlan: string; paymentPolicySnapshot: unknown; checkIn: Date; checkOut: Date; noShowDeadlineAt?: Date | null; expectedArrivalAt?: Date | null; };
    const lateArrivalLimitAt = arrival.status === 'CONFIRMED' ? lateArrivalLimit({ ...arrival, totalVnd: arrival.totalVnd ?? 0, paidVnd }) : null;
    const state = arrivalState({ ...arrival, status: record.status ?? '', totalVnd: record.totalVnd ?? 0, paidVnd });
    return { ...safe, arrival: state, canCancel: state.canCancel, paidVnd, balanceVnd: dueVnd - paidVnd, lateArrivalLimitAt, checkInRequiredVnd: checkInRequiredVnd(snapshot(arrival.paymentPolicySnapshot), record.totalVnd ?? 0) };
  }

  async list(status?: string) {
    if (status && !['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(status)) throw new BadRequestException('Invalid booking status filter.');
    await this.expirePendingHolds();
    const rows = await this.db.booking.findMany({ where: status ? { status: status as never } : {}, include: bookingInclude, orderBy: { createdAt: 'desc' } });
    return rows.map((b) => this.safeBooking(b));
  }

  async pagedList(request: PageRequest, status = '', search = '', payment = '', from = '', to = '', sort = 'newest') {
    if (status && !['PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(status)) throw new BadRequestException('Invalid booking status filter.');
    if (payment && !['REFUND_PENDING', 'UNPAID', 'PAID', 'PARTIALLY_PAID'].includes(payment)) throw new BadRequestException('Invalid payment status filter.');
    await this.expirePendingHolds();
    const start = from ? day(from) : null;
    const end = to ? day(to) : null;
    if (start && end && start > end) throw new BadRequestException('Invalid reservation date range.');
    if (!['newest', 'oldest'].includes(sort)) throw new BadRequestException('Invalid reservation sort.');
    const direction = sort === 'oldest' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    // Apply the same net-paid / balance precedence as safeBooking and the Admin status badge.
    // The CTE is parameterized; search uses literal substring semantics rather than LIKE wildcards.
    const base = Prisma.sql`WITH matching AS (
      SELECT b.id, b."createdAt",
        CASE WHEN b.status::text IN ('CANCELLED','NO_SHOW','EXPIRED') THEN b."cancelFeeVnd" ELSE b."totalVnd" END AS due,
        COALESCE((SELECT SUM(CASE WHEN p.kind::text = 'PAYMENT' THEN p."amountVnd" ELSE -p."amountVnd" END) FROM "PaymentTransaction" p WHERE p."bookingId" = b.id), 0) AS paid
      FROM "Booking" b JOIN "Guest" g ON g.id = b."guestId" JOIN "PhysicalRoom" r ON r.id = b."roomId"
      WHERE (${status} = '' OR b.status::text = ${status})
        AND strpos(lower(b.code || ' ' || g.name || ' ' || g.email || ' ' || COALESCE(g.phone, '') || ' ' || r.number), lower(${search})) > 0
        AND (${start}::date IS NULL OR b."checkOut" > ${start}::date)
        AND (${end}::date IS NULL OR b."checkIn" <= ${end}::date)
    ), filtered AS (
      SELECT id, "createdAt" FROM matching
      WHERE (${payment} = '' OR CASE WHEN due - paid < 0 THEN 'REFUND_PENDING' WHEN paid <= 0 THEN 'UNPAID' WHEN due - paid <= 0 THEN 'PAID' ELSE 'PARTIALLY_PAID' END = ${payment})
    )`;
    return this.db.$transaction(async tx => paginate(request,
      async () => Number((await tx.$queryRaw<{ total: bigint; }[]>(Prisma.sql`${base} SELECT count(*) AS total FROM filtered`))[0]?.total ?? 0),
      async (skip, take) => {
        const ids = await tx.$queryRaw<{ id: string; }[]>(Prisma.sql`${base} SELECT id FROM filtered ORDER BY "createdAt" ${direction}, id ${direction} LIMIT ${take} OFFSET ${skip}`);
        const records = await tx.booking.findMany({ where: { id: { in: ids.map(row => row.id) } }, include: bookingInclude });
        const byId = new Map(records.map(record => [record.id, record]));
        return ids.flatMap(({ id }) => { const record = byId.get(id); return record ? [this.safeBooking(record)] : []; });
      }
    ), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async customerList(userId: string, cursor?: string, status?: string) {
    if (status !== undefined && !isCustomerBookingStatus(status)) throw new BadRequestException('Invalid booking status filter.');
    const scope = { customerId: userId, ...(status ? { status } : {}) };
    if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 40)) throw new BadRequestException('Invalid reservation cursor. Refresh the list.');
    await this.expirePendingHolds();
    // Keep the cursor anchored to ownership even if its booking status changes between pages.
    const anchor = cursor ? await this.db.booking.findFirst({ where: { customerId: userId, code: cursor }, select: { id: true, createdAt: true } }) : null;
    if (cursor && !anchor) throw new BadRequestException('Invalid reservation cursor. Refresh the list.');
    const rows = await this.db.booking.findMany({
      where: { ...scope, ...(anchor ? { OR: [{ createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } }] } : {}) },
      include: customerBookingInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 6,
    });
    const page = rows.slice(0, 5);
    return { items: page.map(b => this.customerBooking(b)), nextCursor: rows.length > 5 ? page[4]!.code : null };
  }

  async customerDetail(userId: string, code: string) {
    await this.expirePendingHolds();
    const booking = await this.db.booking.findFirst({ where: { customerId: userId, code }, include: customerBookingInclude });
    if (!booking) throw new NotFoundException('Booking not found.');
    return this.customerBooking(booking);
  }

  async lookup(code: string, lookupToken: string) {
    await this.expirePendingHolds();
    const b = await this.db.booking.findUnique({ where: { code }, include: customerBookingInclude });
    if (!b || sha(lookupToken) !== b.lookupTokenHash) throw new NotFoundException('Booking not found.');
    return this.customerBooking(b);
  }

  private customerBooking(b: Prisma.BookingGetPayload<{ include: typeof customerBookingInclude; }>) {
    const due = ['CANCELLED', 'NO_SHOW', 'EXPIRED'].includes(b.status) ? b.cancelFeeVnd : b.totalVnd;
    const paid = b.payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
    const state = arrivalState({ ...b, paidVnd: paid });
    return { canCancel: state.canCancel, noShowEligibleAt: state.noShowEligibleAt, holdPolicy: state.modern, code: b.code, checkIn: b.checkIn, checkOut: b.checkOut, adults: b.adults, children: b.children, status: b.status, ratePlan: b.ratePlan, ratePolicy: bookedPolicy(b.ratePlan, b.ratePolicySnapshot), paymentPolicy: snapshot(b.paymentPolicySnapshot), paymentOrder: b.paymentOrder, noShowDeadlineAt: b.noShowDeadlineAt, expectedArrivalAt: b.expectedArrivalAt, arrivalContactRecorded: Boolean(b.expectedArrivalAt || b.lateArrivalNote), lateArrivalLimitAt: b.status === 'CONFIRMED' ? lateArrivalLimit({ ...b, paidVnd: paid }) : null, roomType: b.roomType, guest: { name: b.guest.name, email: b.guest.email }, totalVnd: b.totalVnd, roomTotalVnd: b.roomTotalVnd, discountVnd: b.discountVnd, extraTotalVnd: b.extraTotalVnd, cancelFeeVnd: b.cancelFeeVnd, dueVnd: due, paidVnd: paid, balanceVnd: due - paid, createdAt: b.createdAt, hasReview: !!b.review, review: b.review };
  }
  async create(dto: CustomerBookingDto, customerId?: string, actorId?: string) {
    await this.expirePendingHolds();
    const dates = nights(dto.checkIn, dto.checkOut);
    if (dto.adults > 20) throw new BadRequestException('Invalid party size.');
    const plan = (dto.ratePlan ?? 'FLEXIBLE') as 'FLEXIBLE' | 'NON_REFUNDABLE';
    const config = actorId ? null : gatewayConfig();
    if (!actorId && (!config || dto.guaranteeMode !== 'HOLD' || !dto.paymentChoice || !dto.paymentChannel || dto.policyVersion !== POLICY_VERSION || !dto.acceptedLocale || dto.acceptedTerms !== true || dto.acceptedHoldPolicy !== true)) throw new BadRequestException('Online payment and current booking terms are required.');
    if (!actorId && plan === 'NON_REFUNDABLE' && dto.paymentChoice !== 'FULL') throw new BadRequestException('Full payment is required for this rate.');
    if (!actorId && (dto.expectedTotalVnd === undefined || !dto.expectedRateKey)) throw new BadRequestException('A current booking quote is required.');
    const fingerprint = sha(JSON.stringify({ ...dto, guestEmail: dto.guestEmail.toLowerCase(), customerId: customerId ?? null, actorId: actorId ?? null }));
    const previous = await this.db.booking.findUnique({ where: { clientRequestId: dto.clientRequestId }, include: customerBookingInclude });
    if (previous) {
      if (previous.payloadHash !== fingerprint) throw new ConflictException('Request ID already used for different booking data.');
      return { ...(actorId ? this.safeBooking(previous) : this.customerBooking(previous)), lookupToken: bookingLookupToken(previous.code, dto.clientRequestId), idempotentReplay: true };
    }
    if (actorId && (dto.expectedTotalVnd === undefined || !dto.expectedRateKey)) throw new BadRequestException('A current booking quote is required.');
    if (actorId && (dto.guaranteeMode !== 'HOLD' || !dto.paymentChoice || dto.acceptedTerms !== true || dto.acceptedHoldPolicy !== true || !dto.acceptedLocale || dto.paymentChannel || (plan === 'NON_REFUNDABLE' && dto.paymentChoice !== 'FULL'))) throw new BadRequestException('Select a valid initial payment and accept the booking terms.');
    // Existing idempotent requests and historical orders remain valid. Only
    // new online orders must use a currently offered channel.
    if (!actorId && !isBookablePaymentChannel(dto.paymentChannel)) {
      throw new BadRequestException('Payment method is unavailable.');
    }
    const bookingCode = `DGH-${token().slice(0, 12).toUpperCase()}`;
    const lookupToken = bookingLookupToken(bookingCode, dto.clientRequestId);
    try {
      const b = await this.db.$transaction(async (tx) => {
        const type = await tx.roomType.findUnique({ where: { code: dto.roomTypeCode } });
        if (!type || !type.isPublished || type.baseRateVnd <= 0) throw new NotFoundException('Room type is unavailable for booking.');
        if (type.maxGuests < dto.adults + (dto.children ?? 0)) throw new BadRequestException('Party size exceeds maximum occupancy.');
        // All booking and block operations on this type use the same advisory lock.
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${type.id}))`;
        const available = await this.hotel.freeRooms(tx, type.id, dates[0], day(dto.checkOut));
        if (available.length === 0) throw new ConflictException('No continuously available physical room for requested dates.');
        const quotation = await this.hotel.quote(tx, type.id, dates, plan);
        const extras = await this.extraQuote(tx, dto.extras ?? []);
        let discountVnd = 0;
        if (dto.promotionCode) {
          await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`promo-${dto.promotionCode}`}))`;
          const promo = await tx.promotion.findUnique({ where: { code: dto.promotionCode } });
          const now = new Date();
          if (!promo || !promo.isActive || promo.startsAt > now || promo.endsAt <= now || promo.usageCount >= promo.usageLimit) {
            throw new BadRequestException('Promotion is invalid, expired, or fully redeemed.');
          }
          discountVnd = roundMoney(quotation.totalVnd * promo.discountPercent / 100);
          await tx.promotion.update({ where: { id: promo.id }, data: { usageCount: { increment: 1 } } });
        }
        assertVnd(quotation.totalVnd);
        const totalVnd = quotation.totalVnd - discountVnd + extras.total;
        assertVnd(totalVnd);
        if (dto.expectedTotalVnd !== undefined && dto.expectedTotalVnd !== totalVnd) throw new ConflictException('Price changed. Please refresh your quote.');
        const settings = await tx.hotelSettings.findUnique({ where: { id: 'dylan-grand-hotel' } });
        const policy = paymentPolicy({ lines: quotation.lines, discount: discountVnd, total: totalVnd, rate: plan, choice: dto.paymentChoice, locale: dto.acceptedLocale, checkIn: dates[0], checkOut: day(dto.checkOut), checkInTime: settings?.checkInTime ?? '14:00', checkOutTime: settings?.checkOutTime ?? '12:00', freeHours: quotation.policy.freeCancellationHours });
        if (dto.expectedRateKey && dto.expectedRateKey !== sha(JSON.stringify([policyFingerprint(quotation.policy), quotation.lines, discountVnd, extras.total, policy.checkInAt, policy.checkOutAt, POLICY_VERSION]))) throw new ConflictException('Rates or rate policy changed. Please refresh your quote.');
        const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);
        if (new Date(policy.checkOutAt) <= expiresAt) throw new BadRequestException('Stay dates have ended.');
        if (policy.payNowVnd <= 0) throw new BadRequestException('Initial payment requires a positive amount.');
        if (actorId && (new Date(policy.paymentChoice === 'FULL' ? policy.checkOutAt : noShowDeadline(new Date(policy.checkInAt), new Date(policy.checkOutAt))) <= new Date())) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
        const account = customerId ? await tx.user.findUnique({ where: { id: customerId } }) : null;
        const associate = Boolean(account && account.email === dto.guestEmail.toLowerCase());
        const guest = associate
          ? await tx.guest.upsert({
            where: { accountId: customerId! }, create: {
              accountId: customerId, name: dto.guestName, email: dto.guestEmail.toLowerCase(), phone: dto.guestPhone,
            }, update: { phone: dto.guestPhone ?? undefined }
          })
          : await tx.guest.create({ data: { name: dto.guestName, email: dto.guestEmail.toLowerCase(), phone: dto.guestPhone } });
        return tx.booking.create({
          data: {
            code: bookingCode, clientRequestId: dto.clientRequestId, payloadHash: fingerprint, lookupTokenHash: sha(lookupToken), guestId: guest.id, roomTypeId: type.id, roomId: available[0].id,
            customerId, checkIn: dates[0], checkOut: day(dto.checkOut), adults: dto.adults, children: dto.children ?? 0,
            ratePlan: plan, specialRequests: dto.specialRequests, status: 'PENDING',
            holdExpiresAt: expiresAt,
            paymentPolicySnapshot: policy, termsAcceptedAt: new Date(), noShowDeadlineAt: policy.paymentChoice === 'FULL' ? new Date(policy.checkOutAt) : noShowDeadline(new Date(policy.checkInAt), new Date(policy.checkOutAt)),
            ...(config ? { paymentOrder: { create: { provider: config.provider, environment: config.environment, merchant: config.merchant, channel: dto.paymentChannel!, amountVnd: policy.payNowVnd, expiresAt } } } : {}),
            roomTotalVnd: quotation.totalVnd, discountVnd, extraTotalVnd: extras.total, totalVnd,
            services: { create: extras.lines.map(line => ({ clientRequestId: sha(`booking-extra:${dto.clientRequestId}:${line.serviceId}`), ...line })) },
            promoCode: dto.promotionCode,
            rateSnapshot: quotation.lines, ratePolicySnapshot: quotation.policy,
          }, include: customerBookingInclude
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20_000 });
      if (actorId) await this.audit(actorId, 'CREATE_BOOKING', b.id, { code: b.code });
      return { ...(actorId ? this.safeBooking(b) : this.customerBooking(b)), lookupToken, bookingPolicy: `${HOLD_MINUTES}-minute hold; payment required before confirmation` };
    } catch (err) {
      if (isSerializationFailure(err)) throw new ConflictException('Inventory changed concurrently; retry with SAME clientRequestId.');
      if (isUnique(err)) {
        const existing = await this.db.booking.findUnique({ where: { clientRequestId: dto.clientRequestId }, include: customerBookingInclude });
        if (existing && existing.payloadHash === fingerprint) return { ...(actorId ? this.safeBooking(existing) : this.customerBooking(existing)), lookupToken: bookingLookupToken(existing.code, dto.clientRequestId), idempotentReplay: true };
        throw new ConflictException('Duplicate booking or promotion conflict.');
      }
      throw err;
    }
  }

  private async extraQuote(client: Prisma.TransactionClient, extras: NonNullable<BookingQuoteDto['extras']>) {
    if (new Set(extras.map(x => x.serviceCode)).size !== extras.length) throw new BadRequestException('Duplicate extra service.');
    const lines = [];
    for (const extra of extras) {
      const service = await client.extraService.findUnique({ where: { code: extra.serviceCode } });
      if (!service?.isActive) throw new NotFoundException('Service unavailable.');
      const totalVnd = service.priceVnd * extra.quantity;
      assertVnd(totalVnd);
      lines.push({ serviceId: service.id, quantity: extra.quantity, unitPriceVnd: service.priceVnd, totalVnd });
    }
    const total = lines.reduce((sum, line) => sum + line.totalVnd, 0);
    assertVnd(total);
    return { lines, total };
  }

  async quoteBooking(dto: BookingQuoteDto) {
    await this.expirePendingHolds();
    const dates = nights(dto.checkIn, dto.checkOut);
    const type = await this.db.roomType.findUnique({ where: { code: dto.roomTypeCode } });
    if (!type?.isPublished || type.baseRateVnd <= 0) throw new NotFoundException('Room type is unavailable for booking.');
    if (type.maxGuests < dto.adults + (dto.children ?? 0)) throw new BadRequestException('Party size exceeds maximum occupancy.');
    const free = await this.hotel.freeRooms(this.db, type.id, dates[0], day(dto.checkOut));
    if (!free.length) throw new ConflictException('No continuously available physical room for requested dates.');
    const plan = (dto.ratePlan ?? 'FLEXIBLE') as 'FLEXIBLE' | 'NON_REFUNDABLE';
    const room = await this.hotel.quote(this.db, type.id, dates, plan);
    const extras = await this.extraQuote(this.db, dto.extras ?? []);
    let discountVnd = 0;
    if (dto.promotionCode) {
      const promo = await this.db.promotion.findUnique({ where: { code: dto.promotionCode } });
      const now = new Date();
      if (!promo || !promo.isActive || promo.startsAt > now || promo.endsAt <= now || promo.usageCount >= promo.usageLimit) throw new BadRequestException('Promotion is invalid, expired, or fully redeemed.');
      discountVnd = roundMoney(room.totalVnd * promo.discountPercent / 100);
    }
    assertVnd(room.totalVnd);
    const totalVnd = room.totalVnd - discountVnd + extras.total;
    assertVnd(totalVnd);
    const settings = await this.db.hotelSettings.findUnique({ where: { id: 'dylan-grand-hotel' } });
    const policy = paymentPolicy({ lines: room.lines, discount: discountVnd, total: totalVnd, rate: plan, checkIn: dates[0], checkOut: day(dto.checkOut), checkInTime: settings?.checkInTime ?? '14:00', checkOutTime: settings?.checkOutTime ?? '12:00', freeHours: room.policy.freeCancellationHours });
    return { paymentPolicy: policy, roomTotalVnd: room.totalVnd, discountVnd, extraTotalVnd: extras.total, totalVnd, nights: dates.length, availableRooms: free.length, ratePolicy: room.policy, rateLines: room.lines, rateKey: sha(JSON.stringify([policyFingerprint(room.policy), room.lines, discountVnd, extras.total, policy.checkInAt, policy.checkOutAt, POLICY_VERSION])) };
  }

  async confirm(code: string, actorId: string) {
    const b = await this.requireBooking(code);
    await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id }, include: { payments: true, paymentOrder: true } });
      if (current.paymentOrder) throw new ConflictException('Online bookings must be confirmed by verified payment.');
      const paid = current.payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
      const required = snapshot(current.paymentPolicySnapshot)?.payNowVnd;
      if (!required || !Number.isSafeInteger(required) || required <= 0 || paid < required) throw new ConflictException('Required prepayment has not been received.');
      const result = await tx.booking.updateMany({ where: { id: b.id, status: 'PENDING', holdExpiresAt: { gt: new Date() } }, data: { status: 'CONFIRMED', holdExpiresAt: null, confirmationEmailState: transactionEmailsEnabled() ? 'PENDING' : null } });
      if (!result.count) throw new ConflictException('Pending hold expired or booking not eligible for confirmation.');
      await tx.auditLog.create({ data: { actorId, operation: 'CONFIRM_BOOKING', entity: 'Booking', entityId: b.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.get(code);
  }

  private async requireBooking(code: string) {
    const b = await this.db.booking.findUnique({ where: { code }, include: { room: true, roomType: true } });
    if (!b) throw new NotFoundException('Booking not found.');
    return b;
  }

  private async cancellationFacts(tx: Prisma.TransactionClient, b: Prisma.BookingGetPayload<{}>, lookupToken: string | undefined, actorId?: string, customerId?: string, hotelCaused = false) {
    if (hotelCaused && !actorId) throw new ForbiddenException();
    if (customerId && b.customerId !== customerId && sha(lookupToken ?? '') !== b.lookupTokenHash) throw new ForbiddenException('Booking ownership not verified.');
    if (!customerId && !actorId && sha(lookupToken ?? '') !== b.lookupTokenHash) throw new ForbiddenException('Private booking lookup token required.');
    if (!['PENDING', 'CONFIRMED'].includes(b.status)) throw new ConflictException('Booking cannot be cancelled in its current state.');
    const now = new Date();
    if (b.status === 'PENDING' && (!b.holdExpiresAt || b.holdExpiresAt <= now)) throw new ConflictException('Pending hold expired or booking not eligible for confirmation.');
    if (hotelCaused && b.status !== 'CONFIRMED') throw new ConflictException('Booking cannot be cancelled in its current state.');
    if (await tx.onlineRefundRequest.count({ where: { paymentOrder: { bookingId: b.id }, status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } })) throw new ConflictException('Existing refund requires reconciliation.');
    const payment = snapshot(b.paymentPolicySnapshot);
    if (!hotelCaused && isHoldPolicy(payment) && now >= new Date(payment!.checkInAt)) throw new ConflictException('Cancellation is closed after scheduled check-in.');
    const fulfilled = await tx.serviceOrder.aggregate({ where: { bookingId: b.id, status: 'FULFILLED' }, _sum: { totalVnd: true } });
    const fulfilledVnd = fulfilled._sum.totalVnd ?? 0;
    const roomObligationVnd = Math.max(0, b.roomTotalVnd - b.discountVnd);
    const firstNight = snapshot(b.paymentPolicySnapshot)?.firstNightAmountVnd ?? (b.rateSnapshot as { amountVnd: number; }[])[0]?.amountVnd ?? b.roomTotalVnd;
    const policy = bookedPolicy(b.ratePlan, b.ratePolicySnapshot);
    const cutoff = new Date(snapshot(b.paymentPolicySnapshot)?.cancellationDeadlineAt ?? b.checkIn.valueOf() + (14 - 7 - (policy.freeCancellationHours ?? 0)) * 3600_000);
    const roomFee = b.status === 'PENDING' ? 0 : policy.freeCancellationHours !== null && now <= cutoff ? 0 : feeAmount(policy.lateFee, firstNight, roomObligationVnd);
    const fee = hotelCaused ? 0 : b.status === 'CONFIRMED' && b.ratePlan === 'NON_REFUNDABLE' && snapshot(b.paymentPolicySnapshot) && !isHoldPolicy(payment) ? b.totalVnd : roomFee + fulfilledVnd;
    const paid = await tx.paymentTransaction.aggregate({ where: { bookingId: b.id, kind: 'PAYMENT' }, _sum: { amountVnd: true } });
    const refunds = await tx.paymentTransaction.aggregate({ where: { bookingId: b.id, kind: 'REFUND' }, _sum: { amountVnd: true } });
    const netPaid = (paid._sum.amountVnd ?? 0) - (refunds._sum.amountVnd ?? 0);
    const quote = { totalVnd: b.totalVnd, paidVnd: netPaid, fulfilledVnd, cancellationFeeVnd: fee, refundDueVnd: Math.max(0, netPaid - fee), outstandingVnd: Math.max(0, fee - netPaid), hotelCaused, quoteKey: sha(JSON.stringify([b.id, b.updatedAt, b.status, hotelCaused, fee, fulfilledVnd, netPaid, b.totalVnd])) };
    return quote;
  }

  async cancelQuote(code: string, lookupToken?: string, actorId?: string, customerId?: string, hotelCaused = false) {
    return this.db.$transaction(async tx => {
      const b = await tx.booking.findUnique({ where: { code } });
      if (!b) throw new NotFoundException('Booking not found.');
      return this.cancellationFacts(tx, b, lookupToken, actorId, customerId, hotelCaused);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async cancel(code: string, dto: CancelBookingDto, actorId?: string, customerId?: string, hotelCaused = false) {
    return this.db.$transaction(async tx => {
      let b = await tx.booking.findUnique({ where: { code } });
      if (!b) throw new NotFoundException('Booking not found.');
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      b = await tx.booking.findUniqueOrThrow({ where: { id: b.id } });
      const quote = await this.cancellationFacts(tx, b, dto.lookupToken, actorId, customerId, hotelCaused);
      if (dto.expectedQuoteKey && dto.expectedQuoteKey !== quote.quoteKey) throw new ConflictException('Cancellation quote changed. Please review a new quote.');
      const fee = quote.cancellationFeeVnd;
      if (b.status === 'PENDING') await this.releasePending(tx, b.id, b.promoCode, 'CANCELLED');
      await tx.serviceOrder.updateMany({ where: { bookingId: b.id, status: 'REQUESTED' }, data: { status: 'CANCELLED' } });
      const result = await tx.booking.updateMany({ where: { id: b.id, status: b.status }, data: { status: 'CANCELLED', cancelFeeVnd: fee } });
      if (!result.count) throw new ConflictException('Booking status has changed.');
      await tx.auditLog.create({ data: { actorId: actorId ?? customerId ?? null, operation: hotelCaused ? 'HOTEL_CANCEL_BOOKING' : 'CANCEL_BOOKING', entity: 'Booking', entityId: b.id, detail: { reason: dto.reason, feeVnd: fee } } });
      return { code, status: 'CANCELLED', cancellationFeeVnd: fee, refundDueVnd: quote.refundDueVnd, message: 'Cancellation recorded; eligible refunds require manager approval.' };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** Same eligibility predicate for the dropdown and the transactional mutation. */
  private assignmentRules(b: Prisma.BookingGetPayload<{ include: { payments: true; }; }>) {
    if (b.status !== 'CONFIRMED' && b.status !== 'CHECKED_IN') throw new ConflictException('Cannot assign room at current booking status.');
    const now = new Date();
    const today = day(hotelToday());
    const paidVnd = b.payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
    if (b.status === 'CONFIRMED' && arrivalState({ ...b, paidVnd }, now).expired) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
    const checkout = snapshot(b.paymentPolicySnapshot)?.checkOutAt ?? hotelInstant(b.checkOut, '12:00').toISOString();
    if (b.status === 'CHECKED_IN' && now >= new Date(checkout)) throw new ConflictException('Extend the stay or check out before transferring an overdue reservation.');
    // Date-only inventory: on departure day before the checkout time, reserve the
    // candidate for this calendar day conservatively (no same-day incoming overlap).
    const start = b.status === 'CHECKED_IN' && today > b.checkIn ? today : b.checkIn;
    const end = b.status === 'CHECKED_IN' && b.checkOut <= start ? new Date(start.valueOf() + 86_400_000) : b.checkOut;
    if (end <= start) throw new ConflictException('Stay dates have ended.');
    const free = this.hotel.freeRoomWhere(b.roomTypeId, start, end, b.id);
    const occupied: Prisma.BookingWhereInput = { status: 'CHECKED_IN', id: { not: b.id } };
    const where: Prisma.PhysicalRoomWhereInput = {
      AND: [
        free,
        { id: { not: b.roomId }, cleaningStatus: 'INSPECTED' },
        ...(b.status === 'CHECKED_IN' ? [{ bookings: { none: occupied } }] : []),
      ],
    };
    // Use the very same relation predicates as the mutation to explain conflicts.
    const conflictingBookings: Prisma.BookingWhereInput = {
      OR: [free.bookings!.none!, ...(b.status === 'CHECKED_IN' ? [occupied] : [])],
    };
    return { where, conflictingBookings, conflictingBlocks: free.blocks!.none! };
  }

  async assignableRoomOptions(code: string, cursor?: string, search?: string, selected?: string) {
    const query = (value: string | undefined, max: number) => {
      if (value === undefined) return '';
      if (typeof value !== 'string' || value.length > max) throw new BadRequestException('Invalid option query.');
      return value.trim();
    };
    const after = query(cursor, 20), needle = query(search, 120), chosen = query(selected, 20);
    const b = await this.db.booking.findUnique({ where: { code }, include: { payments: true } });
    if (!b) throw new NotFoundException('Booking not found.');
    const rules = this.assignmentRules(b);
    const select = {
      id: true, number: true, sellable: true, cleaningStatus: true,
      bookings: { where: rules.conflictingBookings, select: { status: true } },
      blocks: { where: rules.conflictingBlocks, select: { id: true }, take: 1 },
    } satisfies Prisma.PhysicalRoomSelect;
    // Include every physical room of this type, even if unavailable. Cursor and
    // search apply to the full candidate set, not just the selectable subset.
    const base: Prisma.PhysicalRoomWhereInput = { roomTypeId: b.roomTypeId };
    const rooms = await this.db.physicalRoom.findMany({ where: { AND: [base, { number: { ...(after ? { gt: after } : {}), ...(needle ? { contains: needle, mode: 'insensitive' } : {}) } }] }, select, orderBy: { number: 'asc' }, take: 6 });
    const option = (room: Prisma.PhysicalRoomGetPayload<{ select: typeof select; }>) => {
      const reasons: { en: string; vi: string; }[] = [];
      const add = (en: string, vi: string) => reasons.push({ en, vi });
      if (room.id === b.roomId) add('Current room', 'Phòng hiện tại');
      if (!room.sellable) add('Not available for sale', 'Ngừng mở bán');
      if (room.cleaningStatus === 'DIRTY') add('Dirty · needs cleaning', 'Phòng bẩn · cần dọn');
      else if (room.cleaningStatus !== 'INSPECTED') add('Clean · awaiting inspection', 'Đã dọn · chờ kiểm tra');
      if (room.blocks.length) add('Maintenance overlaps stay', 'Trùng lịch bảo trì');
      if (room.bookings.some(item => item.status === 'CHECKED_IN')) add('Occupied', 'Đang có khách');
      if (room.bookings.some(item => item.status === 'CONFIRMED')) add('Reservation overlaps stay', 'Trùng lịch đặt phòng');
      if (room.bookings.some(item => item.status === 'PENDING')) add('Active payment hold', 'Đang giữ phòng chờ thanh toán');
      return {
        value: room.number, labelEn: room.number, labelVi: room.number,
        disabled: reasons.length > 0,
        detailEn: reasons.length ? reasons.map(reason => reason.en).join(' · ') : 'Available · inspected',
        detailVi: reasons.length ? reasons.map(reason => reason.vi).join(' · ') : 'Khả dụng · đã kiểm tra',
      };
    };
    const items = rooms.slice(0, 5).map(option);
    const pinned = chosen && !items.some(item => item.value === chosen) ? await this.db.physicalRoom.findFirst({ where: { AND: [base, { number: chosen }] }, select }) : null;
    return { items, nextCursor: rooms.length > 5 ? items[4]!.value : null, selected: pinned ? option(pinned) : null };
  }

  async assignRoom(code: string, dto: AssignRoomDto, actorId: string) {
    const b = await this.requireBooking(code);
    if (!['CONFIRMED', 'CHECKED_IN'].includes(b.status)) throw new ConflictException('Cannot assign room at current booking status.');
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${b.roomTypeId}))`;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id }, include: { payments: true, room: true } });
      if (current.status !== b.status || current.roomId !== b.roomId || current.roomTypeId !== b.roomTypeId || current.checkIn.valueOf() !== b.checkIn.valueOf() || current.checkOut.valueOf() !== b.checkOut.valueOf()) throw new ConflictException('Booking status has changed.');
      if (dto.expectedUpdatedAt && Date.parse(dto.expectedUpdatedAt) !== current.updatedAt.valueOf()) throw new ConflictException('Booking status has changed.');
      const { where } = this.assignmentRules(current);
      if (dto.roomNumber === current.room.number) throw new ConflictException('Select a different room.');
      const candidate = await tx.physicalRoom.findFirst({ where: { AND: [where, { number: dto.roomNumber }] } });
      if (!candidate) throw new ConflictException('The selected room is no longer available for this reservation.');
      const updated = await tx.booking.update({ where: { id: current.id }, data: { roomId: candidate.id } });
      if (current.status === 'CHECKED_IN') {
        await tx.physicalRoom.update({ where: { id: current.roomId }, data: { cleaningStatus: 'DIRTY' } });
      }
      await tx.auditLog.create({ data: { actorId, entity: 'Booking', entityId: current.id, operation: 'CHANGE_ROOM', detail: { from: current.room.number, to: dto.roomNumber, reason: dto.reason } } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.get(result.code);
  }

  async checkIn(code: string, actorId: string) {
    const b = await this.requireBooking(code);
    if (b.status !== 'CONFIRMED') throw new ConflictException('Only confirmed bookings can check in.');
    if (b.checkIn.toISOString().slice(0, 10) > hotelToday()) throw new ConflictException('Early check-in requires an approved date change.');
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${b.roomTypeId}))`;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUnique({ where: { id: b.id }, include: { room: true, payments: true } });
      if (!current || current.status !== 'CONFIRMED') throw new ConflictException('Booking already changed.');
      const payment = snapshot(current.paymentPolicySnapshot);
      if (payment && new Date(payment.checkOutAt) <= new Date() || !payment && current.checkOut.toISOString().slice(0, 10) <= hotelToday()) throw new ConflictException('Stay dates have ended.');
      if (!isHoldPolicy(payment) && current.noShowDeadlineAt && current.noShowDeadlineAt <= new Date() && !current.expectedArrivalAt && !current.lateArrivalNote) throw new ConflictException('No-show deadline has passed. Review the reservation.');
      if (payment && new Date(payment.checkInAt) > new Date()) throw new ConflictException('Check-in time has not arrived.');
      const paidVnd = current.payments.reduce((sum, item) => sum + (item.kind === 'PAYMENT' ? item.amountVnd : -item.amountVnd), 0);
      if (isHoldPolicy(payment) && arrivalState({ ...current, paidVnd }).expired || (current.expectedArrivalAt || current.lateArrivalNote) && lateArrivalLimit({ ...current, paidVnd }) <= new Date()) throw new ConflictException('Late-arrival payment coverage has expired. Review the reservation.');
      if (payment && paidVnd < (isHoldPolicy(payment) ? arrivalState({ ...current, paidVnd }).requiredVnd : checkInRequiredVnd(payment, current.totalVnd))) {
        throw new ConflictException(payment.balanceDue === 'CHECK_OUT'
          ? 'Collect the required deposit before check-in.'
          : 'Collect the outstanding balance before check-in.');
      }
      const occupied = await tx.booking.count({ where: { roomId: current.roomId, status: 'CHECKED_IN', id: { not: current.id } } });
      if (occupied) throw new ConflictException('Room is still occupied.');
      if (current.room.cleaningStatus !== 'INSPECTED' || !current.room.sellable) throw new ConflictException('Room not inspected or not sellable.');
      const blocks = await tx.maintenanceBlock.count({ where: { roomId: current.roomId, startDate: { lt: current.checkOut }, endDate: { gt: current.checkIn } } });
      if (blocks) throw new ConflictException('Room currently blocked for maintenance.');
      await tx.booking.update({ where: { id: current.id }, data: { status: 'CHECKED_IN', checkedInAt: new Date() } });
      await tx.auditLog.create({ data: { actorId, operation: 'CHECK_IN', entity: 'Booking', entityId: b.id, detail: { roomNumber: current.room.number } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.get(code);
  }

  async checkOut(code: string, actorId: string) {
    const b = await this.requireBooking(code);
    if (b.status !== 'CHECKED_IN') throw new ConflictException('Only in-house guests can check out.');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id } });
      if (current.status !== 'CHECKED_IN') throw new ConflictException('Booking already checked out.');
      const pending = await tx.serviceOrder.count({ where: { bookingId: b.id, status: 'REQUESTED' } });
      if (pending) throw new ConflictException('Resolve pending service orders before checkout.');
      const payments = await tx.paymentTransaction.findMany({ where: { bookingId: b.id } });
      const received = payments.reduce((sum, item) => sum + (item.kind === 'PAYMENT' ? item.amountVnd : -item.amountVnd), 0);
      if (received !== current.totalVnd) throw new ConflictException(`Outstanding folio balance: ${current.totalVnd - received} VND. Collect or settle before checkout.`);
      const updated = await tx.booking.updateMany({ where: { id: b.id, status: 'CHECKED_IN' }, data: { status: 'CHECKED_OUT', checkedOutAt: new Date() } });
      if (!updated.count) throw new ConflictException('Booking already checked out.');
      await tx.physicalRoom.update({ where: { id: current.roomId }, data: { cleaningStatus: 'DIRTY' } });
      await tx.auditLog.create({ data: { actorId, operation: 'CHECK_OUT', entity: 'Booking', entityId: b.id } });
      return { code, status: 'CHECKED_OUT', cleaningStatus: 'DIRTY', folioBalanceVnd: 0 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async noShow(code: string, dto: NoShowDto, actorId?: string) {
    if (!actorId) throw new ForbiddenException('No-show requires staff confirmation.');
    const b = await this.requireBooking(code);
    if (b.status !== 'CONFIRMED') throw new ConflictException('No-show only applies to confirmed arrivals.');
    const fee = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${b.roomTypeId}))`;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id }, include: { payments: true } });
      const paidVnd = current.payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
      const state = arrivalState({ ...current, paidVnd });
      if (await tx.onlineRefundRequest.count({ where: { paymentOrder: { bookingId: current.id }, status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } })) throw new ConflictException('Existing refund requires reconciliation.');
      if (current.status !== 'CONFIRMED' || !state.canNoShow) throw new ConflictException('No-show deadline has not passed or late arrival requires review.');
      const firstNight = snapshot(current.paymentPolicySnapshot)?.firstNightAmountVnd ?? (current.rateSnapshot as { amountVnd: number; }[])[0]?.amountVnd ?? current.roomTotalVnd;
      const fulfilled = await tx.serviceOrder.aggregate({ where: { bookingId: b.id, status: 'FULFILLED' }, _sum: { totalVnd: true } });
      const roomObligation = Math.max(0, current.roomTotalVnd - current.discountVnd);
      const feeVnd = state.modern ? guaranteedRoomCharge({ ...current, paidVnd }) + (fulfilled._sum.totalVnd ?? 0) : current.ratePlan === 'NON_REFUNDABLE' && snapshot(current.paymentPolicySnapshot) ? current.totalVnd : feeAmount(bookedPolicy(current.ratePlan, current.ratePolicySnapshot).noShowFee, firstNight, roomObligation) + (fulfilled._sum.totalVnd ?? 0);
      if ((dto.expectedChargeVnd !== undefined && dto.expectedChargeVnd !== feeVnd) || (dto.expectedPaidVnd !== undefined && dto.expectedPaidVnd !== paidVnd)) throw new ConflictException('No-show charge changed. Review the reservation again.');
      const changed = await tx.booking.updateMany({ where: { id: b.id, status: 'CONFIRMED' }, data: { status: 'NO_SHOW', cancelFeeVnd: feeVnd } });
      if (!changed.count) throw new ConflictException('Status already changed.');
      await tx.serviceOrder.updateMany({ where: { bookingId: b.id, status: 'REQUESTED' }, data: { status: 'CANCELLED' } });
      await tx.auditLog.create({ data: { actorId, operation: 'MARK_NO_SHOW', entity: 'Booking', entityId: b.id, detail: { feeVnd, reason: dto.reason, paidVnd, ratePlan: current.ratePlan, holdUntil: state.holdUntil.toISOString(), eligibleAt: state.noShowEligibleAt.toISOString(), previousStatus: current.status, newStatus: 'NO_SHOW' } } });
      return feeVnd;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return { code, status: 'NO_SHOW', noShowFeeVnd: fee, message: 'Release inventory; process any refundable balance separately.' };
  }

  async noteLateArrival(code: string, dto: LateArrivalDto, actorId: string) {
    const b = await this.requireBooking(code);
    if (b.status !== 'CONFIRMED') throw new ConflictException('Only confirmed arrivals can specify late arrival.');
    const expected = dto.expectedArrivalAt === undefined ? null : new Date(dto.expectedArrivalAt);
    if (expected && !Number.isFinite(expected.valueOf())) throw new BadRequestException('Expected arrival must be in future and before check-out.');
    await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const current = await tx.booking.findUniqueOrThrow({ where: { id: b.id }, include: { payments: true } });
      if (current.status !== 'CONFIRMED') throw new ConflictException('Only confirmed arrivals can specify late arrival.');
      const now = new Date();
      const policy = snapshot(current.paymentPolicySnapshot);
      const checkInAt = new Date(policy?.checkInAt ?? hotelInstant(current.checkIn, '14:00').toISOString());
      const checkOutAt = new Date(policy?.checkOutAt ?? hotelInstant(current.checkOut, '12:00').toISOString());
      if (expected && (expected <= now || expected < checkInAt || expected >= checkOutAt)) throw new BadRequestException('Expected arrival must be in future and before check-out.');
      const paidVnd = current.payments.reduce((sum, item) => sum + (item.kind === 'PAYMENT' ? item.amountVnd : -item.amountVnd), 0);
      const limit = lateArrivalLimit({ ...current, paidVnd });
      if (arrivalState({ ...current, paidVnd }).expired) throw new ConflictException('Arrival hold expired. Mark no-show or resolve the payment exception.');
      if (expected && expected >= limit) throw new ConflictException('Expected arrival must be before the guaranteed room hold expires.');
      const result = await tx.booking.updateMany({ where: { id: b.id, status: 'CONFIRMED' }, data: { ...(expected ? { expectedArrivalAt: expected } : {}), lateArrivalNote: dto.reason } });
      if (!result.count) throw new ConflictException('Booking status has changed.');
      await tx.auditLog.create({ data: { actorId, operation: expected ? 'EXPECTED_LATE_ARRIVAL' : 'ARRIVAL_CONTACT_RECORDED', entity: 'Booking', entityId: b.id, detail: { expectedArrivalAt: (expected ?? current.expectedArrivalAt)?.toISOString() ?? null, reason: dto.reason, contactMethod: dto.contactMethod ?? 'OTHER', lateArrivalLimitAt: limit.toISOString(), paidVnd, policyVersion: policy?.version ?? 'legacy' } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.get(code);
  }

  // Both preview and confirmation calculate from the same current database state.
  // The confirmation acquires the same inventory / folio locks as other mutations.
  private async calculateExtension(tx: Prisma.TransactionClient, bookingId: string, newCheckOut: string) {
    const current = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { payments: true } });
    if (current.status !== 'CHECKED_IN') throw new ConflictException('Booking cannot be extended.');
    if (await tx.onlineRefundRequest.count({ where: { paymentOrder: { bookingId: current.id }, status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } })) throw new ConflictException('Existing refund requires reconciliation.');
    const payment = snapshot(current.paymentPolicySnapshot);
    const oldCheckOut = current.checkOut.toISOString().slice(0, 10);
    if (newCheckOut <= oldCheckOut) throw new BadRequestException('Extension date must be later.');
    if (newCheckOut <= hotelToday()) throw new BadRequestException('New check-out must be after today.');
    nights(current.checkIn.toISOString().slice(0, 10), newCheckOut, true);
    const extraDates = nights(oldCheckOut, newCheckOut, true);
    const rooms = await this.hotel.freeRooms(tx, current.roomTypeId, current.checkOut, day(newCheckOut), current.id);
    if (!rooms.some(room => room.id === current.roomId)) {
      const free = this.hotel.freeRoomWhere(current.roomTypeId, current.checkOut, day(newCheckOut), current.id);
      const room = await tx.physicalRoom.findUnique({ where: { id: current.roomId }, select: { number: true, sellable: true, roomTypeId: true, bookings: { where: free.bookings!.none!, select: { checkIn: true, checkOut: true, status: true } }, blocks: { where: free.blocks!.none!, select: { startDate: true, endDate: true } } } });
      const blocked = extraDates.map(night => {
        const end = new Date(night.valueOf() + 86_400_000);
        const reasons: string[] = [];
        if (!room || !room.sellable || room.roomTypeId !== current.roomTypeId) reasons.push('NOT_SELLABLE');
        if (room?.blocks.some(b => b.startDate < end && b.endDate > night)) reasons.push('MAINTENANCE');
        if (room?.bookings.some(b => (b.checkIn < end && b.checkOut > night) || (b.status === 'CHECKED_IN' && b.checkOut <= day(hotelToday())))) reasons.push('BOOKING');
        return { date: night.toISOString().slice(0, 10), reasons };
      }).filter(night => night.reasons.length);
      const first = blocked[0]?.date ?? null;
      throw new ConflictException({ message: 'Assigned room is unavailable for extension.', code: 'EXTENSION_ROOM_CONFLICT', details: { roomNumber: room?.number ?? null, conflictNights: blocked, latestCheckOut: first && first > oldCheckOut && first > hotelToday() ? first : null } });
    }
    const extra = await this.hotel.quote(tx, current.roomTypeId, extraDates, current.ratePlan, bookedPolicy(current.ratePlan, current.ratePolicySnapshot));
    const totalVnd = current.totalVnd + extra.totalVnd;
    const roomTotalVnd = current.roomTotalVnd + extra.totalVnd;
    assertVnd(totalVnd);
    assertVnd(roomTotalVnd);
    const paidVnd = current.payments.reduce((sum, item) => sum + (item.kind === 'PAYMENT' ? item.amountVnd : -item.amountVnd), 0);
    const rateLines = current.rateSnapshot as { date: string; amountVnd: number; }[];
    const quoteKey = sha(JSON.stringify([current.id, current.roomId, current.status, oldCheckOut, newCheckOut, current.totalVnd, current.roomTotalVnd, current.discountVnd, paidVnd, rateLines, current.paymentPolicySnapshot, extra.lines]));
    const quote = { quoteKey, currentCheckOut: oldCheckOut, newCheckOut, additionalNights: extraDates.length, rateLines: extra.lines, additionalVnd: extra.totalVnd, currentTotalVnd: current.totalVnd, newTotalVnd: totalVnd, paidVnd, balanceVnd: totalVnd - paidVnd };
    return { current, payment, rateLines, roomTotalVnd, quote };
  }

  async extendQuote(code: string, dto: ExtendStayQuoteDto) {
    const b = await this.requireBooking(code);
    return this.db.$transaction(async tx => {
      const { quote } = await this.calculateExtension(tx, b.id, dto.checkOut);
      return quote;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async extend(code: string, dto: ExtendStayDto, actorId: string) {
    if (!dto.guestAgreed) throw new BadRequestException('Guest agreement is required.');
    const b = await this.requireBooking(code);
    const result = await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${b.roomTypeId}))`;
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${b.id}`}))`;
      const { current, payment, rateLines, roomTotalVnd, quote } = await this.calculateExtension(tx, b.id, dto.checkOut);
      if (current.roomTypeId !== b.roomTypeId || quote.quoteKey !== dto.expectedQuoteKey) throw new ConflictException('Extension quote changed. Please review a new quote.');
      // Preserve the original discount allocation; new nights are charged at their quoted rates.
      const oldCumulative = payment?.roomNightCumulativeVnd?.length === rateLines.length
        ? payment.roomNightCumulativeVnd
        : netRoomNightTotals(rateLines, current.discountVnd);
      let running = oldCumulative[oldCumulative.length - 1] ?? 0;
      const roomNightCumulativeVnd = [...oldCumulative, ...quote.rateLines.map(line => running += line.amountVnd)];
      const updated = await tx.booking.update({
        where: { id: current.id },
        data: {
          checkOut: day(dto.checkOut), roomTotalVnd, totalVnd: quote.newTotalVnd,
          rateSnapshot: [...rateLines, ...quote.rateLines],
          ...(payment ? { paymentPolicySnapshot: { ...payment, roomNightCumulativeVnd, checkOutAt: hotelInstant(day(dto.checkOut), new Date(new Date(payment.checkOutAt).valueOf() + 7 * 3600_000).toISOString().slice(11, 16)).toISOString() } } : {}),
        },
      });
      await tx.auditLog.create({ data: { actorId, operation: 'EXTEND_STAY', entity: 'Booking', entityId: current.id, detail: { oldCheckOut: quote.currentCheckOut, newCheckOut: dto.checkOut, extraTotalVnd: quote.additionalVnd, rateLines: quote.rateLines, quoteKey: quote.quoteKey, guestAgreed: true, previousTotalVnd: quote.currentTotalVnd, newTotalVnd: quote.newTotalVnd, paidVnd: quote.paidVnd, balanceVnd: quote.balanceVnd } } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.get(result.code);
  }

  async frontDeskDetail(code: string) {
    const b = await this.db.booking.findUnique({ where: { code }, include: { ...bookingInclude, services: { include: { service: true } }, adjustments: true } });
    if (!b) throw new NotFoundException('Booking not found.');
    const safe = this.safeBooking(b);
    const logs = await this.db.auditLog.findMany({ where: { entity: 'Booking', entityId: b.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
    const extensions = await this.db.auditLog.findMany({ where: { entity: 'Booking', entityId: b.id, operation: 'EXTEND_STAY' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const actors = await this.db.user.findMany({ where: { id: { in: logs.flatMap(log => log.actorId ? [log.actorId] : []) } }, select: { id: true, fullName: true, role: true } });
    const actorById = new Map(actors.map(actor => [actor.id, actor]));
    const fulfilled = b.services.filter(service => service.status === 'FULFILLED').reduce((sum, service) => sum + service.totalVnd, 0);
    const room = Math.max(0, b.roomTotalVnd - b.discountVnd);
    const first = snapshot(b.paymentPolicySnapshot)?.firstNightAmountVnd ?? (b.rateSnapshot as { amountVnd: number; }[])[0]?.amountVnd ?? b.roomTotalVnd;
    const noShowChargeVnd = safe.arrival.modern ? guaranteedRoomCharge({ ...b, paidVnd: safe.paidVnd }) + fulfilled : b.ratePlan === 'NON_REFUNDABLE' && snapshot(b.paymentPolicySnapshot) ? b.totalVnd : feeAmount(bookedPolicy(b.ratePlan, b.ratePolicySnapshot).noShowFee, first, room) + fulfilled;
    const occupied = await this.db.booking.count({ where: { roomId: b.roomId, status: 'CHECKED_IN', id: { not: b.id } } });
    const blocked = await this.db.maintenanceBlock.count({ where: { roomId: b.roomId, startDate: { lt: b.checkOut }, endDate: { gt: b.checkIn } } });
    const physical = await this.db.physicalRoom.findUnique({ where: { id: b.roomId }, select: { sellable: true } });
    return {
      ...safe, noShowChargeVnd, extensions, roomReady: !occupied && !blocked && physical?.sellable === true && b.room.cleaningStatus === 'INSPECTED',
      activity: logs.map(log => ({ ...log, actor: log.actorId ? actorById.get(log.actorId) ?? null : null }))
    };
  }

  async frontDesk() {
    await this.expirePendingHolds();
    const today = hotelToday();
    const all = await this.db.booking.findMany({ where: { status: { in: [...ACTIVE] } }, include: bookingInclude });
    const rows = all.map((b) => this.safeBooking(b));
    return {
      date: today,
      arrivals: rows.filter((b) => b.status === 'CONFIRMED' && b.checkIn.toISOString().slice(0, 10) <= today),
      upcoming: rows.filter((b) => b.status === 'CONFIRMED' && b.checkIn.toISOString().slice(0, 10) > today),
      inHouse: rows.filter((b) => b.status === 'CHECKED_IN' && b.checkOut.toISOString().slice(0, 10) > today),
      departures: rows.filter((b) => b.status === 'CHECKED_IN' && b.checkOut.toISOString().slice(0, 10) <= today),
    };
  }

  // Notify only; the receptionist still owns the manual no-show operation.
  async notifyEligibleNoShows() {
    const today = new Date(`${hotelToday()}T00:00:00.000Z`);
    const bookings = await this.db.booking.findMany({ where: { status: 'CONFIRMED', checkIn: { lte: today } }, select: { id: true, code: true, status: true, ratePlan: true, paymentPolicySnapshot: true, totalVnd: true, checkIn: true, checkOut: true, expectedArrivalAt: true, noShowDeadlineAt: true, lateArrivalNote: true, updatedAt: true, payments: { select: { kind: true, amountVnd: true } } } });
    for (const booking of bookings) {
      const paidVnd = booking.payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
      const state = arrivalState({ ...booking, paidVnd });
      if (!state.canNoShow) continue;
      const key = `no-show:${booking.id}:${state.noShowEligibleAt.toISOString()}`;
      await this.db.$executeRaw`INSERT INTO "AdminEvent" (kind, scope, "bookingCode", audience, notification, "dedupKey")
        SELECT 'NO_SHOW_DUE', 'booking', ${booking.code}, ARRAY['ADMIN','MANAGER','RECEPTIONIST'], true, ${key} FROM "Booking" WHERE id = ${booking.id} AND status = 'CONFIRMED' AND "updatedAt" = ${booking.updatedAt} ON CONFLICT ("dedupKey") DO NOTHING`;
    }
  }

  async pagedFrontDesk(request: PageRequest, tab: string, search = '', focus = '') {
    await this.expirePendingHolds();
    const today = hotelToday();
    const date = new Date(`${today}T00:00:00.000Z`);
    const filters: Record<string, Prisma.BookingWhereInput> = {
      arrivals: { status: 'CONFIRMED', checkIn: { lte: date } },
      upcoming: { status: 'CONFIRMED', checkIn: { gt: date } },
      inHouse: { status: 'CHECKED_IN', checkOut: { gt: date } },
      departures: { status: 'CHECKED_IN', checkOut: { lte: date } },
    };
    if (!Object.prototype.hasOwnProperty.call(filters, tab)) throw new BadRequestException('Invalid front desk tab.');
    return this.db.$transaction(async tx => {
      const counts: Record<string, number> = Object.fromEntries(await Promise.all(Object.entries(filters).map(async ([key, where]) => [key, await tx.booking.count({ where })] as const)));
      const arrivals = (await tx.booking.findMany({ where: filters.arrivals, include: bookingInclude, orderBy: [{ checkIn: 'asc' }, { id: 'asc' }] })).map(b => this.safeBooking(b));
      counts.awaitingNoShow = arrivals.filter(row => row.arrival.canNoShow).length;
      const now = Date.now();
      const boundaries = arrivals.flatMap(row => [row.arrival.noShowEligibleAt, row.arrival.holdUntil, snapshot(row.paymentPolicySnapshot)?.checkInAt].map(value => value ? typeof value === 'string' ? Date.parse(value) : value.valueOf() : NaN)).filter(value => Number.isFinite(value) && value > now);
      // Only a small projection is needed for departure deadlines, global KPI and ordering.
      const departureRows = await tx.booking.findMany({
        where: filters.departures,
        select: { id: true, code: true, checkOut: true, paymentPolicySnapshot: true, guest: { select: { name: true } }, room: { select: { number: true } } },
        orderBy: [{ checkOut: 'asc' }, { id: 'asc' }],
      });
      const departures = departureRows.map(row => {
        const saved = Date.parse(snapshot(row.paymentPolicySnapshot)?.checkOutAt ?? '');
        const deadline = Number.isFinite(saved) ? saved : hotelInstant(row.checkOut, '12:00').valueOf();
        const overdue = Number.isFinite(deadline) && deadline <= now;
        if (Number.isFinite(deadline) && deadline > now) boundaries.push(deadline);
        return { ...row, deadline, overdue };
      });
      counts.overdueDepartures = departures.filter(row => row.overdue).length;
      const nextBoundaryAt = boundaries.length ? new Date(Math.min(...boundaries)).toISOString() : null;
      const needle = search.trim().toLowerCase();
      const matches = (row: { code: string; guest: { name: string; }; room: { number: string; }; }) => [row.code, row.guest.name, row.room.number].some(value => value.toLowerCase().includes(needle));
      if (tab === 'arrivals') {
        const ordered = arrivals.filter(row => matches(row) && (focus === 'today' ? row.checkIn.toISOString().slice(0, 10) === today : focus === 'no-show' ? row.arrival.canNoShow : focus === 'payment-review' ? row.arrival.expired && row.arrival.paymentReviewRequired : true)).sort((a, b) => Number(b.arrival.canNoShow) - Number(a.arrival.canNoShow) || (a.arrival.canNoShow && b.arrival.canNoShow ? a.arrival.noShowEligibleAt.valueOf() - b.arrival.noShowEligibleAt.valueOf() : 0));
        const page = await paginate(request, async () => ordered.length, async (skip, take) => ordered.slice(skip, skip + take));
        return { ...page, counts, date: today, nextBoundaryAt };
      }
      if (tab === 'departures') {
        const ordered = departures.filter(row => matches(row) && (focus === 'today' ? row.checkOut.toISOString().slice(0, 10) === today : focus === 'overdue' ? row.overdue : true)).sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.deadline - b.deadline);
        const page = await paginate(request, async () => ordered.length, async (skip, take) => {
          const ids = ordered.slice(skip, skip + take).map(row => row.id);
          const records = await tx.booking.findMany({ where: { id: { in: ids } }, include: bookingInclude });
          const byId = new Map(records.map(record => [record.id, record]));
          return ids.flatMap(id => { const record = byId.get(id); return record ? [this.safeBooking(record)] : []; });
        });
        return { ...page, counts, date: today, nextBoundaryAt };
      }
      const where: Prisma.BookingWhereInput = needle ? { AND: [filters[tab], { OR: [{ code: { contains: search.trim(), mode: 'insensitive' } }, { guest: { name: { contains: search.trim(), mode: 'insensitive' } } }, { room: { number: { contains: search.trim(), mode: 'insensitive' } } }] }] } : filters[tab];
      const page = await paginate(request, () => needle ? tx.booking.count({ where }) : Promise.resolve(counts[tab]), async (skip, take) => (await tx.booking.findMany({ where, include: bookingInclude, orderBy: [{ checkIn: 'asc' }, { id: 'asc' }], skip, take })).map(b => this.safeBooking(b)));
      return { ...page, counts, date: today, nextBoundaryAt };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  private async releasePending(tx: Prisma.TransactionClient, id: string, promoCode: string | null, status: 'EXPIRED' | 'CANCELLED') {
    if (promoCode) {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`promo-${promoCode}`}))`;
      await tx.promotion.updateMany({ where: { code: promoCode, usageCount: { gt: 0 } }, data: { usageCount: { decrement: 1 } } });
    }
    await tx.serviceOrder.updateMany({ where: { bookingId: id, status: 'REQUESTED' }, data: { status: 'CANCELLED' } });
    await tx.paymentOrder.updateMany({ where: { bookingId: id, status: 'PENDING' }, data: { status } });
  }
  async expirePendingHolds(): Promise<void> {
    const candidates = await this.db.booking.findMany({ where: { status: 'PENDING', holdExpiresAt: { lte: new Date() } }, select: { id: true }, take: 100 });
    for (const candidate of candidates) await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`folio-${candidate.id}`}))`;
      const b = await tx.booking.findUniqueOrThrow({ where: { id: candidate.id } });
      if (b.status !== 'PENDING' || !b.holdExpiresAt || b.holdExpiresAt > new Date()) return;
      await tx.booking.update({ where: { id: b.id }, data: { status: 'EXPIRED' } });
      await this.releasePending(tx, b.id, b.promoCode, 'EXPIRED');
      await tx.auditLog.create({ data: { operation: 'EXPIRE_HOLD', entity: 'Booking', entityId: b.id } });
    });
  }
  private audit(actorId: string | undefined, operation: string, entityId: string, detail?: object) {
    return this.db.auditLog.create({ data: { actorId, operation, entity: 'Booking', entityId, ...(detail ? { detail } : {}) } });
  }
}
