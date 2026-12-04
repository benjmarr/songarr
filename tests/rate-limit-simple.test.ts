import { beforeEach, describe, expect, it, vi } from "vitest";
import { pruneMemoryStore } from "../lib/cache/bounded-store";

const exec = vi.fn();
const chain = { incr: vi.fn(() => chain), expire: vi.fn(() => chain), ttl: vi.fn(() => chain), exec };
const redis = { connect: vi.fn(async () => undefined), multi: vi.fn(() => chain) };
vi.mock("@/lib/db/redis", () => ({ redis }));

const { enforceRateLimit } = await import("../lib/rate-limit/simple");

describe("enforceRateLimit", () => {
  beforeEach(() => vi.clearAllMocks());

  it("counts and sets the window in one transaction that never slides it", async () => {
    exec.mockResolvedValueOnce([[null, 11], [null, 0], [null, 42]]);

    await expect(enforceRateLimit("login:global", { max: 10, windowSec: 60 })).resolves.toEqual({
      allowed: false, remaining: 0, retryAfterSec: 42
    });
    expect(chain.expire).toHaveBeenCalledWith("ratelimit:login:global", 60, "NX");
  });

  it("falls back to the in-memory limit when the transaction fails", async () => {
    exec.mockResolvedValueOnce([[new Error("down"), null], [null, 0], [null, -1]]);

    await expect(enforceRateLimit("login:user:x", { max: 5, windowSec: 60 })).resolves.toMatchObject({ allowed: true, remaining: 4 });
  });
});

describe("pruneMemoryStore", () => {
  it("drops expired entries first, then the oldest, to stay under the cap", () => {
    const now = Date.now();
    const store = new Map([["expired", now - 1], ["old", now + 1_000], ["new", now + 2_000]]);

    pruneMemoryStore(store, (expiresAt) => expiresAt, 2);

    expect([...store.keys()]).toEqual(["new"]);
  });
});
