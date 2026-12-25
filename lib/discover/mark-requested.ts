// After a request succeeds, flip the matching release to tracked so its Request button turns into "Requested"
export const markRequested = <T extends { title: string; foreignAlbumId?: string; isTracked?: boolean }>(
  releases: T[],
  requested: { title: string; foreignAlbumId?: string }
): T[] =>
  releases.map((release) =>
    (requested.foreignAlbumId ? release.foreignAlbumId === requested.foreignAlbumId : release.title === requested.title)
      ? { ...release, isTracked: true }
      : release
  );
