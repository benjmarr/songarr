import { RequestStatus, RequestType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import type { LidarrClient } from "@/lib/lidarr/client";
import { notifyRequestEvent } from "@/lib/notifications/notify";
import { effectiveLimit, type TimeLimitRange } from "@/lib/notifications/time-limit";

const HOUR_MS = 3_600_000;
const REPAIR_SEARCH_EVERY_MS = 24 * HOUR_MS;
// shortcut: in-process memory, so a restart allows one extra search per request; fine for one instance
const lastRepairSearchAt = new Map<string, number>();

// Monitoring an artist lets Lidarr grab every album of it that is marked and missing. Only do it when
// the missing albums are the requested one or others requested through Songarr, never a forgotten back catalogue.
export const monitorArtistForRequest = async (client: LidarrClient, artistId: number, requestedAlbumId: number) => {
  const others = (await client.getAlbumsByArtistId(artistId)).filter(
    (album) => album.id !== requestedAlbumId && album.monitored === true && !client.isAlbumFullyAvailable(album)
  );
  if (others.length > 0) {
    const requested = await prisma.request.findMany({
      where: { lidarrAlbumId: { in: others.map((album) => album.id) }, status: { not: RequestStatus.REJECTED } },
      select: { lidarrAlbumId: true }
    });
    const requestedIds = new Set(requested.map((request) => request.lidarrAlbumId));
    if (others.some((album) => !requestedIds.has(album.id))) return false;
  }
  await client.setArtistsMonitored([artistId]);
  return true;
};

// Lidarr can unmark a requested album (it did after adding a new artist) or leave its artist unmonitored,
// which keeps the album out of Wanted and away from automatic grabbing
const repairLidarrMarks = async (
  client: LidarrClient,
  requestId: string,
  album: NonNullable<Awaited<ReturnType<LidarrClient["getAlbumById"]>>>,
  now: Date
) => {
  if (album.monitored === false) {
    await client.setAlbumsMonitored([album.id], true);
    // Old albums never appear in Lidarr's feed of new releases, so search; but not every run if someone keeps unmarking it
    const last = lastRepairSearchAt.get(requestId);
    if (last === undefined || now.getTime() - last >= REPAIR_SEARCH_EVERY_MS) {
      lastRepairSearchAt.set(requestId, now.getTime());
      await client.triggerAlbumSearch([album.id]);
    }
  }
  if (album.artist?.monitored === false && album.artistId) {
    await monitorArtistForRequest(client, album.artistId, album.id);
  }
};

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
      if (r.status === RequestStatus.SUBMITTED) {
        // A failed repair must not skip the time limit below, or the request never fails and nobody is told
        await repairLidarrMarks(client, r.id, lidarrAlbum, now).catch((error) =>
          console.error("Lidarr repair failed", r.id, error)
        );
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
