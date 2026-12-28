import { defaultFetchJson, type FetchJson } from "@/lib/metadata/covers";
import { cleanReleaseTitle, isCloseArtistName, isSameRelease, normalizeReleaseText } from "@/lib/metadata/popular-releases";

// Deezer only picks what to suggest or play; Lidarr still supplies the IDs needed to request

type DeezerArtist = { id?: number; name?: string; picture_medium?: string };
type DeezerList<T> = { data?: T[] };

export type SimilarPick = { name: string; picture?: string };

const MAX_PICKS = 10;
const API = "https://api.deezer.com";

const toPick = (artist: DeezerArtist): SimilarPick => ({ name: artist.name as string, ...(artist.picture_medium ? { picture: artist.picture_medium } : {}) });

const relatedTo = async (seed: string, fetchJson: FetchJson): Promise<DeezerArtist[]> => {
  const found = await fetchJson<DeezerList<DeezerArtist>>(`${API}/search/artist?limit=5&q=${encodeURIComponent(seed)}`);
  const match = found?.data?.find((artist) => artist.id && artist.name && isCloseArtistName(artist.name, seed));
  if (!match) return [];
  const related = await fetchJson<DeezerList<DeezerArtist>>(`${API}/artist/${match.id}/related?limit=10`);
  return (related?.data ?? []).filter((artist) => artist.name);
};

export const getSimilarArtistPicks = async (
  seeds: string[],
  exclude: string[],
  fetchJson: FetchJson = defaultFetchJson
): Promise<SimilarPick[]> => {
  const lists = await Promise.all(seeds.map((seed) => relatedTo(seed, fetchJson)));
  const skip = new Set([...seeds, ...exclude].map(normalizeReleaseText));
  const picks: SimilarPick[] = [];
  // Each seed's 1st, then each seed's 2nd..., so one seed can't fill the row
  for (let rank = 0; rank < Math.max(0, ...lists.map((list) => list.length)); rank += 1) {
    for (const list of lists) {
      const artist = list[rank];
      const key = artist && normalizeReleaseText(artist.name);
      if (!artist || !key || skip.has(key)) continue;
      skip.add(key);
      picks.push(toPick(artist));
      if (picks.length === MAX_PICKS) return picks;
    }
  }
  return picks;
};

export const getPopularArtistPicks = async (fetchJson: FetchJson = defaultFetchJson): Promise<SimilarPick[]> => {
  const chart = await fetchJson<DeezerList<DeezerArtist>>(`${API}/chart/0/artists?limit=${MAX_PICKS}`);
  return (chart?.data ?? []).filter((artist) => artist.name).slice(0, MAX_PICKS).map(toPick);
};

type DeezerAlbum = { id?: number; title?: string; artist?: { name?: string } };
type DeezerTrack = { title?: string; preview?: string };

export const previewKey = (trackTitle: string) => normalizeReleaseText(cleanReleaseTitle(trackTitle));

// Preview clips are signed and expire, so they're fetched fresh for each album page
export const getDeezerPreviews = async (
  artistName: string,
  albumTitle: string,
  fetchJson: FetchJson = defaultFetchJson
): Promise<Map<string, string>> => {
  const previews = new Map<string, string>();
  const query = encodeURIComponent(`${artistName} ${albumTitle}`);
  const albums = await fetchJson<DeezerList<DeezerAlbum>>(`${API}/search/album?limit=5&q=${query}`);
  const album = albums?.data?.find(
    (candidate) => candidate.id && isSameRelease({ artistName: candidate.artist?.name, title: candidate.title }, { artistName, albumTitle: cleanReleaseTitle(albumTitle) })
  );
  if (!album) return previews;
  const tracks = await fetchJson<DeezerList<DeezerTrack>>(`${API}/album/${album.id}/tracks?limit=100`);
  for (const track of tracks?.data ?? []) {
    if (!track.title || !track.preview) continue;
    // Deezer sometimes joins an intro to the song after it: "Going Down/ Love In An Elevator"
    for (const title of [track.title, ...track.title.split("/")]) {
      const key = previewKey(title);
      if (key && !previews.has(key)) previews.set(key, track.preview);
    }
  }
  return previews;
};
