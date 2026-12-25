import { RequestStatus, RequestType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { LidarrClient } from "@/lib/lidarr/client";
import { notifyRequestEvent } from "@/lib/notifications/notify";
import { effectiveLimit, type TimeLimitRange } from "@/lib/notifications/time-limit";

const HOUR_MS = 3_600_000;

const pastLimit = (
  r: { submittedAt: Date | null; createdAt: Date; requestedBy: { timeLimitValue: number; timeLimitUnit: "HOURS" | "DAYS" } },
  range: TimeLimitRange,
  now: Date
) => {
  const limit = effectiveLimit(r.requestedBy.timeLimitValue, r.requestedBy.timeLimitUnit, range);
  const elapsed = now.getTime() - (r.submittedAt ?? r.createdAt).getTime();
  return elapsed >= limit.hours * HOUR_MS ? `Not found after ${limit.label}` : null;
};

export const trackAlbumRequests = async (client: LidarrClient, range: TimeLimitRange, now: Date) => {
  const requests = await prisma.request.findMany({
    where: {
      requestType: RequestType.ALBUM,
      lidarrAlbumId: { gt: 0 },
      OR: [{ status: RequestStatus.SUBMITTED }, { status: RequestStatus.FAILED, stuck: true }]
    },
    include: { requestedBy: { select: { timeLimitValue: true, timeLimitUnit: true } } }
  });

  const completed: string[] = [];
  for (const r of requests) {
    try {
      const lidarrAlbum = await client.getAlbumById(r.lidarrAlbumId!);
      // shortcut: an album deleted from Lidarr never times out, upgrade if that matters
      if (!lidarrAlbum) continue;
      if (client.isAlbumFullyAvailable(lidarrAlbum)) {
        const claim = await prisma.request.updateMany({
          where: { id: r.id, status: r.status },
          data: { status: RequestStatus.COMPLETED, stuck: false, failureReason: null }
        });
        if (claim.count === 1) {
          completed.push(r.id);
          await notifyRequestEvent({ userId: r.requestedById, kind: "ready", artistName: r.artistName, albumTitle: r.albumTitle ?? undefined });
        }
        continue;
      }
      // Lidarr can unmark a requested album (it did after adding a new artist): mark it wanted and search again
      if (r.status === RequestStatus.SUBMITTED && lidarrAlbum.monitored === false) {
        await client.setAlbumsMonitored([lidarrAlbum.id], true);
        await client.triggerAlbumSearch([lidarrAlbum.id]);
      }
      // Artists Songarr added before this fix are unmonitored, which keeps their albums out of Wanted
      if (r.status === RequestStatus.SUBMITTED && lidarrAlbum.artist?.monitored === false && lidarrAlbum.artistId) {
        await client.setArtistsMonitored([lidarrAlbum.artistId]);
      }

      const reason = r.status === RequestStatus.SUBMITTED ? pastLimit(r, range, now) : null;
      if (!reason) continue;
      const claim = await prisma.request.updateMany({
        where: { id: r.id, status: RequestStatus.SUBMITTED },
        data: { status: RequestStatus.FAILED, stuck: true, failureReason: reason }
      });
      if (claim.count === 1) {
        await notifyRequestEvent({ userId: r.requestedById, kind: "failed", artistName: r.artistName, albumTitle: r.albumTitle ?? undefined, reason });
      }
    } catch (error) {
      console.error("Album request tracking failed", r.id, error);
    }
  }
  return completed;
};

export const trackArtistRequests = async (client: LidarrClient, range: TimeLimitRange, now: Date) => {
  const requests = await prisma.request.findMany({
    where: {
      requestType: RequestType.ARTIST,
      lidarrArtistId: { gt: 0 },
      OR: [
        { status: { in: [RequestStatus.SUBMITTED, RequestStatus.COMPLETED] } },
        { status: RequestStatus.FAILED, stuck: true }
      ]
    },
    include: { requestedBy: { select: { timeLimitValue: true, timeLimitUnit: true, artistNotifyMode: true } } }
  });

  for (const r of requests) {
    try {
      const current = r.notifiedAlbumIds;
      const mode = r.requestedBy.artistNotifyMode;
      const albums = await client.getAlbumsByArtistId(r.lidarrArtistId!);
      const fresh = albums.filter((a) => !current.includes(a.id) && client.isAlbumFullyAvailable(a));

      if (fresh.length > 0) {
        const claim = await prisma.request.updateMany({
          where: { id: r.id, notifiedAlbumIds: { equals: current } },
          data: { notifiedAlbumIds: [...current, ...fresh.map((a) => a.id)], status: RequestStatus.COMPLETED, stuck: false, failureReason: null }
        });
        if (claim.count !== 1 || mode === "OFF") continue;
        const toNotify = mode === "FIRST_ALBUM" ? (current.length === 0 ? fresh.slice(0, 1) : []) : fresh;
        for (const a of toNotify) {
          await notifyRequestEvent({ userId: r.requestedById, kind: "ready", artistName: r.artistName, albumTitle: a.title });
        }
        continue;
      }

      const reason = r.status === RequestStatus.SUBMITTED && current.length === 0 ? pastLimit(r, range, now) : null;
      if (!reason) continue;
      const claim = await prisma.request.updateMany({
        where: { id: r.id, status: RequestStatus.SUBMITTED },
        data: { status: RequestStatus.FAILED, stuck: true, failureReason: reason }
      });
      if (claim.count === 1 && mode !== "OFF") {
        await notifyRequestEvent({ userId: r.requestedById, kind: "failed", artistName: r.artistName, reason });
      }
    } catch (error) {
      console.error("Artist request tracking failed", r.id, error);
    }
  }
};
