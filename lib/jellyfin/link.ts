// Jellyfin's search rather than the album page: when Lidarr reports "ready", Jellyfin often hasn't scanned the files yet
export const jellyfinSearchUrl = (publicUrl: string | null | undefined, term: string): string | null => {
  const base = publicUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/web/#/search?query=${encodeURIComponent(term)}` : null;
};
