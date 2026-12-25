import { JellyfinClient } from "@/lib/jellyfin/client";
import type { RuntimeConfig } from "@/lib/settings/store";

// Jellyfin's search rather than the album page: when Lidarr reports "ready", Jellyfin often hasn't scanned the files yet
export const jellyfinSearchUrl = (publicUrl: string | null | undefined, term: string): string | null => {
  const base = publicUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/web/#/search?query=${encodeURIComponent(term)}` : null;
};

const same = (a: string | undefined, b: string) => a?.trim().toLowerCase() === b.trim().toLowerCase();

// The album's (or, with no album, the artist's) own Jellyfin page; search when Jellyfin hasn't scanned it yet or can't be reached
export const findJellyfinLink = async (
  config: Pick<RuntimeConfig, "jellyfinUrl" | "jellyfinApiKey" | "jellyfinPublicUrl">,
  artistName: string,
  albumTitle?: string | null
): Promise<string | null> => {
  const search = jellyfinSearchUrl(config.jellyfinPublicUrl, albumTitle ?? artistName);
  if (!search || !config.jellyfinUrl || !config.jellyfinApiKey) return search;
  try {
    const client = new JellyfinClient(config.jellyfinUrl, config.jellyfinApiKey);
    const items = albumTitle
      ? (await client.searchMusic("MusicAlbum", albumTitle)).filter((i) => same(i.Name, albumTitle) && same(i.AlbumArtist, artistName))
      : (await client.searchMusic("MusicArtist", artistName)).filter((i) => same(i.Name, artistName));
    const item = items[0];
    if (!item) return search;
    const base = config.jellyfinPublicUrl!.trim().replace(/\/+$/, "");
    return `${base}/web/#/details?id=${encodeURIComponent(item.Id)}&serverId=${encodeURIComponent(item.ServerId)}`;
  } catch {
    return search;
  }
};
