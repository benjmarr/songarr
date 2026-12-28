import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { lidarr, getDeezerPreviews } = vi.hoisted(() => ({
  lidarr: {
    getAlbumByForeignId: vi.fn(),
    getAlbumTracks: vi.fn(),
    getExistingAlbumByForeignId: vi.fn(),
    albumNeedsFileCountFallback: vi.fn(() => false),
    getAlbumFileCounts: vi.fn(),
    isAlbumFullyAvailable: vi.fn(() => false)
  },
  getDeezerPreviews: vi.fn()
}));

vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/search/rate-limit", () => ({ enforceSearchRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig: async () => ({ lidarrUrl: "http://l", lidarrApiKey: "k" }) }));
vi.mock("@/lib/images", () => ({ withOptimizedImageUrls: async <T,>(x: T) => x }));
vi.mock("@/lib/lidarr/client", () => ({ LidarrClient: vi.fn(function LidarrClient() { return lidarr; }) }));
vi.mock("@/lib/metadata/deezer-discovery", async (load) => ({ ...(await load<object>()), getDeezerPreviews }));

const get = async () => {
  const { GET } = await import("../app/api/search/album/[albumId]/route");
  const res = await GET(new NextRequest("http://localhost/api/search/album/mb-pump?artistName=Aerosmith"), { params: Promise.resolve({ albumId: "mb-pump" }) });
  return { status: res.status, body: await res.json() };
};

describe("GET /api/search/album/[albumId] previews", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lidarr.getAlbumByForeignId.mockResolvedValue({ title: "Pump", artistName: "Aerosmith" });
    lidarr.getAlbumTracks.mockResolvedValue([{ title: "Janie's Got a Gun" }, { title: "Love in an Elevator" }]);
    lidarr.getExistingAlbumByForeignId.mockResolvedValue(null);
  });

  it("adds a preview clip to each track Deezer has", async () => {
    getDeezerPreviews.mockResolvedValue(new Map([["janie s got a gun", "https://cdnt-preview.dzcdn.net/j.mp3"]]));
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(getDeezerPreviews).toHaveBeenCalledWith("Aerosmith", "Pump");
    expect(body.tracks).toEqual([{ title: "Janie's Got a Gun", previewUrl: "https://cdnt-preview.dzcdn.net/j.mp3" }, { title: "Love in an Elevator" }]);
  });

  it("still shows the album when Deezer fails", async () => {
    getDeezerPreviews.mockRejectedValue(new Error("deezer down"));
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.tracks).toEqual([{ title: "Janie's Got a Gun" }, { title: "Love in an Elevator" }]);
  });
});
