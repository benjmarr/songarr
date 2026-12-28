import { beforeEach, describe, expect, it, vi } from "vitest";

const { cache, writeJsonCache, findMany, getSimilarArtistPicks, getPopularArtistPicks } = vi.hoisted(() => {
  const cache = new Map<string, unknown>();
  return {
    cache,
    writeJsonCache: vi.fn(async (ns: string, scope: string, value: unknown) => void cache.set(`${ns}/${scope}`, value)),
    findMany: vi.fn(),
    getSimilarArtistPicks: vi.fn(),
    getPopularArtistPicks: vi.fn()
  };
});
vi.mock("@/lib/cache/json-cache", () => ({
  readJsonCache: async (ns: string, scope: string) => cache.get(`${ns}/${scope}`),
  writeJsonCache
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: { request: { findMany } } }));
vi.mock("@/lib/images", () => ({ buildSignedImageUrl: async (src?: string) => (src ? `/api/image?src=${src}` : undefined) }));
vi.mock("@/lib/metadata/deezer-discovery", () => ({ getSimilarArtistPicks, getPopularArtistPicks }));

import { chooseSimilarSeeds, streamSimilarArtists } from "@/lib/discover/similar";

describe("chooseSimilarSeeds", () => {
  it("uses the person's own requests first, one seed per artist, at most 5", () => {
    const result = chooseSimilarSeeds(["Muse", "muse", "Placebo", "A", "B", "C", "D"], ["Library Band"], "2026-12-29");
    expect(result).toEqual({ title: "Similar to what you've requested", seeds: ["Muse", "Placebo", "A", "B", "C"] });
  });

  it("falls back to 5 library artists that stay the same all day and change the next", () => {
    const library = Array.from({ length: 30 }, (_, i) => `Artist ${i}`);
    const today = chooseSimilarSeeds([], library, "2026-12-29");
    expect(today.title).toBe("Because your library has…");
    expect(today.seeds).toHaveLength(5);
    expect(chooseSimilarSeeds([], [...library].reverse(), "2026-12-29").seeds.sort()).toEqual([...today.seeds].sort());
    expect(chooseSimilarSeeds([], library, "2026-12-30").seeds).not.toEqual(today.seeds);
  });

  it("shows what's popular when there's no library either", () => {
    expect(chooseSimilarSeeds([], [], "2026-12-29")).toEqual({ title: "Popular right now", seeds: [] });
  });
});

describe("streamSimilarArtists", () => {
  const lines: unknown[] = [];
  const send = async (line: unknown) => void lines.push(line);
  beforeEach(() => {
    cache.clear();
    lines.length = 0;
    vi.clearAllMocks();
    findMany.mockResolvedValue([{ artistName: "Muse" }]);
    getSimilarArtistPicks.mockResolvedValue([{ name: "Radiohead", picture: "r.jpg" }, { name: "Garbage" }]);
  });

  it("sends names and pictures before any Lidarr lookup finishes, then each artist's ID", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const lidarr = {
      getAllArtists: async () => [{ artistName: "Muse" }],
      searchArtists: vi.fn(async (name: string) => {
        await gate;
        return [{ artistName: name.toUpperCase() === "RADIOHEAD" ? "Radiohead" : "Someone Else", foreignArtistId: `mb-${name}` }];
      })
    };
    const done = streamSimilarArtists("u1", lidarr, send);
    await vi.waitFor(() => expect(lines).toHaveLength(1));
    expect(lines[0]).toEqual({
      title: "Similar to what you've requested",
      artists: [{ name: "Radiohead", image: "/api/image?src=r.jpg" }, { name: "Garbage" }]
    });
    expect(getSimilarArtistPicks).toHaveBeenCalledWith(["Muse"], ["Muse"], undefined);
    release();
    await done;
    expect(lines.slice(1)).toEqual(
      expect.arrayContaining([{ name: "Radiohead", foreignArtistId: "mb-Radiohead" }, { name: "Garbage", foreignArtistId: null }])
    );
    expect(writeJsonCache).toHaveBeenCalledWith("discover:artist-id", "radiohead", "mb-Radiohead", 7 * 24 * 60 * 60_000);
  });

  it("puts already-known IDs in the first line and doesn't look them up again", async () => {
    cache.set("discover:artist-id/radiohead", "mb-cached");
    const lidarr = { getAllArtists: async () => [], searchArtists: vi.fn(async () => []) };
    await streamSimilarArtists("u1", lidarr, send);
    expect((lines[0] as { artists: unknown[] }).artists[0]).toEqual({ name: "Radiohead", image: "/api/image?src=r.jpg", foreignArtistId: "mb-cached" });
    expect(lidarr.searchArtists).toHaveBeenCalledTimes(1);
    expect(lidarr.searchArtists).toHaveBeenCalledWith("Garbage");
  });

  it("remembers for a day that Lidarr couldn't find an artist, so the card goes straight to search", async () => {
    const lidarr = { getAllArtists: async () => [], searchArtists: vi.fn(async () => []) };
    await streamSimilarArtists("u1", lidarr, send);
    expect(writeJsonCache).toHaveBeenCalledWith("discover:artist-id", "garbage", "", 24 * 60 * 60_000);

    lines.length = 0;
    lidarr.searchArtists.mockClear();
    await streamSimilarArtists("u1", lidarr, send);
    expect((lines[0] as { artists: unknown[] }).artists).toEqual([
      { name: "Radiohead", image: "/api/image?src=r.jpg", foreignArtistId: null },
      { name: "Garbage", foreignArtistId: null }
    ]);
    expect(lidarr.searchArtists).not.toHaveBeenCalled();
  });

  it("doesn't remember a lookup that failed because Lidarr was unreachable", async () => {
    const lidarr = { getAllArtists: async () => [], searchArtists: vi.fn(async () => { throw new Error("down"); }) };
    await streamSimilarArtists("u1", lidarr, send);
    expect(writeJsonCache).not.toHaveBeenCalledWith("discover:artist-id", expect.anything(), expect.anything(), expect.anything());
  });

  it("keeps going when one lookup fails", async () => {
    const lidarr = {
      getAllArtists: async () => [],
      searchArtists: vi.fn(async (name: string) => {
        if (name === "Radiohead") throw new Error("lookup failed");
        return [{ artistName: "Garbage", foreignArtistId: "mb-g" }];
      })
    };
    await streamSimilarArtists("u1", lidarr, send);
    expect(lines.slice(1)).toEqual(expect.arrayContaining([{ name: "Radiohead", foreignArtistId: null }, { name: "Garbage", foreignArtistId: "mb-g" }]));
  });

  it("sends an empty row when Deezer has nothing", async () => {
    getSimilarArtistPicks.mockResolvedValue([]);
    const lidarr = { getAllArtists: async () => [], searchArtists: vi.fn() };
    await streamSimilarArtists("u1", lidarr, send);
    expect(lines).toEqual([{ title: "Similar to what you've requested", artists: [] }]);
  });

  it("uses Deezer's popular artists for an empty Songarr", async () => {
    findMany.mockResolvedValue([]);
    getPopularArtistPicks.mockResolvedValue([{ name: "Taylor Swift" }]);
    const lidarr = { getAllArtists: async () => [], searchArtists: vi.fn(async () => []) };
    await streamSimilarArtists("u1", lidarr, send);
    expect(lines[0]).toEqual({ title: "Popular right now", artists: [{ name: "Taylor Swift" }] });
  });
});
