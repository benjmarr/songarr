import { describe, expect, it } from "vitest";
import { effectiveLimit, isRangeValid, isWithinRange, toHours } from "@/lib/notifications/time-limit";

describe("time-limit", () => {
  const range = { minHours: 6, maxDays: 30 };

  it("converts and checks range", () => {
    expect(toHours(3, "DAYS")).toBe(72);
    expect(isWithinRange(5, "HOURS", range)).toBe(false);
    expect(isWithinRange(6, "HOURS", range)).toBe(true);
    expect(isWithinRange(31, "DAYS", range)).toBe(false);
  });

  it("clamps and labels", () => {
    expect(effectiveLimit(3, "DAYS", range)).toEqual({ hours: 72, label: "3 days" });
    expect(effectiveLimit(1, "DAYS", range)).toEqual({ hours: 24, label: "1 day" });
    expect(effectiveLimit(2, "HOURS", range)).toEqual({ hours: 6, label: "6 hours" });
    expect(effectiveLimit(10, "DAYS", { minHours: 6, maxDays: 7 })).toEqual({ hours: 168, label: "7 days" });
    expect(effectiveLimit(1, "DAYS", { minHours: 36, maxDays: 30 })).toEqual({ hours: 36, label: "36 hours" });
  });

  it("validates range", () => {
    expect(isRangeValid({ minHours: 0, maxDays: 30 })).toBe(false);
    expect(isRangeValid({ minHours: 800, maxDays: 30 })).toBe(false);
    expect(isRangeValid(range)).toBe(true);
  });
});
