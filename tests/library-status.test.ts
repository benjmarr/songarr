import { describe, expect, it, vi } from "vitest";
import { withLibraryStatus } from "@/lib/lidarr/library-status";

const library = [
  { id: 1, title: "Rumours", foreignAlbumId: "a1", monitored: true, artist: { artistName: "Fleetwood Mac" } },
  { id: 2, title: "Tusk", foreignAlbumId: "a2", monitored: false, artist: { artistName: "Fleetwood Mac" } },
  { id: 3, title: "Mirage", monitored: true, artist: { artistName: "Fleetwood Mac" } }
];

const lidarr = {
  getAllAlbums: vi.fn(async () => library),
  albumNeedsFileCountFallback: vi.fn((album: { id: number }) => album.id === 1),
  getAlbumFileCounts: vi.fn(async (ids: number[]) => Object.fromEntries(ids.map((id) => [id, 12]))),
  isAlbumFullyAvailable: vi.fn((_album: unknown, fileCount: number) => fileCount > 0)
};

describe("withLibraryStatus", () => {
  it("matches by release ID, else by artist and title, and only counts files for matched albums", async () => {
    const result = await withLibraryStatus(
      lidarr as never,
      [
        { title: "Rumours", foreignAlbumId: "a1" },
        { title: "Tusk", foreignAlbumId: "a2" },
        { title: " MIRAGE ", artistName: "fleetwood mac" },
        { title: "Then Play On", foreignAlbumId: "zzz" }
      ]
    );

    expect(result.map(({ title, isTracked, hasFiles }) => [title, isTracked, hasFiles])).toEqual([
      ["Rumours", true, true],
      ["Tusk", false, false],
      [" MIRAGE ", true, false],
      ["Then Play On", false, false]
    ]);
    expect(lidarr.getAlbumFileCounts).toHaveBeenCalledWith([1]);
  });

  it("uses the page's artist name when a release has none (artist pages)", async () => {
    const [mirage] = await withLibraryStatus(lidarr as never, [{ title: "Mirage" }], "Fleetwood Mac");
    expect(mirage.isTracked).toBe(true);
  });
});
