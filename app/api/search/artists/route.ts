import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { jsonError, jsonOk } from "@/lib/http";
import { withOptimizedImageUrlsForMany } from "@/lib/images";
import { LidarrClient, type LidarrDiscoverSearchResult } from "@/lib/lidarr/client";
import { enforceSearchRateLimit } from "@/lib/search/rate-limit";
import { getRuntimeConfig } from "@/lib/settings/store";

const normalizeText = (value: string | undefined) => value?.trim().toLowerCase() ?? "";
const LIDARR_SEARCH_ERROR_MESSAGE = "Lidarr search failed. Check Lidarr logs for details.";

const isLidarrApiError = (error: unknown): boolean =>
  error instanceof Error && error.message.startsWith("Lidarr API error");

type AlbumWithStatus = {
  title: string;
  artistName: string;
  foreignAlbumId?: string;
  foreignArtistId?: string;
  releaseGroup?: "album" | "single";
  releaseDate?: string;
  overview?: string;
  images?: Array<{ coverType?: string; remoteUrl?: string; url?: string }>;
  isTracked?: boolean;
  hasFiles?: boolean;
};

// "Requested" and "have it" come from the live library on every send, never from the saved search
const withRequestStatus = async (lidarr: LidarrClient, results: LidarrDiscoverSearchResult) => {
  const trackedAlbums = await lidarr.getAllAlbums();
  const trackedByForeignId = new Map(
    trackedAlbums
      .filter((album) => album.foreignAlbumId)
      .map((album) => [album.foreignAlbumId as string, album])
  );
  const trackedByName = new Map(
    trackedAlbums.map((album) => [
      `${normalizeText(album.artist?.artistName)}:${normalizeText(album.title)}`,
      album
    ])
  );
  const relevantTrackedAlbums = [...results.albums, ...results.singles]
    .map((album) =>
      album.foreignAlbumId
        ? trackedByForeignId.get(album.foreignAlbumId)
        : trackedByName.get(`${normalizeText(album.artistName)}:${normalizeText(album.title)}`)
    )
    .filter((album): album is NonNullable<typeof album> => Boolean(album));
  const fallbackTrackedAlbums = relevantTrackedAlbums.filter((album) =>
    lidarr.albumNeedsFileCountFallback(album)
  );
  const fileCounts = await lidarr.getAlbumFileCounts(fallbackTrackedAlbums.map((album) => album.id));

  const mapStatus = (album: typeof results.albums[number]): AlbumWithStatus => ({
    ...album,
    ...(function resolveStatus() {
      const trackedAlbum = album.foreignAlbumId
        ? trackedByForeignId.get(album.foreignAlbumId)
        : trackedByName.get(`${normalizeText(album.artistName)}:${normalizeText(album.title)}`);

      return {
        isTracked: trackedAlbum?.monitored === true,
        hasFiles: trackedAlbum
          ? lidarr.isAlbumFullyAvailable(trackedAlbum, fileCounts[trackedAlbum.id] ?? 0)
          : false
      };
    })()
  });

  const albumsWithStatus: AlbumWithStatus[] = results.albums.map(mapStatus);
  const singlesWithStatus: AlbumWithStatus[] = results.singles.map(mapStatus);


  return {
    artists: await withOptimizedImageUrlsForMany(results.artists),
    albums: await withOptimizedImageUrlsForMany(albumsWithStatus),
    singles: await withOptimizedImageUrlsForMany(singlesWithStatus)
  };
};

const toUserFacingError = (error: unknown) =>
  isLidarrApiError(error)
    ? LIDARR_SEARCH_ERROR_MESSAGE
    : error instanceof Error ? error.message : "Failed to search discovery results";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req);
    const limit = await enforceSearchRateLimit(user);
    if (!limit.allowed) {
      return jsonError(`Too many search requests. Retry in ${limit.retryAfterSec}s`, 429);
    }

    const query = req.nextUrl.searchParams.get("q")?.trim();
    if (!query || query.length < 2) {
      return jsonOk({ artists: [], albums: [], singles: [] });
    }

    const config = await getRuntimeConfig();
    if (!config.lidarrUrl || !config.lidarrApiKey) {
      return jsonError("Lidarr is not configured", 500);
    }

    const lidarr = new LidarrClient(config.lidarrUrl, config.lidarrApiKey);
    const encoder = new TextEncoder();
    // One line of JSON per stage: saved or Lidarr's artists first, then releases, then Deezer's picks
    let open = true;
    // One line of JSON per stage: saved or Lidarr's artists first, then releases, then Deezer's picks
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const write = (line: unknown) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
          } catch {
            open = false;
          }
        };
        // Not awaited: the stream starts flowing now, and the refresh still finishes and saves if the browser leaves
        void lidarr
          .streamDiscover(query, config.lidarrMetadataProfileId, async (results) => write(await withRequestStatus(lidarr, results)))
          .catch((error) => write({ error: toUserFacingError(error) }))
          .finally(() => {
            if (!open) return;
            open = false;
            controller.close();
          });
      },
      cancel() {
        open = false; // a newer search replaced this one
      }
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no"
      }
    });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(toUserFacingError(error), status);
  }
}
