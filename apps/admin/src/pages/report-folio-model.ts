export type ReportPeriod = { from: string; to: string };
export type ReportPreset = 'today' | 'last7' | 'monthToDate' | 'lastMonth';

const DAY_MS = 86_400_000;

function dateStamp(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const stamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value
    ? stamp
    : NaN;
}

function shiftDate(value: string, days: number): string {
  return new Date(dateStamp(value) + days * DAY_MS).toISOString().slice(0, 10);
}

export function reportDays(period: ReportPeriod): number {
  return (dateStamp(period.to) - dateStamp(period.from)) / DAY_MS;
}

export function validReportPeriod(period: ReportPeriod): boolean {
  const days = reportDays(period);
  return Number.isInteger(days) && days >= 1 && days <= 366;
}

export function reportPreset(preset: ReportPreset, hotelDate: string): ReportPeriod {
  const tomorrow = shiftDate(hotelDate, 1);
  const monthStart = `${hotelDate.slice(0, 7)}-01`;
  switch (preset) {
    case 'today': return { from: hotelDate, to: tomorrow };
    case 'last7': return { from: shiftDate(hotelDate, -6), to: tomorrow };
    case 'monthToDate': return { from: monthStart, to: tomorrow };
    case 'lastMonth': return { from: `${shiftDate(monthStart, -1).slice(0, 7)}-01`, to: monthStart };
  }
}

export function initialReportPeriod(requested: ReportPeriod, hotelDate: string): ReportPeriod {
  return validReportPeriod(requested) ? requested : reportPreset('monthToDate', hotelDate);
}

export function sameReportPeriod(a: ReportPeriod, b: ReportPeriod): boolean {
  return a.from === b.from && a.to === b.to;
}

export const reportMetricKeys = [
  'availableRoomNights', 'soldNights', 'roomRevenueVnd', 'cashCollectedVnd',
  'noShowChargesVnd', 'occupancyPercent', 'adrVnd', 'revparVnd',
] as const;

export type ReportMetricKey = typeof reportMetricKeys[number];
export type ReportMetrics = Record<ReportMetricKey, number>;

// A partial, malformed or wrong-period response must not look like a zero report.
export function readReportMetrics(data: Record<string, unknown> | null, period: ReportPeriod): ReportMetrics | null {
  if (!data || data.from !== period.from || data.to !== period.to) return null;
  const result = {} as ReportMetrics;
  for (const key of reportMetricKeys) {
    const value = data[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    result[key] = value;
  }
  return result;
}

// Clamp only visual geometry, never the value presented to the manager.
export function occupancyGeometry(percent: number): number {
  return Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
}
