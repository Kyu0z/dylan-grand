import { tool } from 'ai';
import { z } from 'zod';
import { HotelService } from '../../core/hotel.service';
import { BookingService } from '../../core/booking.service';
import { FinanceService } from '../../core/finance.service';
import { nights } from '../../core/util';
const stay = z.object({
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20),
});
const quote = stay.extend({
  roomTypeCode: z.string().regex(/^[a-z0-9-]{2,40}$/),
  ratePlan: z.enum(['FLEXIBLE', 'NON_REFUNDABLE']),
  extras: z.array(z.object({
    serviceCode: z.string().regex(/^[A-Z0-9_-]{3,40}$/),
    quantity: z.number().int().min(1).max(30),
  })).max(5).optional(),
});
export function conciergeTools(hotel: HotelService, bookings: BookingService, finance: FinanceService, signal: AbortSignal) {
  // Only published, public data. No auth tokens, customer IDs, private bookings or mutation tools.
  let calls = 0;
  const run = async <T>(fn: () => Promise<T>) => {
    if (signal.aborted || ++calls > 6)
      return { kind: 'error' as const, code: 'LIMIT' };
    try {
      return await fn();
    }
    catch {
      return { kind: 'error' as const, code: 'UNAVAILABLE_OR_INVALID' };
    }
  };
  return {
    hotelInformation: tool({
      description: 'Public hotel contact information and scheduled arrival/departure times.',
      inputSchema: z.object({}),
      execute: () => run(async () => {
        const h = await hotel.hotel();
        return { kind: 'hotel' as const, nameEn: h.nameEn, nameVi: h.nameVi, address: h.address, email: h.email, phone: h.phone, checkInTime: h.checkInTime, checkOutTime: h.checkOutTime };
      }),
    }),
    roomCatalog: tool({
      description: 'Published room categories, occupancy, amenities, base price and images. Base prices are not quotes.',
      inputSchema: z.object({}),
      execute: () => run(async () => ({
        kind: 'rooms' as const,
        items: (await hotel.roomTypes(true)).slice(0, 12).map(r => ({
          code: r.code, nameEn: r.nameEn, nameVi: r.nameVi, maxGuests: r.maxGuests,
          sizeSqm: r.sizeSqm, baseRateVnd: r.baseRateVnd, bedsEn: r.bedsEn, bedsVi: r.bedsVi,
          amenities: r.amenities.slice(0, 12).map(a => a.slice(0, 100)), imageUrl: r.imageUrls[0] ?? null,
        })),
      })),
    }),
    searchAvailability: tool({
      description: 'Check actual availability for a specific date range and occupancy. Returns flexible room-only totals, not a reservation.',
      inputSchema: stay,
      execute: input => run(async () => {
        nights(input.checkIn, input.checkOut);
        const data = await hotel.availability(input);
        return { kind: 'availability' as const, ...input, roomTypes: data.roomTypes.slice(0, 12) };
      }),
    }),
    getBookingQuote: tool({
      description: 'Get actual quote for a published room, dates, occupants, rate plan and optional services. Does not reserve a room. Do not guess service codes.',
      inputSchema: quote,
      execute: input => run(async () => {
        nights(input.checkIn, input.checkOut);
        const q = await bookings.quoteBooking(input);
        return {
          kind: 'quote' as const, ...input, nights: q.nights, availableRooms: q.availableRooms,
          totalVnd: q.totalVnd, roomTotalVnd: q.roomTotalVnd, extraTotalVnd: q.extraTotalVnd,
          rateLines: q.rateLines.map(({ date, amountVnd }) => ({ date, amountVnd })),
          payNowVnd: q.paymentPolicy.payNowVnd,
        };
      }),
    }),
    extraServices: tool({
      description: 'List active extra services and price per unit. Never imply a service is included in a room price.',
      inputSchema: z.object({}),
      execute: () => run(async () => ({
        kind: 'services' as const,
        items: (await finance.services()).filter(s => s.isActive).slice(0, 12).map(s => ({
          code: s.code, name: s.name, nameVi: s.nameVi, unit: s.unit, unitVi: s.unitVi,
          priceVnd: s.priceVnd, imageUrl: s.imageUrl,
        })),
      })),
    }),
    ratePlans: tool({
      description: 'Read active rate plans and general cancellation rules; never use them as an individual refund quote.',
      inputSchema: z.object({}),
      execute: () => run(async () => ({ kind: 'plans' as const, items: (await hotel.ratePlans()).filter(p => p.active) })),
    }),
  };
}
