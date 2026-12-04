import { describe, expect, it } from "vitest";
import {
  cleanReleaseTitle,
  isCloseArtistName,
  isExactTitleMatch,
  isSameRelease,
  searchPopularArtists,
  searchPopularReleases
} from "@/lib/metadata/popular-releases";

const fakeFetch = (responses: Record<string, unknown>) =>
  (async <T>(url: string): Promise<T | null> => {
    const kind = url.includes("/search/album") ? "album" : "track";
    return (responses[kind] ?? null) as T | null;
  });

describe("popular releases", () => {
  it("cleans edition decorations from titles", () => {
    expect(cleanReleaseTitle("The Dark Side Of The Moon (50th Anniversary) [2023 Remaster]")).toBe("The Dark Side Of The Moon");
    expect(cleanReleaseTitle("Speak To Me - Single")).toBe("Speak To Me");
  });

  it("matches releases across case, punctuation and edition suffixes", () => {
    expect(isSameRelease({ artistName: "Pink Floyd", title: "The Dark Side of the Moon" }, {
      artistName: "PINK FLOYD",
      albumTitle: "The Dark Side Of The Moon"
    })).toBe(true);
    expect(isSameRelease({ artistName: "Roger Waters", title: "The Dark Side of the Moon" }, {
      artistName: "Pink Floyd",
      albumTitle: "The Dark Side of the Moon"
    })).toBe(false);
  });

  it("treats a title as an exact match ignoring case, punctuation and a leading The", () => {
    expect(isExactTitleMatch("The Dark Side of the Moon", "dark side of the moon")).toBe(true);
    expect(isExactTitleMatch("Dark Side of the Moon", "the dark side of the moon")).toBe(true);
    expect(isExactTitleMatch("Covered by U2", "U2")).toBe(false);
  });

  it("returns matching albums and songs, dropping unrelated tracks and duplicate editions", async () => {
    const hits = await searchPopularReleases("speak to me", 3, fakeFetch({
      album: { data: [{ title: "Speak To Me", artist: { name: "Julian Lage" } }] },
      track: {
        data: [
          { title: "Speak to Me", artist: { name: "Pink Floyd" }, album: { title: "The Dark Side of the Moon" } },
          { title: "Like That", artist: { name: "Doja Cat" }, album: { title: "Hot Pink" } },
          { title: "Speak to Me (2023 Remaster)", artist: { name: "Pink Floyd" }, album: { title: "The Dark Side Of The Moon (50th Anniversary)" } }
        ]
      }
    }));

    expect(hits).toEqual([
      { artistName: "Julian Lage", albumTitle: "Speak To Me" },
      { artistName: "Pink Floyd", albumTitle: "The Dark Side of the Moon", songTitle: "Speak to Me" }
    ]);
  });

  it("interleaves album and song hits by rank", async () => {
    const hits = await searchPopularReleases("speak to me", 3, fakeFetch({
      album: {
        data: [
          { title: "Speak to Me", artist: { name: "David Teems" } },
          { title: "Speak To Me", artist: { name: "Julian Lage" } }
        ]
      },
      track: { data: [{ title: "Speak to Me", artist: { name: "Pink Floyd" }, album: { title: "The Dark Side of the Moon" } }] }
    }));

    expect(hits.map((hit) => hit.artistName)).toEqual(["David Teems", "Pink Floyd", "Julian Lage"]);
  });

  it("returns nothing when Deezer is unavailable", async () => {
    expect(await searchPopularReleases("anything", 3, fakeFetch({}))).toEqual([]);
  });

  it("keeps artist names close to the search and drops Deezer's fuzzy extras", () => {
    expect(isCloseArtistName("P!nk", "pink")).toBe(true);
    expect(isCloseArtistName("Pink Floyd", "pink")).toBe(true);
    expect(isCloseArtistName("Ed Sheeran", "pink")).toBe(false);
    // one-character tolerance only for terms of 4+ characters
    expect(isCloseArtistName("U3", "u2")).toBe(false);
  });

  it("returns close popular artist names in Deezer's order", async () => {
    const fetchJson = (async <T>(): Promise<T | null> =>
      ({ data: [{ name: "P!nk" }, { name: "Ed Sheeran" }, { name: "Pink Floyd" }] }) as T) as Parameters<typeof searchPopularArtists>[2];

    expect(await searchPopularArtists("pink", 3, fetchJson)).toEqual(["P!nk", "Pink Floyd"]);
  });
});
