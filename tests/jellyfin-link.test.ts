import { describe, expect, it } from "vitest";
import { jellyfinSearchUrl } from "@/lib/jellyfin/link";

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
