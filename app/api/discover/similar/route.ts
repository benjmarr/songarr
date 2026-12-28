import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { streamSimilarArtists } from "@/lib/discover/similar";
import { jsonError } from "@/lib/http";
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
    const encoder = new TextEncoder();
    let open = true;
    // Same streaming shape as search: one line of JSON per stage
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = async (line: unknown) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
          } catch {
            open = false;
          }
        };
        void streamSimilarArtists(user.id, lidarr, send)
          .catch(() => send({ error: "Couldn't load similar artists" }))
          .finally(() => {
            if (!open) return;
            open = false;
            controller.close();
          });
      },
      cancel() {
        open = false;
      }
    });

    return new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" }
    });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Couldn't load similar artists", status);
  }
}
