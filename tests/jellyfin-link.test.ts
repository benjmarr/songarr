import { beforeEach, describe, expect, it, vi } from "vitest";
import { findJellyfinLink, jellyfinSearchUrl } from "@/lib/jellyfin/link";

describe("jellyfinSearchUrl", () => {
  it("opens Jellyfin's search for the album (its page may not exist until Jellyfin scans the new files)", () => {
    expect(jellyfinSearchUrl("https://jellyfin.example.com/", "Pump")).toBe("https://jellyfin.example.com/web/#/search?query=Pump");
  });

  it("keeps a path the server is hosted under, and encodes the search", () => {
    expect(jellyfinSearchUrl("https://example.com/jellyfin", "Rock & Roll / Ü")).toBe(
      "https://example.com/jellyfin/web/#/search?query=Rock%20%26%20Roll%20%2F%20%C3%9C"
    );
  });

  it("gives no link when no address is set", () => {
    expect(jellyfinSearchUrl(null, "Pump")).toBeNull();
    expect(jellyfinSearchUrl("  ", "Pump")).toBeNull();
  });
});

describe("findJellyfinLink", () => {
  const config = { jellyfinUrl: "http://jf.home:8096", jellyfinApiKey: "key", jellyfinPublicUrl: "https://jf.example" };
  const reply = (items: unknown[]) => new Response(JSON.stringify({ Items: items }), { status: 200 });
  const pump = { Id: "a1", ServerId: "s1", Name: "Pump", AlbumArtist: "Aerosmith" };
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("opens the album's own page when Jellyfin has it", async () => {
    fetchMock.mockResolvedValue(reply([{ ...pump, Id: "x", AlbumArtist: "Someone Else" }, pump]));
    expect(await findJellyfinLink(config, "aerosmith", "pump")).toBe("https://jf.example/web/#/details?id=a1&serverId=s1");
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin).toBe("http://jf.home:8096");
    expect(url.searchParams.get("IncludeItemTypes")).toBe("MusicAlbum");
    expect(url.searchParams.get("SearchTerm")).toBe("pump");
  });

  it("opens the artist's page for a request with no album", async () => {
    fetchMock.mockResolvedValue(reply([{ Id: "r1", ServerId: "s1", Name: "Aerosmith" }]));
    expect(await findJellyfinLink(config, "Aerosmith", null)).toBe("https://jf.example/web/#/details?id=r1&serverId=s1");
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("IncludeItemTypes")).toBe("MusicArtist");
  });

  it("falls back to search when Jellyfin hasn't scanned it yet, or can't be reached", async () => {
    fetchMock.mockResolvedValueOnce(reply([]));
    expect(await findJellyfinLink(config, "Aerosmith", "Pump")).toBe("https://jf.example/web/#/search?query=Pump");
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect(await findJellyfinLink(config, "Aerosmith", "Pump")).toBe("https://jf.example/web/#/search?query=Pump");
  });

  it("gives no link, and asks Jellyfin nothing, when no outside address is set", async () => {
    expect(await findJellyfinLink({ ...config, jellyfinPublicUrl: null }, "Aerosmith", "Pump")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
