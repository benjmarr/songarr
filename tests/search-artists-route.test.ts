import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const requireUser = vi.fn();
const getRuntimeConfig = vi.fn();
const streamDiscover = vi.fn();
const getAllAlbums = vi.fn();
const getAlbumFileCounts = vi.fn();
const enforceSearchRateLimit = vi.fn();
const withOptimizedImageUrlsForMany = vi.fn(async (items: unknown[]) => items);

vi.mock("@/lib/auth/session", () => ({
  requireUser,
}));

vi.mock("@/lib/settings/store", () => ({
  getRuntimeConfig,
}));

vi.mock("@/lib/search/rate-limit", () => ({
  enforceSearchRateLimit,
}));

vi.mock("@/lib/images", () => ({
  withOptimizedImageUrlsForMany,
}));

vi.mock("@/lib/lidarr/client", () => ({
  LidarrClient: vi.fn(function LidarrClient() {
    return {
      streamDiscover,
      getAllAlbums,
      getAlbumFileCounts,
      albumNeedsFileCountFallback: vi.fn(() => false),
      isAlbumFullyAvailable: vi.fn(() => false),
    };
  }),
}));

const readLines = async (response: Response) =>
  (await response.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line));

describe("GET /api/search/artists", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireUser.mockResolvedValue({ id: "user-1" });
    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr.local",
      lidarrApiKey: "lidarr-key",
      lidarrMetadataProfileId: 1,
    });
    streamDiscover.mockImplementation(async (_term: string, _profile: number, emit: (r: unknown) => unknown) => {
      await emit({ artists: [], albums: [], singles: [] });
    });
    getAllAlbums.mockResolvedValue([]);
    getAlbumFileCounts.mockResolvedValue({});
    enforceSearchRateLimit.mockResolvedValue({ allowed: true, retryAfterSec: 60 });
  });

  it("rate limits expensive authenticated searches", async () => {
    enforceSearchRateLimit.mockResolvedValue({ allowed: false, retryAfterSec: 30 });

    const { GET } = await import("../app/api/search/artists/route");
    const request = new NextRequest("http://localhost:3000/api/search/artists?q=obscure");
    const response = await GET(request);
    const payload = await response.json();

    expect(response.status).toBe(429);
    expect(payload).toEqual({ error: "Too many search requests. Retry in 30s" });
    expect(streamDiscover).not.toHaveBeenCalled();
  });

  it("does not leak raw Lidarr stack traces when search fails", async () => {
    streamDiscover.mockRejectedValue(
      new Error(
        "Lidarr API error (500): System.InvalidOperationException: broken\n" +
          "at Microsoft.AspNetCore.Mvc.Infrastructure.ResourceInvoker.InvokeAsync()"
      )
    );

    const { GET } = await import("../app/api/search/artists/route");
    const request = new NextRequest("http://localhost:3000/api/search/artists?q=obscure");
    const response = await GET(request);

    expect(await readLines(response)).toEqual([{ error: "Lidarr search failed. Check Lidarr logs for details." }]);
  });

  it("streams each stage as its own line, with requested status worked out fresh", async () => {
    getAllAlbums.mockResolvedValue([{ id: 7, foreignAlbumId: "a1", monitored: true }]);
    streamDiscover.mockImplementation(async (_term: string, _profile: number, emit: (r: unknown) => unknown) => {
      await emit({ artists: [{ artistName: "Fleetwood Mac" }], albums: [], singles: [] });
      await emit({ artists: [{ artistName: "Fleetwood Mac" }], albums: [{ title: "Rumours", artistName: "Fleetwood Mac", foreignAlbumId: "a1" }], singles: [] });
    });

    const { GET } = await import("../app/api/search/artists/route");
    const response = await GET(new NextRequest("http://localhost:3000/api/search/artists?q=fleetwood"));

    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(await readLines(response)).toEqual([
      { artists: [{ artistName: "Fleetwood Mac" }], albums: [], singles: [] },
      {
        artists: [{ artistName: "Fleetwood Mac" }],
        albums: [{ title: "Rumours", artistName: "Fleetwood Mac", foreignAlbumId: "a1", isTracked: true, hasFiles: false }],
        singles: []
      }
    ]);
  });
});
