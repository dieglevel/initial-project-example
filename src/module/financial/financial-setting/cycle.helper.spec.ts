import { getCycleRangeForMonth, normalizeCycleStartDate } from "./cycle.helper";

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
