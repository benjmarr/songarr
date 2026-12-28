import { describe, expect, it, vi } from "vitest";
import { getDeezerPreviews, getPopularArtistPicks, getSimilarArtistPicks } from "@/lib/metadata/deezer-discovery";

const fake = (routes: Record<string, unknown>) =>
  vi.fn(async (url: string) => {
    const key = Object.keys(routes).find((k) => decodeURIComponent(url).includes(k));
    return key ? (routes[key] as never) : null;
  });

const artist = (id: number, name: string) => ({ id, name, picture_medium: `https://cdn/${id}.jpg` });

describe("getSimilarArtistPicks", () => {
  it("mixes each seed's related artists in turn, dropping seeds, library artists and duplicates", async () => {
    const fetchJson = fake({
      "search/artist?limit=5&q=Muse": { data: [artist(1, "Muse")] },
      "search/artist?limit=5&q=Placebo": { data: [artist(2, "Placebo")] },
      "artist/1/related": { data: [artist(2, "Placebo"), artist(3, "Radiohead"), artist(4, "Coldplay")] },
      "artist/2/related": { data: [artist(1, "Muse"), artist(3, "Radiohead"), artist(5, "Garbage")] }
    });
    const picks = await getSimilarArtistPicks(["Muse", "Placebo"], ["coldplay"], fetchJson);
    expect(picks.map((p) => p.name)).toEqual(["Radiohead", "Garbage"]);
  });

  it("skips a seed Deezer can't find by a close name", async () => {
    const fetchJson = fake({ "search/artist?limit=5&q=pink": { data: [artist(9, "Ed Sheeran")] } });
    expect(await getSimilarArtistPicks(["pink"], [], fetchJson)).toEqual([]);
    expect(fetchJson.mock.calls.some(([url]) => url.includes("/related"))).toBe(false);
  });

  it("uses Deezer's medium picture", async () => {
    const fetchJson = fake({
      "search/artist?limit=5&q=Muse": { data: [artist(1, "Muse")] },
      "artist/1/related": { data: [artist(3, "Radiohead")] }
    });
    expect(await getSimilarArtistPicks(["Muse"], [], fetchJson)).toEqual([{ name: "Radiohead", picture: "https://cdn/3.jpg" }]);
  });

  it("returns nothing when Deezer fails", async () => {
    expect(await getSimilarArtistPicks(["Muse"], [], vi.fn(async () => null))).toEqual([]);
  });

  it("keeps at most 10", async () => {
    const fetchJson = fake({
      "search/artist?limit=5&q=Muse": { data: [artist(1, "Muse")] },
      "artist/1/related": { data: Array.from({ length: 15 }, (_, i) => artist(100 + i, `Band ${i}`)) }
    });
    expect(await getSimilarArtistPicks(["Muse"], [], fetchJson)).toHaveLength(10);
  });
});

describe("getPopularArtistPicks", () => {
  it("lists Deezer's chart", async () => {
    const fetchJson = fake({ "chart/0/artists": { data: [artist(1, "Taylor Swift")] } });
    expect(await getPopularArtistPicks(fetchJson)).toEqual([{ name: "Taylor Swift", picture: "https://cdn/1.jpg" }]);
  });
});

describe("getDeezerPreviews", () => {
  it("maps cleaned track titles to preview clips for the matching album", async () => {
    const fetchJson = fake({
      "search/album": { data: [{ id: 7, title: "Pump (Remastered)", artist: { name: "Aerosmith" } }] },
      "album/7/tracks": { data: [{ title: "Love In An Elevator (Remastered)", preview: "https://cdnt-preview.dzcdn.net/a.mp3" }, { title: "No Clip", preview: "" }] }
    });
    const previews = await getDeezerPreviews("Aerosmith", "Pump", fetchJson);
    expect(previews.get("love in an elevator")).toBe("https://cdnt-preview.dzcdn.net/a.mp3");
    expect(previews.size).toBe(1);
    // Deezer's artist:"…" album:"…" search syntax finds nothing for albums; a plain search does
    expect(fetchJson.mock.calls[0][0]).toBe("https://api.deezer.com/search/album?limit=5&q=Aerosmith%20Pump");
  });

  it("matches a song Deezer joined to its intro, like \"Going Down/ Love In An Elevator\"", async () => {
    const fetchJson = fake({
      "search/album": { data: [{ id: 7, title: "Pump", artist: { name: "Aerosmith" } }] },
      "album/7/tracks": { data: [{ title: "Going Down/ Love In An Elevator", preview: "https://x/l.mp3" }] }
    });
    const previews = await getDeezerPreviews("Aerosmith", "Pump", fetchJson);
    expect(previews.get("love in an elevator")).toBe("https://x/l.mp3");
    expect(previews.get("going down")).toBe("https://x/l.mp3");
  });

  it("gives no clips when Deezer's album isn't the same release", async () => {
    const fetchJson = fake({ "search/album": { data: [{ id: 8, title: "Pump Up The Jam", artist: { name: "Technotronic" } }] } });
    expect((await getDeezerPreviews("Aerosmith", "Pump", fetchJson)).size).toBe(0);
    expect(fetchJson.mock.calls.some(([url]) => url.includes("/tracks"))).toBe(false);
  });
});
