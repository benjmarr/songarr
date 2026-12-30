import { describe, expect, it, vi } from "vitest";
import { Prisma, RequestLimitMode, Role } from "@prisma/client";
import { assertUnderRequestLimit, effectiveRequestLimit, formatFreeIn } from "../lib/requests/limit";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = new Date("2026-12-30T12:00:00Z");

describe("effectiveRequestLimit", () => {
  it.each([
    [Role.USER, RequestLimitMode.DEFAULT, null, 15],
    [Role.USER, RequestLimitMode.CUSTOM, 3, 3],
    [Role.USER, RequestLimitMode.UNLIMITED, null, null],
    [Role.ADMIN, RequestLimitMode.DEFAULT, null, null],
    [Role.ADMIN, RequestLimitMode.CUSTOM, 5, 5]
  ])("%s on %s (%s) gets %s", (role, requestLimitMode, requestLimit, expected) => {
    expect(effectiveRequestLimit({ role, requestLimitMode, requestLimit }, 15)).toBe(expected);
  });
});

describe("formatFreeIn", () => {
  it("rounds up to minutes, hours, then days", () => {
    expect(formatFreeIn(HOUR / 2)).toBe("in 30 minutes");
    expect(formatFreeIn(2.5 * HOUR)).toBe("in 3 hours");
    expect(formatFreeIn(47 * HOUR)).toBe("in 2 days");
  });
});

describe("assertUnderRequestLimit", () => {
  const fakeTx = (used: number) => ({
    user: { findUnique: vi.fn().mockResolvedValue({ role: Role.USER, requestLimitMode: RequestLimitMode.DEFAULT, requestLimit: null }) },
    request: {
      count: vi.fn().mockResolvedValue(used),
      findFirst: vi.fn().mockResolvedValue({ createdAt: new Date(now.getTime() - 6 * DAY - 22 * HOUR) })
    }
  });
  const check = (tx: ReturnType<typeof fakeTx>) =>
    assertUnderRequestLimit(tx as unknown as Prisma.TransactionClient, "u1", 15, now);

  it("says \"request\" when the limit is 1", async () => {
    await expect(
      assertUnderRequestLimit(fakeTx(1) as unknown as Prisma.TransactionClient, "u1", 1, now)
    ).rejects.toThrow("You've reached your limit of 1 request this week.");
  });

  it("refuses at the limit, saying when the next request is free", async () => {
    const tx = fakeTx(15);

    await expect(check(tx)).rejects.toMatchObject({
      status: 429,
      message: "You've reached your limit of 15 requests this week. Your next one is free in 2 hours."
    });
    expect(tx.request.count).toHaveBeenCalledWith({
      where: { requestedById: "u1", createdAt: { gte: new Date(now.getTime() - 7 * DAY) }, status: { not: "REJECTED" } }
    });
  });

  it("when over the limit, waits for enough requests to age out, not just the oldest", async () => {
    const ages = [6 * DAY + 23 * HOUR, 6 * DAY + 22 * HOUR, 6 * DAY + 20 * HOUR, DAY];
    const tx = fakeTx(4);
    tx.request.findFirst.mockImplementation(async ({ skip = 0 }) => ({ createdAt: new Date(now.getTime() - ages[skip]) }));

    await expect(
      assertUnderRequestLimit(tx as unknown as Prisma.TransactionClient, "u1", 2, now)
    ).rejects.toThrow("Your next one is free in 4 hours.");
  });

  it("allows the request under the limit", async () => {
    await expect(check(fakeTx(14))).resolves.toBeUndefined();
  });
});
