export const POLICY_VERSION = '1.2';
// Keep VNPAYQR readable for orders created before the channel was retired.
export type PaymentChannel = 'VNPAYQR' | 'VNBANK' | 'INTCARD';
export const BOOKABLE_PAYMENT_CHANNELS = ['VNBANK', 'INTCARD'] as const;
export function isBookablePaymentChannel(value: unknown): value is typeof BOOKABLE_PAYMENT_CHANNELS[number] {
  return BOOKABLE_PAYMENT_CHANNELS.some(channel => channel === value);
}
export type PaymentPolicySnapshot = {
  version: string;
  locale: 'en' | 'vi';
  firstNightAmountVnd: number;
  requiredDepositVnd: number;
  payNowVnd: number;
  cancellationDeadlineAt: string | null;
  checkInAt: string;
  checkOutAt: string;
  balanceDue: 'CHECK_IN' | 'CHECK_OUT';
  roomNightCumulativeVnd?: number[];
};
export function netFirstNight(lines: { amountVnd: number }[], discount: number) {
  const total = lines.reduce((sum, line) => sum + line.amountVnd, 0);
  if (!total) return 0;
  const first = lines[0]?.amountVnd ?? 0;
  // Cumulative allocation makes rounding deterministic and conserves total discount.
  return Math.max(0, first - Number((BigInt(discount) * BigInt(first) * 2n + BigInt(total)) / (BigInt(total) * 2n)));
}
export function hotelInstant(date: Date, time: string) {
  return new Date(`${date.toISOString().slice(0, 10)}T${time}:00+07:00`);
}
export function noShowDeadline(checkIn: Date, checkOut: Date) {
  return new Date(Math.min(checkIn.valueOf() + 86_400_000, checkOut.valueOf()));
}
export function paymentPolicy(input: { lines: { amountVnd: number }[]; discount: number; total: number; rate: string; choice?: string; locale?: 'en' | 'vi'; checkIn: Date; checkOut: Date; checkInTime: string; checkOutTime: string; freeHours: number | null }): PaymentPolicySnapshot {
  const cumulative = netRoomNightTotals(input.lines, input.discount);
  const first = cumulative[0] ?? 0;
  const deposit = input.rate === 'NON_REFUNDABLE' ? input.total : first;
  const checkIn = hotelInstant(input.checkIn, input.checkInTime);
  return {
    version: POLICY_VERSION, locale: input.locale ?? 'en', firstNightAmountVnd: first, requiredDepositVnd: deposit, roomNightCumulativeVnd: cumulative,
    payNowVnd: input.choice === 'FULL' ? input.total : deposit,
    cancellationDeadlineAt: input.freeHours === null ? null : new Date(checkIn.valueOf() - input.freeHours * 3600_000).toISOString(),
    checkInAt: checkIn.toISOString(), checkOutAt: hotelInstant(input.checkOut, input.checkOutTime).toISOString(), balanceDue: input.rate === 'NON_REFUNDABLE' ? 'CHECK_IN' : 'CHECK_OUT'
  };
}
export function snapshot(value: unknown): PaymentPolicySnapshot | null {
  if (!value || typeof value !== 'object' || !('version' in value) || !['1.0', '1.1', POLICY_VERSION].includes(String(value.version))) return null;
  return value as PaymentPolicySnapshot;
}

// Preserve accepted terms: legacy snapshots require full settlement at arrival.
// New Flexible bookings require only the agreed deposit at arrival.
export function checkInRequiredVnd(policy: PaymentPolicySnapshot | null, totalVnd: number): number {
  if (!policy) return 0;
  return policy.balanceDue === 'CHECK_OUT'
    ? Math.min(totalVnd, policy.requiredDepositVnd)
    : totalVnd;
}

// Allocate room-only discount cumulatively so each threshold includes all earlier nights.
export function netRoomNightTotals(lines: { amountVnd: number }[], discount: number): number[] {
  const total = lines.reduce((sum, line) => sum + line.amountVnd, 0);
  let running = 0;
  return lines.map(line => {
    running += line.amountVnd;
    if (!total) return 0;
    const allocated = Number((BigInt(discount) * BigInt(running) * 2n + BigInt(total)) / (BigInt(total) * 2n));
    return Math.max(0, running - allocated);
  });
}

// Exclusive upper bound for an agreed late arrival. An initial night is guaranteed;
// further complete room nights require cleared net receipts. Extras do not buy nights.
// A contacted guest is never automatically marked no-show; staff review remains necessary.
export function lateArrivalLimit(input: {
  ratePlan: string;
  paymentPolicySnapshot: unknown;
  checkIn: Date;
  checkOut: Date;
  totalVnd: number;
  paidVnd: number;
}): Date {
  const policy = snapshot(input.paymentPolicySnapshot);
  const start = policy ? new Date(policy.checkInAt) : hotelInstant(input.checkIn, '14:00');
  const end = policy ? new Date(policy.checkOutAt) : hotelInstant(input.checkOut, '12:00');
  // Preserve the conditions accepted by legacy bookings and v1.0 bookings.
  if (!policy || policy.version === '1.0') return end;
  if (input.ratePlan === 'NON_REFUNDABLE') return input.paidVnd >= input.totalVnd ? end : noShowDeadline(start, end);
  if (input.paidVnd >= input.totalVnd) return end;
  const thresholds = policy.roomNightCumulativeVnd ?? [];
  const covered = thresholds.filter(amount => Number.isSafeInteger(amount) && amount >= 0 && amount <= Math.max(0, input.paidVnd)).length;
  if (thresholds.length > 0 && covered === thresholds.length) return end;
  return new Date(Math.min(start.valueOf() + Math.max(1, covered) * 86_400_000, end.valueOf()));
}

export function effectiveNoShowDeadline(base: Date, expected: Date | null): Date {
  return new Date(Math.max(base.valueOf(), expected?.valueOf() ?? base.valueOf()));
}
