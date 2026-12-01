export const POLICY_VERSION = '1.3';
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
  paymentChoice?: 'DEPOSIT' | 'FULL';
  initialTotalVnd?: number;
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
    version: POLICY_VERSION, paymentChoice: input.rate === 'NON_REFUNDABLE' || input.choice === 'FULL' || deposit === input.total ? 'FULL' : 'DEPOSIT', initialTotalVnd: input.total, locale: input.locale ?? 'en', firstNightAmountVnd: first, requiredDepositVnd: deposit, roomNightCumulativeVnd: cumulative,
    payNowVnd: input.choice === 'FULL' ? input.total : deposit,
    cancellationDeadlineAt: input.freeHours === null ? null : new Date(checkIn.valueOf() - input.freeHours * 3600_000).toISOString(),
    checkInAt: checkIn.toISOString(), checkOutAt: hotelInstant(input.checkOut, input.checkOutTime).toISOString(), balanceDue: input.rate === 'NON_REFUNDABLE' ? 'CHECK_IN' : 'CHECK_OUT'
  };
}
export function snapshot(value: unknown): PaymentPolicySnapshot | null {
  if (!value || typeof value !== 'object' || !('version' in value) || !['1.0', '1.1', '1.2', POLICY_VERSION].includes(String(value.version))) return null;
  return value as PaymentPolicySnapshot;
}

// Preserve accepted terms: legacy snapshots require full settlement at arrival.
// New Flexible bookings require only the agreed deposit at arrival.
export function checkInRequiredVnd(policy: PaymentPolicySnapshot | null, totalVnd: number): number {
  if (!policy) return 0;
  if (isHoldPolicy(policy)) return modernArrivalRequired(policy!, totalVnd);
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

// New reservations support only the initial first-night deposit or full room coverage.
// Legacy snapshots retain their original cumulative-night arrival conditions.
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
  if (isHoldPolicy(policy)) {
    const full = input.ratePlan === 'NON_REFUNDABLE' || policy!.paymentChoice === 'FULL';
    return full ? end : noShowDeadline(start, end);
  }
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

// New terms are isolated from previously accepted terms. Never infer them from the rate plan alone.
export function isHoldPolicy(policy: PaymentPolicySnapshot | null): boolean {
  return policy?.version === '1.3';
}
export type ArrivalInput = Parameters<typeof lateArrivalLimit>[0] & {
  status: string; noShowDeadlineAt?: Date | null; expectedArrivalAt?: Date | null; lateArrivalNote?: string | null;
};
export function arrivalState(input: ArrivalInput, now = new Date()) {
  const policy = snapshot(input.paymentPolicySnapshot);
  const modern = isHoldPolicy(policy);
  const start = policy ? new Date(policy.checkInAt) : hotelInstant(input.checkIn, '14:00');
  const end = policy ? new Date(policy.checkOutAt) : hotelInstant(input.checkOut, '12:00');
  const hold = lateArrivalLimit(input);
  const deadline = modern ? hold : effectiveNoShowDeadline(input.noShowDeadlineAt ?? noShowDeadline(start, end), input.expectedArrivalAt ?? null);
  const required = modern ? modernArrivalRequired(policy!, input.totalVnd) : checkInRequiredVnd(policy, input.totalVnd);
  const paymentReviewRequired = modern && input.paidVnd < required;
  const confirmed = input.status === 'CONFIRMED';
  const eligible = confirmed && now >= deadline;
  // Legacy contacted guests may still arrive within their originally accepted coverage.
  const expired = confirmed && (modern ? eligible : Boolean(input.noShowDeadlineAt && now >= input.noShowDeadlineAt && !input.expectedArrivalAt && !input.lateArrivalNote || (input.expectedArrivalAt || input.lateArrivalNote) && now >= hold || now >= end));
  return {
    modern, holdUntil: hold, noShowEligibleAt: deadline, expired, paymentReviewRequired,
    canNoShow: eligible && !paymentReviewRequired,
    canCheckIn: confirmed && !expired && now >= start && now < end && now < hold && input.paidVnd >= required,
    canCancel: ['PENDING', 'CONFIRMED'].includes(input.status) && (!modern || now < start),
    requiredVnd: required, overdueMs: eligible ? now.valueOf() - deadline.valueOf() : 0
  };
}
export function guaranteedRoomCharge(input: ArrivalInput & { roomTotalVnd: number; discountVnd: number }) {
  const policy = snapshot(input.paymentPolicySnapshot);
  const room = Math.max(0, input.roomTotalVnd - input.discountVnd);
  const full = input.ratePlan === 'NON_REFUNDABLE' || policy?.paymentChoice === 'FULL';
  return Math.min(room, Math.max(0, input.paidVnd), full ? room : policy?.firstNightAmountVnd ?? 0);
}

function modernArrivalRequired(policy: PaymentPolicySnapshot, totalVnd: number): number {
  // Full-payment guests must have paid the agreed total, including booked extras.
  // Legitimate cancellations of extras may lower the current obligation.
  return Math.max(0, Math.min(totalVnd, policy.paymentChoice === 'FULL' ? policy.payNowVnd : policy.firstNightAmountVnd));
}
