import { EmailContent, EmailRow } from './email-template';
import { snapshot, isHoldPolicy, lateArrivalLimit } from './payment-policy';
import { bookedPolicy } from './pricing-rules';
import { bookingLookupToken, sha } from './util';

export const money = (value: number) => `${new Intl.NumberFormat('en-US').format(value)} VND`;
const date = (value: Date) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(value);
const hotelDate = (value: string | Date) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));
const methods: Record<string, string> = { VNPAY: 'VNPAY', CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', MOCK: 'Test payment' };
const method = (value: string) => methods[value] ?? value;
const fee = (rule: string) => rule === 'GUARANTEED_NIGHTS' ? 'Charge for guaranteed room nights' : rule === 'FULL' ? 'Full applicable booking charge' : rule === 'FIRST_NIGHT' ? 'Up to the first night’s charge' : rule === 'NONE' ? 'No fee' : 'See your booking conditions';

type Ledger = { kind: string; method: string; amountVnd: number; createdAt: Date; reference: string | null };
type GuestBooking = {
  code: string; status: string; guest: { name: string; email: string; phone: string | null };
  paymentOrder: { provider: string; status: string; transactionRef: string | null } | null;
  payments: Ledger[]; totalVnd: number; cancelFeeVnd: number;
};
type ConfirmedBooking = GuestBooking & {
  clientRequestId: string; lookupTokenHash: string; checkIn: Date; checkOut: Date; adults: number; children: number;
  roomType: { nameEn: string }; ratePlan: 'FLEXIBLE' | 'NON_REFUNDABLE'; ratePolicySnapshot: unknown; paymentPolicySnapshot: unknown;
  roomTotalVnd: number; discountVnd: number; extraTotalVnd: number;
  adjustments: { amountVnd: number }[];
  services: { quantity: number; status: string; totalVnd: number; service: { name: string } }[];
};
export function reservationUrl(): string {
  const url = new URL(process.env.CUSTOMER_RESET_URL ?? '');
  const local = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
  if ((!local && url.protocol !== 'https:') || url.username || url.password) throw new Error('Invalid customer website URL.');
  return new URL('/reservations', url.origin).toString();
}
export function bookingEmail(b: ConfirmedBooking): EmailContent {
  const paid = b.payments.reduce((sum, p) => sum + (p.kind === 'PAYMENT' ? p.amountVnd : -p.amountVnd), 0);
  const balance = Math.max(0, b.totalVnd - paid);
  const status = paid <= 0 ? 'Payment due' : balance > 0 ? 'Partially paid' : 'Paid in full';
  const policy = snapshot(b.paymentPolicySnapshot);
  const rate = bookedPolicy(b.ratePlan, b.ratePolicySnapshot);
  const key = bookingLookupToken(b.code, b.clientRequestId);
  if (sha(key) !== b.lookupTokenHash) throw new Error('Booking lookup key no longer matches.');
  const paymentMethods = [...new Set(b.payments.filter(p => p.kind === 'PAYMENT').map(p => method(p.method)))];
  const priceRows: EmailRow[] = [['Room charges', money(b.roomTotalVnd)], ['Promotion discount', money(b.discountVnd)], ['Extra services', money(b.extraTotalVnd)]];
  const adjustment = b.adjustments.reduce((sum, a) => sum + a.amountVnd, 0);
  if (adjustment) priceRows.push(['Adjustments', money(adjustment)]);
  priceRows.push(['Total reservation', money(b.totalVnd)]);
  const services = b.services.filter(s => s.status !== 'CANCELLED');
  const policyRows: EmailRow[] = [
    ['Free cancellation', policy?.cancellationDeadlineAt ? `Until ${hotelDate(policy.cancellationDeadlineAt)} (hotel time)` : rate.freeCancellationHours === null ? 'Not available under this rate' : `At least ${rate.freeCancellationHours} hours before check-in`],
    ['Late cancellation', fee(rate.lateFee)], ['No-show', isHoldPolicy(policy) ? (policy?.paymentChoice === 'FULL' ? 'Paid room charge retained; eligible service refunds reviewed separately' : 'First-night room deposit retained') : fee(rate.noShowFee)],
    ...(isHoldPolicy(policy) ? [['Room held until', hotelDate(lateArrivalLimit({ ...b, paidVnd: paid }))] as const, ['Online cancellation', 'Closes at scheduled check-in'] as const, ['Late arrival', 'Contact reception before the guaranteed room hold expires.'] as const] : [['Late arrival', 'Contact the hotel in advance to arrange your arrival under the booked conditions.'] as const]),
  ];
  return {
    subject: `Your reservation is confirmed · ${b.code}`, kicker: 'RESERVATION CONFIRMED', title: 'Your stay awaits.', greeting: `Dear ${b.guest.name},`,
    body: 'Thank you for choosing Dylan Grand Hotel. Your reservation is confirmed. We look forward to welcoming you.', footer: 'Reservations · Dylan Grand Hotel',
    amount: { label: status, value: money(Math.max(0, paid)), rows: [['Net payments received', money(paid)], ['Total reservation', money(b.totalVnd)], [policy?.balanceDue === 'CHECK_OUT' ? 'Balance due at check-out' : 'Balance due at check-in', money(balance)], ['Payment method', paymentMethods.join(', ') || 'Not yet paid']] },
    sections: [
      { title: 'Your reservation', rows: [['Booking reference', b.code], ['Status', 'Confirmed'], ['Guest', b.guest.name], ['Email', b.guest.email], ...(b.guest.phone ? [['Phone', b.guest.phone] as const] : []), ['Room', b.roomType.nameEn], ['Rooms', '1'], ['Guests', `${b.adults} adult(s), ${b.children} child(ren)`], ['Nights', String(Math.round((b.checkOut.valueOf() - b.checkIn.valueOf()) / 86400000))], ['Check-in', policy ? hotelDate(policy.checkInAt) : date(b.checkIn)], ['Check-out', policy ? hotelDate(policy.checkOutAt) : date(b.checkOut)], ['Rate plan', b.ratePlan === 'FLEXIBLE' ? 'Flexible' : 'Non-refundable']] },
      { title: 'Price breakdown', rows: priceRows },
      ...(services.length ? [{ title: 'Your experiences', rows: services.map(s => [`${s.service.name} × ${s.quantity}`, money(s.totalVnd)] as const) }] : []),
      { title: 'Booking conditions', rows: policyRows },
      { title: 'Private reservation lookup', rows: [['Booking reference', b.code], ['Private lookup key', key]] },
    ], action: { label: 'View reservation', url: reservationUrl() }, note: 'All times shown are hotel local time. Keep your private lookup key confidential. Please review your reservation for the latest balance and conditions.',
  };
}
export function refundEmail(b: GuestBooking, refund: Ledger & { id: string }): EmailContent {
  const ledger = b.payments.filter(p => p.createdAt <= refund.createdAt);
  const received = ledger.filter(p => p.kind === 'PAYMENT').reduce((n, p) => n + p.amountVnd, 0);
  const refunded = ledger.filter(p => p.kind === 'REFUND').reduce((n, p) => n + p.amountVnd, 0);
  const details: EmailRow[] = [['Booking reference', b.code], ['Refund reference', refund.reference || refund.id], ['Refund method', method(refund.method)], ['Processed at', `${hotelDate(refund.createdAt)} (hotel time)`]];
  if (refund.method === 'VNPAY' && b.paymentOrder?.transactionRef) details.push(['Original payment reference', b.paymentOrder.transactionRef]);
  return {
    subject: `Refund completed · ${b.code}`, kicker: 'REFUND COMPLETED', title: 'Your refund is complete.', greeting: `Dear ${b.guest.name},`,
    body: 'Your refund has been processed successfully for the reservation below.', footer: 'Reservations · Dylan Grand Hotel',
    amount: { label: 'Refund amount', value: money(refund.amountVnd), rows: [['Payments received by processing time', money(received)], ['Total refunds by processing time', money(refunded)], ['Net payments retained', money(received - refunded)]] },
    sections: [{ title: 'Refund details', rows: details }, ...(b.status === 'CANCELLED' || b.status === 'NO_SHOW' ? [{ title: 'Booking charges', rows: [['Booking status', b.status === 'NO_SHOW' ? 'No-show' : 'Cancelled'], ['Applicable retained charge', money(b.cancelFeeVnd)]] as EmailRow[] }] : [])],
    action: { label: 'View reservation', url: reservationUrl() },
    note: refund.method === 'VNPAY' ? 'The payment provider has confirmed the refund. The time it takes to appear in your account depends on your bank or payment provider.' : 'Please keep this confirmation for your records.',
  };
}
