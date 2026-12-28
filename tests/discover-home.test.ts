import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaRequest = {
  count: vi.fn(),
  findMany: vi.fn()
};

const getRuntimeConfig = vi.fn();
const syncSubmittedAlbumRequestsIfStale = vi.fn();
const withOptimizedImageUrlsForMany = vi.fn(async <T>(items: T[]) => items);

const clientInstance = {
  isAvailable: vi.fn(),
  getAllAlbums: vi.fn(),
  getAlbumFileCounts: vi.fn(),
  albumNeedsFileCountFallback: vi.fn(),
  isAlbumFullyAvailable: vi.fn(),
  getRecentImportedAlbums: vi.fn()
};

const LidarrClient = vi.fn(function LidarrClientMock() {
  return clientInstance;
});

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    request: prismaRequest
  }
}));

vi.mock("@/lib/settings/store", () => ({
  getRuntimeConfig
}));

vi.mock("@/lib/requests/service", () => ({
  syncSubmittedAlbumRequestsIfStale
}));

vi.mock("@/lib/images", () => ({
  withOptimizedImageUrlsForMany
}));

vi.mock("@/lib/lidarr/client", () => ({
  LidarrClient
}));

describe("getDiscoverHomeData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clientInstance.getAlbumFileCounts.mockResolvedValue({});
    clientInstance.albumNeedsFileCountFallback.mockReturnValue(false);
  });

  it("uses recent imported history for fresh picks and syncs submitted requests before counting queue", async () => {
    const callOrder: string[] = [];
    const importedAt = new Date(Date.now() - 60_000).toISOString();

    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr",
      lidarrApiKey: "test-key"
    });
    clientInstance.isAvailable.mockResolvedValue(true);
    clientInstance.getAllAlbums.mockResolvedValue([
      {
        id: 99,
        title: "1984",
        foreignAlbumId: "album-1984",
        albumType: "Album",
        artist: {
          artistName: "Van Halen",
          foreignArtistId: "artist-van-halen"
        },
        statistics: {
          trackFileCount: 9,
          trackCount: 9
        }
      },
      {
        id: 100,
        title: "Unavailable",
        artist: {
          artistName: "Van Halen"
        },
        statistics: {
          trackFileCount: 1,
          trackCount: 9
        }
      }
    ]);
    clientInstance.isAlbumFullyAvailable.mockImplementation((album: { id: number; statistics?: { trackFileCount?: number; trackCount?: number } }) =>
      album.id === 99 && album.statistics?.trackFileCount === album.statistics?.trackCount
    );
    clientInstance.getRecentImportedAlbums.mockResolvedValue([
      {
        albumId: 99,
        importedAt: new Date(Date.now() - 120_000).toISOString()
      },
      {
        albumId: 99,
        importedAt
      },
      {
        albumId: 100,
        importedAt
      }
    ]);
    syncSubmittedAlbumRequestsIfStale.mockImplementation(async () => {
      callOrder.push("sync");
      return ["request-1"];
    });
    prismaRequest.count.mockImplementation(async () => {
      callOrder.push("count");
      return 0;
    });

    const { getDiscoverHomeData } = await import("../lib/discover/home");
    const result = await getDiscoverHomeData();

    expect(syncSubmittedAlbumRequestsIfStale).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(["sync", "count"]);
    expect(result.queuedRequestCount).toBe(0);
    expect(result.readyToPlayCount).toBe(1);
    expect(result.freshPickCount).toBe(1);
    expect(result.freshThisWeek).toEqual([
      expect.objectContaining({
        id: 99,
        title: "1984",
        artistName: "Van Halen",
        addedAt: importedAt
      })
    ]);
  });

  it("returns unavailable state with queued count when Lidarr cannot be reached", async () => {
    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr",
      lidarrApiKey: "test-key"
    });
    clientInstance.isAvailable.mockResolvedValue(false);
    prismaRequest.count.mockResolvedValue(2);

    const { getDiscoverHomeData } = await import("../lib/discover/home");
    const result = await getDiscoverHomeData();

    expect(syncSubmittedAlbumRequestsIfStale).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      freshPickCount: 0,
      queuedRequestCount: 2,
      readyToPlayCount: 0,
      freshThisWeek: [],
      libraryStatus: "unavailable"
    });
  });

  it("loads only the signed-in user's requests that are still on their way, newest first", async () => {
    const { getOnTheWayRequests } = await import("@/lib/discover/home");
    prismaRequest.findMany.mockResolvedValueOnce([
      { id: "r1", requestType: "ALBUM", artistName: "Sabrina Carpenter", albumTitle: "Short n' Sweet", status: "SUBMITTED", createdAt: new Date("2026-12-04T08:00:00Z") }
    ]);

    const result = await getOnTheWayRequests("u1");

    expect(prismaRequest.findMany).toHaveBeenCalledWith({
      where: { requestedById: "u1", status: { in: ["PENDING", "APPROVED", "SUBMITTED"] } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, requestType: true, artistName: true, albumTitle: true, status: true, createdAt: true }
    });
    expect(result).toEqual([
      { id: "r1", requestType: "ALBUM", artistName: "Sabrina Carpenter", albumTitle: "Short n' Sweet", status: "SUBMITTED", createdAt: "2026-12-04T08:00:00.000Z" }
    ]);
  });
});

describe("pickNewFromLibrary", () => {
  const now = Date.parse("2026-12-29T12:00:00Z");
  const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
  const album = (id: number, releaseDate?: string) => ({ id, title: `Album ${id}`, releaseDate });

  it("keeps recent releases that aren't downloaded, newest first", async () => {
    const { pickNewFromLibrary } = await import("@/lib/discover/home");
    const albums = [album(1, daysAgo(10)), album(2, daysAgo(3)), album(3, daysAgo(59))];
    expect(pickNewFromLibrary(albums, () => false, now).map((a) => a.id)).toEqual([2, 1, 3]);
  });

  it("drops old, future, undated and already-downloaded albums", async () => {
    const { pickNewFromLibrary } = await import("@/lib/discover/home");
    const albums = [album(1, daysAgo(61)), album(2, daysAgo(-1)), album(3), album(4, daysAgo(5)), album(5, "not a date")];
    expect(pickNewFromLibrary(albums, (a) => a.id === 4, now)).toEqual([]);
  });

  it("keeps at most 10", async () => {
    const { pickNewFromLibrary } = await import("@/lib/discover/home");
    const albums = Array.from({ length: 14 }, (_, i) => album(i, daysAgo(i + 1)));
    expect(pickNewFromLibrary(albums, () => false, now)).toHaveLength(10);
  });
});
