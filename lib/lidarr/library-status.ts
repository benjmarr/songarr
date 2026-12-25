import type { LidarrClient } from "@/lib/lidarr/client";

const normalizeText = (value: string | undefined) => value?.trim().toLowerCase() ?? "";

// "Requested" (isTracked) and "have it" (hasFiles) for each release, from the live Lidarr library.
// Matches by release ID, else by artist and title; artist pages pass their artist for releases without one.
export const withLibraryStatus = async <T extends { title: string; foreignAlbumId?: string; artistName?: string }>(
  lidarr: LidarrClient,
  releases: T[],
  fallbackArtistName?: string
): Promise<Array<T & { isTracked: boolean; hasFiles: boolean }>> => {
  const library = await lidarr.getAllAlbums();
  const byForeignId = new Map(library.filter((album) => album.foreignAlbumId).map((album) => [album.foreignAlbumId, album]));
  const byName = new Map(
    library.map((album) => [`${normalizeText(album.artist?.artistName)}:${normalizeText(album.title)}`, album])
  );
  const matches = releases.map((release) =>
    release.foreignAlbumId
      ? byForeignId.get(release.foreignAlbumId)
      : byName.get(`${normalizeText(release.artistName ?? fallbackArtistName)}:${normalizeText(release.title)}`)
  );
  const fileCounts = await lidarr.getAlbumFileCounts(
    matches.filter((album) => album && lidarr.albumNeedsFileCountFallback(album)).map((album) => album!.id)
  );

  return releases.map((release, index) => {
    const album = matches[index];
    return {
      ...release,
      isTracked: album?.monitored === true,
      hasFiles: album ? lidarr.isAlbumFullyAvailable(album, fileCounts[album.id] ?? 0) : false
    };
  });
};
