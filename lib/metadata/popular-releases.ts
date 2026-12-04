import { defaultFetchJson, type FetchJson } from "@/lib/metadata/covers";

// Deezer's public search is ranked by popularity, which Lidarr's lookup is not, and it can find
// songs (Lidarr 3's /song/lookup is gone). It only picks which releases to show: Lidarr still
// supplies the MusicBrainz IDs needed to request them.

type DeezerArtist = { name?: string };
type DeezerAlbum = { title?: string; artist?: DeezerArtist };
type DeezerTrack = { title?: string; artist?: DeezerArtist; album?: { title?: string } };
type DeezerSearch<T> = { data?: T[] };

export type PopularRelease = {
  artistName: string;
  albumTitle: string;
  songTitle?: string;
};

export const normalizeReleaseText = (value: string | undefined): string =>
  (value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Strips edition decorations such as "(50th Anniversary) [2023 Remaster]" and " - Single"
export const cleanReleaseTitle = (title: string): string =>
  title
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+-\s+(single|ep)$/i, "")
    .trim();

// exactTitle: compare the release title as-is, so "Album (demos)" does not stand in for "Album"
export const isSameRelease = (
  release: { artistName?: string; title?: string },
  popular: Pick<PopularRelease, "artistName" | "albumTitle">,
  exactTitle = false
): boolean =>
  normalizeReleaseText(release.artistName) === normalizeReleaseText(popular.artistName) &&
  normalizeReleaseText(exactTitle ? release.title : cleanReleaseTitle(release.title ?? "")) ===
    normalizeReleaseText(popular.albumTitle);

const withoutLeadingThe = (value: string) => value.replace(/^the /, "");

export const isExactTitleMatch = (title: string | undefined, term: string): boolean => {
  const normalizedTerm = withoutLeadingThe(normalizeReleaseText(term));
  return normalizedTerm.length > 0 && withoutLeadingThe(normalizeReleaseText(cleanReleaseTitle(title ?? ""))) === normalizedTerm;
};

const titleMatches = (title: string, term: string): boolean => {
  const normalizedTerm = normalizeReleaseText(term);
  return normalizedTerm.length > 0 && normalizeReleaseText(title).includes(normalizedTerm);
};

export const searchPopularReleases = async (
  term: string,
  limitPerKind = 3,
  fetchJson: FetchJson = defaultFetchJson
): Promise<PopularRelease[]> => {
  const query = encodeURIComponent(term);
  const [albums, tracks] = await Promise.all([
    fetchJson<DeezerSearch<DeezerAlbum>>(`https://api.deezer.com/search/album?limit=10&q=${query}`),
    fetchJson<DeezerSearch<DeezerTrack>>(`https://api.deezer.com/search/track?limit=10&q=${query}`)
  ]);

  const albumHits = (albums?.data ?? [])
    .filter((album) => album.title && album.artist?.name && titleMatches(album.title, term))
    .slice(0, limitPerKind)
    .map((album) => ({
      artistName: album.artist?.name as string,
      albumTitle: cleanReleaseTitle(album.title as string)
    }));
  const songHits = (tracks?.data ?? [])
    .filter((track) => track.title && track.artist?.name && track.album?.title && titleMatches(track.title, term))
    .slice(0, limitPerKind)
    .map((track) => ({
      artistName: track.artist?.name as string,
      albumTitle: cleanReleaseTitle(track.album?.title as string),
      songTitle: track.title as string
    }));

  // Interleave by Deezer rank so a hugely popular song is not listed after obscure albums
  const interleaved: PopularRelease[] = [];
  for (let index = 0; index < Math.max(albumHits.length, songHits.length); index += 1) {
    if (albumHits[index]) interleaved.push(albumHits[index]);
    if (songHits[index]) interleaved.push(songHits[index]);
  }

  const seen = new Set<string>();
  return interleaved.filter((hit) => {
    const key = `${normalizeReleaseText(hit.artistName)}:${normalizeReleaseText(hit.albumTitle)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const compactName = (value: string) => normalizeReleaseText(value).replace(/ /g, "");

const editDistance = (left: string, right: string): number => {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[right.length];
};

// Deezer's artist search is fuzzy ("pink" also returns Ed Sheeran), so keep only names close to the
// search: containing it ("Pink Floyd") or one character off ("P!nk")
export const isCloseArtistName = (name: string, term: string): boolean => {
  const compactTerm = compactName(term);
  const compact = compactName(name);
  if (!compactTerm || !compact) return false;
  return compact.includes(compactTerm) || (compactTerm.length >= 4 && editDistance(compact, compactTerm) <= 1);
};

export const searchPopularArtists = async (
  term: string,
  limit = 3,
  fetchJson: FetchJson = defaultFetchJson
): Promise<string[]> => {
  const artists = await fetchJson<DeezerSearch<DeezerArtist>>(
    `https://api.deezer.com/search/artist?limit=10&q=${encodeURIComponent(term)}`
  );
  return (artists?.data ?? [])
    .map((artist) => artist.name)
    .filter((name): name is string => Boolean(name) && isCloseArtistName(name as string, term))
    .slice(0, limit);
};
