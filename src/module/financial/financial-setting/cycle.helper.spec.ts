import {
  detectCycleStartsFromIncome,
  findCycleMonth,
  findNonIncreasingCycle,
  getCycleRangeForMonth,
  normalizeCycleStartDate,
  resolveCycleRange,
} from "./cycle.helper";

describe("cycle helper", () => {
  it("uses the calendar month when the cycle starts on day 1", () => {
    expect(getCycleRangeForMonth("2026-02", 1)).toEqual({
      start: "2026-02-01",
      end: "2026-02-28",
    });
  });

  it("spans into the next month for a later start day", () => {
    expect(getCycleRangeForMonth("2026-11", 10)).toEqual({
      start: "2026-11-10",
      end: "2026-12-09",
    });
    expect(getCycleRangeForMonth("2026-12", 10)).toEqual({
      start: "2026-12-10",
      end: "2027-01-09",
    });
  });

  it("clamps a start day beyond the month length", () => {
    expect(getCycleRangeForMonth("2026-01", 31)).toEqual({
      start: "2026-01-31",
      end: "2026-02-27",
    });
    expect(getCycleRangeForMonth("2026-02", 31)).toEqual({
      start: "2026-02-28",
      end: "2026-03-30",
    });
  });

  it("normalizes invalid settings", () => {
    expect(normalizeCycleStartDate(undefined)).toBe(1);
    expect(normalizeCycleStartDate(0)).toBe(1);
    expect(normalizeCycleStartDate(45)).toBe(31);
  });
});

describe("cycle starts", () => {
  const starts = new Map([
    ["2026-10", "2026-10-28"],
    ["2026-11", "2026-11-30"],
  ]);

  it("ends a cycle the day before the next one starts", () => {
    expect(resolveCycleRange("2026-10", starts)).toEqual({
      start: "2026-10-28",
      end: "2026-11-29",
    });
  });

  it("infers later months from the previous stored cycle", () => {
    expect(resolveCycleRange("2026-11", starts)).toEqual({
      start: "2026-11-30",
      end: "2026-12-29",
    });
    expect(resolveCycleRange("2027-02", starts)).toEqual({
      start: "2027-02-28", // 30 clamped in February
      end: "2027-03-29",
    });
  });

  it("infers earlier months from the next stored cycle", () => {
    expect(resolveCycleRange("2026-09", starts)).toEqual({
      start: "2026-09-28",
      end: "2026-10-27",
    });
  });

  it("uses the calendar month when nothing is stored", () => {
    expect(resolveCycleRange("2026-02", new Map())).toEqual({
      start: "2026-02-01",
      end: "2026-02-28",
    });
  });

  it("finds the cycle a date belongs to", () => {
    expect(findCycleMonth("2026-10-27", starts)).toBe("2026-09");
    expect(findCycleMonth("2026-10-28", starts)).toBe("2026-10");
    expect(findCycleMonth("2026-11-29", starts)).toBe("2026-10");
    expect(findCycleMonth("2026-11-30", starts)).toBe("2026-11");
    expect(findCycleMonth("2026-12-10", starts)).toBe("2026-11");
    expect(findCycleMonth("2026-12-30", starts)).toBe("2026-12");
    expect(findCycleMonth("2026-12-15", new Map())).toBe("2026-12");
  });

  it("detects starts that are not increasing", () => {
    expect(findNonIncreasingCycle(starts, "2026-08", "2027-01")).toBeNull();
    const broken = new Map([
      ["2026-10", "2026-10-30"],
      ["2026-12", "2026-11-25"], // Nov inferred 30/11 > 25/11
    ]);
    expect(findNonIncreasingCycle(broken, "2026-10", "2026-12")).toBe(
      "2026-12",
    );
  });
});

describe("detectCycleStartsFromIncome", () => {
  it("uses the largest income around each default start", () => {
    const incomes = [
      { date: "2026-09-29", amount: 10_000_000 },
      { date: "2026-10-03", amount: 38_000 },
      { date: "2026-10-30", amount: 10_500_000 },
      { date: "2026-11-05", amount: 200_000 },
      { date: "2026-11-27", amount: 10_000_000 },
      { date: "2026-12-02", amount: 15_000 },
    ];
    const result = detectCycleStartsFromIncome(incomes, 1, "2026-12-10");
    expect(Object.fromEntries(result)).toEqual({
      "2026-10": "2026-09-29",
      "2026-11": "2026-10-30",
      "2026-12": "2026-11-27",
    });
  });

  it("keeps the default when a month has no salary-like income", () => {
    const incomes = [
      { date: "2026-10-01", amount: 10_000_000 },
      { date: "2026-11-02", amount: 50_000 }, // only a small transfer-in
      { date: "2026-12-01", amount: 9_000_000 },
    ];
    const result = detectCycleStartsFromIncome(incomes, 1, "2026-12-10");
    expect(result.has("2026-11")).toBe(false);
    expect(result.get("2026-12")).toBe("2026-12-01");
  });

  it("ignores income after untilDate", () => {
    const result = detectCycleStartsFromIncome(
      [{ date: "2026-12-20", amount: 1_000 }],
      10,
      "2026-12-10",
    );
    expect(result.size).toBe(0);
  });
});
