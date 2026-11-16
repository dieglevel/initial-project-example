import dayjs from "dayjs";

/** Clamp the stored setting to a valid day of month (default 1). */
export function normalizeCycleStartDate(value?: number | null): number {
  return Math.max(1, Math.min(31, Math.trunc(Number(value || 1))));
}

/**
 * Date-only range of the spending cycle that starts in `month` (YYYY-MM).
 * cycleStartDate = 10 → "2026-11" is 2026-11-10 .. 2026-12-09.
 * A start day beyond the month length uses the last day (31 → 28/29 in Feb).
 */
export function getCycleRangeForMonth(
  month: string,
  cycleStartDate: number,
): { start: string; end: string } {
  const day = normalizeCycleStartDate(cycleStartDate);
  const base = dayjs(`${month}-01`);
  const next = base.add(1, "month");
  const start = base.date(Math.min(day, base.daysInMonth()));
  const nextStart = next.date(Math.min(day, next.daysInMonth()));
  return {
    start: start.format("YYYY-MM-DD"),
    end: nextStart.subtract(1, "day").format("YYYY-MM-DD"),
  };
}
