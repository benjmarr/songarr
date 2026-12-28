import { createHash } from "crypto";
import { RequestStatus } from "@prisma/client";
import { readJsonCache, writeJsonCache } from "@/lib/cache/json-cache";
import { prisma } from "@/lib/db/prisma";
import { buildSignedImageUrl } from "@/lib/images";
import type { FetchJson } from "@/lib/metadata/covers";
import { getPopularArtistPicks, getSimilarArtistPicks, type SimilarPick } from "@/lib/metadata/deezer-discovery";
import { normalizeReleaseText } from "@/lib/metadata/popular-releases";

const SEED_COUNT = 5;
const DAY_MS = 24 * 60 * 60_000;
const PICKS_CACHE = "discover:similar-picks";
const ARTIST_ID_CACHE = "discover:artist-id";

const distinctByName = (names: string[]) => {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = normalizeReleaseText(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const dailyRank = (day: string, name: string) => createHash("sha1").update(`${day}:${normalizeReleaseText(name)}`).digest("hex");

export const chooseSimilarSeeds = (recentRequestArtists: string[], libraryArtists: string[], day: string) => {
  const requested = distinctByName(recentRequestArtists);
  if (requested.length) return { title: "Similar to what you've requested", seeds: requested.slice(0, SEED_COUNT) };
  const library = distinctByName(libraryArtists);
  if (library.length) {
    // A fresh 5 each day, the same 5 all that day
    const seeds = [...library].sort((a, b) => dailyRank(day, a).localeCompare(dailyRank(day, b))).slice(0, SEED_COUNT);
    return { title: "Because your library has…", seeds };
  }
  return { title: "Popular right now", seeds: [] as string[] };
};

type ArtistLookup = {
  getAllArtists(): Promise<Array<{ artistName?: string }>>;
  searchArtists(term: string): Promise<Array<{ artistName?: string; foreignArtistId?: string }>>;
};

const findArtistId = async (lidarr: ArtistLookup, name: string): Promise<string | null> => {
  const key = normalizeReleaseText(name);
  const match = (await lidarr.searchArtists(name)).find((artist) => normalizeReleaseText(artist.artistName) === key);
  return match?.foreignArtistId ?? null;
};

// First line: names and pictures (and IDs already known). Then one line per artist as Lidarr finds it.
export const streamSimilarArtists = async (
  userId: string,
  lidarr: ArtistLookup,
  send: (line: unknown) => Promise<void>,
  fetchJson?: FetchJson
) => {
  const [requests, library] = await Promise.all([
    prisma.request.findMany({
      where: { requestedById: userId, status: { not: RequestStatus.REJECTED } },
      orderBy: { createdAt: "desc" },
      select: { artistName: true },
      take: 50
    }),
    lidarr.getAllArtists().catch(() => [])
  ]);
  const libraryNames = library.map((artist) => artist.artistName).filter((name): name is string => Boolean(name));
  const { title, seeds } = chooseSimilarSeeds(
    requests.map((request) => request.artistName),
    libraryNames,
    new Date().toISOString().slice(0, 10)
  );

  const picksKey = seeds.map(normalizeReleaseText).join("|") || "popular";
  let picks = await readJsonCache<SimilarPick[]>(PICKS_CACHE, picksKey);
  if (!picks) {
    picks = seeds.length ? await getSimilarArtistPicks(seeds, libraryNames, fetchJson) : await getPopularArtistPicks(fetchJson);
    if (picks.length) await writeJsonCache(PICKS_CACHE, picksKey, picks, DAY_MS);
  }

  const known = await Promise.all(picks.map((pick) => readJsonCache<string>(ARTIST_ID_CACHE, normalizeReleaseText(pick.name))));
  const artists = await Promise.all(
    picks.map(async (pick, index) => {
      const image = await buildSignedImageUrl(pick.picture);
      // "" means Lidarr couldn't find it recently: send null so the card searches instead
      const id = known[index];
      return { name: pick.name, ...(image ? { image } : {}), ...(id !== undefined ? { foreignArtistId: id || null } : {}) };
    })
  );
  await send({ title, artists });

  await Promise.all(
    picks.map(async (pick, index) => {
      if (known[index] !== undefined) return;
      try {
        const foreignArtistId = await findArtistId(lidarr, pick.name);
        // Found: a week. Not found: a day, so the home page doesn't ask again on every visit
        await writeJsonCache(ARTIST_ID_CACHE, normalizeReleaseText(pick.name), foreignArtistId ?? "", foreignArtistId ? 7 * DAY_MS : DAY_MS);
        await send({ name: pick.name, foreignArtistId });
      } catch {
        await send({ name: pick.name, foreignArtistId: null }); // Lidarr unreachable: not remembered, tried again next visit
      }
    })
  );
};
