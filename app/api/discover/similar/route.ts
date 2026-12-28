import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { streamSimilarArtists } from "@/lib/discover/similar";
import { jsonError } from "@/lib/http";
import { ndjsonResponse } from "@/lib/http/ndjson-response";
import { LidarrClient } from "@/lib/lidarr/client";
import { enforceSearchRateLimit } from "@/lib/search/rate-limit";
import { getRuntimeConfig } from "@/lib/settings/store";

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req);
    const limit = await enforceSearchRateLimit(user);
    if (!limit.allowed) {
      return jsonError(`Too many search requests. Retry in ${limit.retryAfterSec}s`, 429);
    }

    const config = await getRuntimeConfig();
    if (!config.lidarrUrl || !config.lidarrApiKey) {
      return jsonError("Lidarr is not configured", 500);
    }

    const lidarr = new LidarrClient(config.lidarrUrl, config.lidarrApiKey);
    return ndjsonResponse(
      (send) => streamSimilarArtists(user.id, lidarr, send),
      () => ({ error: "Couldn't load similar artists" })
    );
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Couldn't load similar artists", status);
  }
}
