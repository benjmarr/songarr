import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const requireUser = vi.fn();
const enforceSearchRateLimit = vi.fn();
vi.mock("@/lib/auth/session", () => ({ requireUser }));
vi.mock("@/lib/search/rate-limit", () => ({ enforceSearchRateLimit }));
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig: async () => ({ lidarrUrl: "http://l", lidarrApiKey: "k" }) }));
vi.mock("@/lib/lidarr/client", () => ({ LidarrClient: vi.fn(function LidarrClient() { return {}; }) }));
vi.mock("@/lib/discover/similar", () => ({
  streamSimilarArtists: async (_u: string, _l: unknown, send: (line: unknown) => Promise<void>) => {
    await send({ title: "T", artists: [{ name: "A" }] });
    await send({ name: "A", foreignArtistId: "mb-a" });
  }
}));

const get = async () => (await import("../app/api/discover/similar/route")).GET(new NextRequest("http://localhost/api/discover/similar"));

describe("GET /api/discover/similar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUser.mockResolvedValue({ id: "u1" });
    enforceSearchRateLimit.mockResolvedValue({ allowed: true });
  });

  it("streams one JSON line per stage", async () => {
    const response = await get();
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect((await response.text()).trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { title: "T", artists: [{ name: "A" }] },
      { name: "A", foreignArtistId: "mb-a" }
    ]);
  });

  it("needs a signed-in user", async () => {
    requireUser.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
    expect((await get()).status).toBe(401);
  });

  it("shares search's rate limit", async () => {
    enforceSearchRateLimit.mockResolvedValue({ allowed: false, retryAfterSec: 5 });
    expect((await get()).status).toBe(429);
  });
});
