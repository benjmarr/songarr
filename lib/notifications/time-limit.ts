import type { TimeLimitUnit } from "@prisma/client";

export type TimeLimitRange = { minHours: number; maxDays: number };

export const toHours = (value: number, unit: TimeLimitUnit) => (unit === "DAYS" ? value * 24 : value);

export const isWithinRange = (value: number, unit: TimeLimitUnit, range: TimeLimitRange) => {
  const hours = toHours(value, unit);
  return hours >= range.minHours && hours <= range.maxDays * 24;
};

export const effectiveLimit = (value: number, unit: TimeLimitUnit, range: TimeLimitRange) => {
  const hours = Math.min(Math.max(toHours(value, unit), range.minHours), range.maxDays * 24);
  const [n, name] = unit === "DAYS" && hours % 24 === 0 ? [hours / 24, "day"] : [hours, "hour"];
  return { hours, label: `${n} ${name}${n === 1 ? "" : "s"}` };
};

export const isRangeValid = (range: TimeLimitRange) =>
  range.minHours >= 1 && range.minHours <= range.maxDays * 24 && range.maxDays >= 1;
