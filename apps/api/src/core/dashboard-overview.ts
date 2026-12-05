import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { arrivalState, hotelInstant, snapshot } from './payment-policy';
import { day, hotelToday } from './util';

const DAY = 86_400_000;
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const shift = (date: string, amount: number) => dateKey(new Date(day(date).valueOf() + amount * DAY));
const netPaid = (payments: { kind: string; amountVnd: number; }[]) => payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);

export async function operationalOverview(db: PrismaService, role: string, now = new Date()) {
  if (!['ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING'].includes(role)) throw new ForbiddenException('Insufficient role permissions.');
  const date = hotelToday(now);
  const today = day(date);
  const tomorrow = day(shift(date, 1));
  const forecastEnd = day(shift(date, 7));
  const financeAllowed = role === 'ADMIN' || role === 'MANAGER';
  return db.$transaction(async tx => {
    const rooms = await tx.physicalRoom.findMany({ select: { id: true, number: true, floor: true, cleaningStatus: true, sellable: true }, orderBy: [{ floor: 'asc' }, { number: 'asc' }] });
    const housekeeping = {
      dirty: rooms.filter(r => r.cleaningStatus === 'DIRTY').length,
      clean: rooms.filter(r => r.cleaningStatus === 'CLEAN').length,
      inspected: rooms.filter(r => r.cleaningStatus === 'INSPECTED').length,
      rooms: rooms.map(({ number, floor, cleaningStatus }) => ({ number, floor, cleaningStatus })),
    };
    const boundaries = [hotelInstant(tomorrow, '00:00').valueOf()];
    const base = { date, generatedAt: now.toISOString(), dirtyRooms: housekeeping.dirty, housekeeping };
    // Do not fetch booking details or financial aggregates for housekeeping.
    if (role === 'HOUSEKEEPING') return { ...base, nextBoundaryAt: new Date(boundaries[0]).toISOString() };
    const [bookings, blocks, totalBookings] = await Promise.all([
      tx.booking.findMany({ where: { OR: [{ status: 'CHECKED_IN' }, { status: 'CONFIRMED', checkIn: { lt: forecastEnd } }, { status: 'PENDING', holdExpiresAt: { gt: now } }] }, select: { code: true, roomId: true, status: true, checkIn: true, checkOut: true, ratePlan: true, totalVnd: true, paymentPolicySnapshot: true, noShowDeadlineAt: true, expectedArrivalAt: true, lateArrivalNote: true, holdExpiresAt: true, room: { select: { number: true } }, payments: { select: { kind: true, amountVnd: true } } } }),
      tx.maintenanceBlock.findMany({ where: { startDate: { lt: tomorrow }, endDate: { gt: today } }, select: { roomId: true } }),
      tx.booking.count(),
    ]);
    const arriving = bookings.filter(b => b.status === 'CONFIRMED' && dateKey(b.checkIn) === date);
    const leaving = bookings.filter(b => b.status === 'CHECKED_IN' && dateKey(b.checkOut) === date);
    const checkOutDeadline = (b: typeof bookings[number]) => {
      const saved = Date.parse(snapshot(b.paymentPolicySnapshot)?.checkOutAt ?? '');
      return Number.isFinite(saved) ? saved : hotelInstant(b.checkOut, '12:00').valueOf();
    };
    let noShow = 0, overdue = 0, paymentReview = 0;
    for (const b of bookings) {
      if (b.status === 'CONFIRMED' && b.checkIn <= today) {
        const a = arrivalState({ ...b, paidVnd: netPaid(b.payments) }, now);
        if (a.canNoShow) noShow++;
        if (a.expired && a.paymentReviewRequired) paymentReview++;
        boundaries.push(a.noShowEligibleAt.valueOf(), a.holdUntil.valueOf());
      }
      if (b.status === 'CHECKED_IN' && b.checkOut <= today) {
        const deadline = checkOutDeadline(b);
        if (deadline <= now.valueOf()) overdue++;
        boundaries.push(deadline);
      }
      if (b.status === 'PENDING' && b.holdExpiresAt) boundaries.push(b.holdExpiresAt.valueOf());
    }
    const occupied = new Set(bookings.filter(b => b.status === 'CHECKED_IN').map(b => b.roomId));
    const reserved = new Set(bookings.filter(b => ['CONFIRMED', 'PENDING'].includes(b.status) && b.checkIn < tomorrow && b.checkOut > today).map(b => b.roomId));
    const blocked = new Set(blocks.map(b => b.roomId));
    const inventory = { occupied: 0, reserved: 0, blocked: 0, vacant: 0, occupiedSellable: 0, sellable: rooms.filter(r => r.sellable).length };
    for (const r of rooms) {
      if (occupied.has(r.id)) { inventory.occupied++; if (r.sellable) inventory.occupiedSellable++; }
      else if (!r.sellable || blocked.has(r.id)) inventory.blocked++;
      else if (reserved.has(r.id)) inventory.reserved++;
      else inventory.vacant++;
    }
    const agenda = [...arriving.map(b => ({ code: b.code, room: b.room.number, kind: 'arrival' as const, at: snapshot(b.paymentPolicySnapshot)?.checkInAt ?? hotelInstant(b.checkIn, '14:00').toISOString() })), ...leaving.map(b => ({ code: b.code, room: b.room.number, kind: 'departure' as const, at: new Date(checkOutDeadline(b)).toISOString() }))].sort((a, b) => a.at.localeCompare(b.at));
    const forecast = Array.from({ length: 7 }, (_, i) => {
      const d = shift(date, i);
      return { date: d, arrivals: bookings.filter(b => b.status === 'CONFIRMED' && dateKey(b.checkIn) === d).length, departures: bookings.filter(b => ['CONFIRMED', 'CHECKED_IN'].includes(b.status) && dateKey(b.checkOut) === d).length };
    });
    const operations = { ...base, sellableRooms: inventory.sellable, totalBookings, arrivals: arriving.length, departures: leaving.length, inventory, agenda, forecast, attention: { noShow, overdue, paymentReview, pending: bookings.filter(b => b.status === 'PENDING').length }, nextBoundaryAt: new Date(Math.min(...boundaries.filter(b => Number.isFinite(b) && b > now.valueOf()))).toISOString() };
    if (!financeAllowed) return operations;
    const start = hotelInstant(day(shift(date, -29)), '00:00');
    const end = hotelInstant(tomorrow, '00:00');
    const [payments, balances, refundReview] = await Promise.all([
      tx.paymentTransaction.findMany({ where: { createdAt: { gte: start, lt: end } }, select: { kind: true, method: true, amountVnd: true, createdAt: true } }),
      tx.$queryRaw<{ inHouse: bigint; other: bigint; }[]>`WITH paid AS (SELECT "bookingId", SUM(CASE WHEN kind = 'PAYMENT' THEN "amountVnd" ELSE -"amountVnd" END)::bigint AS net FROM "PaymentTransaction" GROUP BY "bookingId"), balances AS (SELECT b.status, GREATEST(0, (CASE WHEN b.status IN ('CANCELLED','NO_SHOW','EXPIRED') THEN b."cancelFeeVnd" ELSE b."totalVnd" END)::bigint - COALESCE(p.net,0)) AS balance FROM "Booking" b LEFT JOIN paid p ON p."bookingId"=b.id WHERE b.status <> 'PENDING') SELECT COALESCE(SUM(balance) FILTER (WHERE status='CHECKED_IN'),0)::bigint AS "inHouse", COALESCE(SUM(balance) FILTER (WHERE status<>'CHECKED_IN'),0)::bigint AS other FROM balances`,
      tx.onlineRefundRequest.count({ where: { status: { in: ['PROCESSING', 'REVIEW_REQUIRED'] } } }),
    ]);
    const daily = Array.from({ length: 30 }, (_, i) => ({ date: shift(date, i - 29), collected: 0, refunded: 0, methods: { CASH: 0, BANK_TRANSFER: 0, VNPAY: 0, MOCK: 0 } }));
    const byDate = new Map(daily.map(d => [d.date, d]));
    for (const p of payments) {
      const bucket = byDate.get(hotelToday(p.createdAt));
      if (!bucket) continue;
      if (p.kind === 'PAYMENT') { bucket.collected += p.amountVnd; bucket.methods[p.method] += p.amountVnd; }
      else bucket.refunded += p.amountVnd;
    }
    return { ...operations, finance: { daily, inHouseBalance: Number(balances[0]?.inHouse ?? 0), otherBalance: Number(balances[0]?.other ?? 0), refundReview } };
  }, { isolationLevel: 'RepeatableRead' });
}
