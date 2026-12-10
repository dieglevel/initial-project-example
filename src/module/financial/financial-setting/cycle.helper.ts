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

// ---------------------------------------------------------------------------
// Spending cycles (financial-cycle table)
//
// A cycle is labelled by a month "YYYY-MM". Its start is the stored start for
// that month; a month without one is inferred from the nearest stored cycle
// (previous first, else next) keeping its day of month — e.g. Nov stored on
// 30/11 → Dec inferred 30/12. No stored cycle at all → the 1st of the month.
// A cycle ends the day before the NEXT cycle starts: no gaps, no overlaps.
// ---------------------------------------------------------------------------

/** Stored starts: month -> startDate ("YYYY-MM" -> "YYYY-MM-DD") */
export type CycleStarts = ReadonlyMap<string, string>;

export function addMonths(month: string, n: number): string {
  return dayjs(`${month}-01`).add(n, "month").format("YYYY-MM");
}

function monthDiff(from: string, to: string): number {
  return dayjs(`${to}-01`).diff(dayjs(`${from}-01`), "month");
}

export function resolveCycleStart(month: string, starts: CycleStarts): string {
  const own = starts.get(month);
  if (own) return own;

  let prev: string | undefined;
  let next: string | undefined;
  for (const m of starts.keys()) {
    if (m < month && (!prev || m > prev)) prev = m;
    if (m > month && (!next || m < next)) next = m;
  }
  const anchor = prev ?? next;
  if (!anchor) return `${month}-01`;

  // Shift from the anchor itself so a day like 31 is clamped per month only
  // (Jan 31 → Feb 28 → Mar 31), never drifting.
  return dayjs(starts.get(anchor))
    .add(monthDiff(anchor, month), "month")
    .format("YYYY-MM-DD");
}

export function resolveCycleRange(
  month: string,
  starts: CycleStarts,
): { start: string; end: string } {
  const start = resolveCycleStart(month, starts);
  const nextStart = resolveCycleStart(addMonths(month, 1), starts);
  return {
    start,
    end: dayjs(nextStart).subtract(1, "day").format("YYYY-MM-DD"),
  };
}

/**
 * Month label of the cycle containing `date` (YYYY-MM-DD).
 * Every start of cycle M lies within months M-1 .. M+1, so checking
 * M+1 down to M-2 around the date's calendar month is enough.
 */
export function findCycleMonth(date: string, starts: CycleStarts): string {
  const calendarMonth = date.slice(0, 7);
  for (let n = 1; n >= -2; n--) {
    const month = addMonths(calendarMonth, n);
    if (resolveCycleStart(month, starts) <= date) return month;
  }
  return addMonths(calendarMonth, -2);
}

/**
 * First month in [fromMonth .. toMonth] whose cycle does not start strictly
 * after the previous one, or null when starts are increasing.
 */
export function findNonIncreasingCycle(
  starts: CycleStarts,
  fromMonth: string,
  toMonth: string,
): string | null {
  let prevStart = resolveCycleStart(fromMonth, starts);
  for (let m = addMonths(fromMonth, 1); m <= toMonth; m = addMonths(m, 1)) {
    const start = resolveCycleStart(m, starts);
    if (start <= prevStart) return m;
    prevStart = start;
  }
  return null;
}

/** Default start for a fixed day of month (used only by salary detection). */
function defaultCycleStart(month: string, cycleStartDate: number) {
  return getCycleRangeForMonth(month, cycleStartDate).start;
}

/**
 * Bounds of the "detection window" of cycle `month`: halfway between the
 * default starts of the neighbouring cycles. Consecutive windows partition
 * the timeline, so anything detected in them is strictly increasing.
 */
function detectionWindow(month: string, cycleStartDate: number) {
  const mid = (a: string, b: string) =>
    dayjs(a)
      .add(Math.floor(dayjs(b).diff(dayjs(a), "day") / 2), "day")
      .format("YYYY-MM-DD");
  const prev = defaultCycleStart(addMonths(month, -1), cycleStartDate);
  const cur = defaultCycleStart(month, cycleStartDate);
  const next = defaultCycleStart(addMonths(month, 1), cycleStartDate);
  return { from: mid(prev, cur), to: mid(cur, next) }; // [from, to)
}

export interface IncomeCandidate {
  date: string; // YYYY-MM-DD
  amount: number;
}

/**
 * Detect the start of each past cycle from salary-like income.
 *
 * For every cycle, take the largest income inside its detection window
 * (around the default start day). It counts as a salary only when it is at
 * least `minRatio` × the median of those monthly maxima — so a month with
 * no salary (only a small refund / transfer-in) keeps the default start.
 */
export function detectCycleStartsFromIncome(
  incomes: IncomeCandidate[],
  cycleStartDate: number,
  untilDate: string,
  minRatio = 0.5,
): Map<string, string> {
  const result = new Map<string, string>();
  if (incomes.length === 0) return result;

  const sorted = [...incomes].sort((a, b) => a.date.localeCompare(b.date));
  const picks: Array<{ month: string; date: string; amount: number }> = [];

  let month = addMonths(sorted[0].date.slice(0, 7), -1);
  for (
    let window = detectionWindow(month, cycleStartDate);
    window.from <= untilDate;
    month = addMonths(month, 1), window = detectionWindow(month, cycleStartDate)
  ) {
    let best: IncomeCandidate | undefined;
    for (const income of sorted) {
      if (income.date < window.from || income.date >= window.to) continue;
      if (income.date > untilDate) continue;
      if (!best || income.amount > best.amount) best = income; // earliest wins ties
    }
    if (best) picks.push({ month, date: best.date, amount: best.amount });
  }

  if (picks.length === 0) return result;
  const amounts = picks.map((p) => p.amount).sort((a, b) => a - b);
  const mid = Math.floor(amounts.length / 2);
  const median =
    amounts.length % 2 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;

  for (const pick of picks) {
    if (pick.amount >= median * minRatio) result.set(pick.month, pick.date);
  }
  return result;
}
