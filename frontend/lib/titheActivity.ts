/** Tithe-based activity for finance reports (not account login isActive). */
export type TitheActivityStatus = 'ACTIVE' | 'INACTIVE' | 'UNKNOWN';

const ACTIVE_THRESHOLD = 0.5;
const DAYS_PER_YEAR = 365.25;

/** Days covered by an inclusive from/to date range (YYYY-MM-DD). */
export function daysInDateRange(from: string | null | undefined, to: string | null | undefined): number | null {
  if (!from && !to) return null;
  const start = new Date(from || to!);
  const end = new Date(to || from!);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.max(1, Math.round((endUtc - startUtc) / 86400000) + 1);
}

/** Days between earliest and latest ISO dates (inclusive). */
export function daysBetweenIsoDates(dates: Array<string | null | undefined>): number | null {
  let min = Infinity;
  let max = -Infinity;
  for (const d of dates) {
    if (!d) continue;
    const t = new Date(d).getTime();
    if (!Number.isFinite(t)) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return Math.max(1, Math.round((max - min) / 86400000) + 1);
}

/**
 * Prorate expected yearly tithe to the report period.
 * Falls back to one full year when the period length is unknown.
 */
export function expectedTitheForPeriod(
  yearlyUsd: number,
  periodDays: number | null | undefined
): number {
  const yearly = Number(yearlyUsd) || 0;
  if (!(yearly > 0)) return 0;
  const days = periodDays != null && periodDays > 0 ? periodDays : DAYS_PER_YEAR;
  return yearly * (days / DAYS_PER_YEAR);
}

/**
 * Active when tithe paid is at least 50% of expected for the period.
 * Zero (or missing) tithe is always Inactive so unpaid roster rows show clearly.
 */
export function titheActivityStatus(
  tithePaidUsd: number,
  expectedForPeriodUsd: number
): TitheActivityStatus {
  if (!(Number(tithePaidUsd) > 0)) return 'INACTIVE';
  if (!(expectedForPeriodUsd > 0)) return 'UNKNOWN';
  return Number(tithePaidUsd) >= expectedForPeriodUsd * ACTIVE_THRESHOLD ? 'ACTIVE' : 'INACTIVE';
}

export function titheActivityLabel(status: TitheActivityStatus): string {
  if (status === 'ACTIVE') return 'Active';
  if (status === 'INACTIVE') return 'Inactive';
  return '—';
}
