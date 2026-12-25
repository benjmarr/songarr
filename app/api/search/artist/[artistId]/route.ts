import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { jsonError, jsonOk } from "@/lib/http";
import { withOptimizedImageUrls, withOptimizedImageUrlsForMany } from "@/lib/images";
import { LidarrClient } from "@/lib/lidarr/client";
import { withLibraryStatus } from "@/lib/lidarr/library-status";
import { enforceSearchRateLimit } from "@/lib/search/rate-limit";
import { getRuntimeConfig } from "@/lib/settings/store";

export async function GET(req: NextRequest, { params }: { params: Promise<{ artistId: string }> }) {
  try {
    const user = await requireUser(req);
    const limit = await enforceSearchRateLimit(user);
    if (!limit.allowed) {
      return jsonError(`Too many search requests. Retry in ${limit.retryAfterSec}s`, 429);
    }

    const { artistId } = await params;
    if (!artistId) {
      return jsonError("Artist ID is required", 400);
    }

    const config = await getRuntimeConfig();
    if (!config.lidarrUrl || !config.lidarrApiKey) {
      return jsonError("Lidarr is not configured", 500);
    }

    const lidarr = new LidarrClient(config.lidarrUrl, config.lidarrApiKey, config.debugMode);

    const url = new URL(req.url);
    const artistName = url.searchParams.get("artistName") || undefined;

    const artist = await lidarr.getArtistByForeignId(artistId, artistName);
    if (!artist) {
      return jsonError("Artist not found", 404);
    }

    const releases = await lidarr.getGroupedReleasesByArtistForeignId(
      artistId,
      artistName,
      artist,
      config.lidarrMetadataProfileId
    );

    const [mappedAlbums, mappedSingles] = await Promise.all([
      withLibraryStatus(lidarr, releases.albums, artist.artistName),
      withLibraryStatus(lidarr, releases.singles, artist.artistName)
    ]);
    const trackedCount = [...mappedAlbums, ...mappedSingles].filter((album) => album.isTracked).length;
    const availableCount = [...mappedAlbums, ...mappedSingles].filter((album) => album.hasFiles).length;

    return jsonOk({
      artist: await withOptimizedImageUrls(artist),
      albums: await withOptimizedImageUrlsForMany(mappedAlbums),
      singles: await withOptimizedImageUrlsForMany(mappedSingles),
      trackedCount,
      availableCount
    });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to get artist details", status);
  }
}
