import { Prisma, RequestStatus, RequestType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { LidarrClient } from "@/lib/lidarr/client";
import { assertUnderRequestLimit } from "@/lib/requests/limit";
import { notifyRequestEvent } from "@/lib/notifications/notify";
import { getRuntimeConfig } from "@/lib/settings/store";
import { monitorArtistForRequest, trackAlbumRequests, trackArtistRequests } from "@/lib/requests/tracking";

export type CreateArtistRequestInput = {
  requestedById: string;
  artistName: string;
  foreignArtistId?: string;
  mbid?: string;
};

export type CreateAlbumRequestInput = {
  requestedById: string;
  artistName: string;
  albumTitle: string;
  foreignArtistId?: string;
  foreignAlbumId?: string;
};

const ACTIVE_STATUSES: RequestStatus[] = [
  RequestStatus.PENDING,
  RequestStatus.APPROVED,
  RequestStatus.SUBMITTED,
  RequestStatus.ALREADY_EXISTS
];

// A stuck FAILED request is still being tracked, so it blocks duplicates too
const DUPLICATE_BLOCKING: Prisma.RequestWhereInput[] = [
  { status: { in: ACTIVE_STATUSES } },
  { status: RequestStatus.FAILED, stuck: true }
];

const REQUEST_SYNC_COOLDOWN_MS = 15_000;

let lastSubmittedAlbumRequestSyncAt = 0;
let submittedAlbumRequestSyncPromise: Promise<string[]> | null = null;

const timeLimitRange = (config: { timeLimitMinHours: number; timeLimitMaxDays: number }) => ({
  minHours: config.timeLimitMinHours,
  maxDays: config.timeLimitMaxDays
});

const getLidarrClientOrThrow = async () => {
  const config = await getRuntimeConfig();
  if (!config.lidarrUrl || !config.lidarrApiKey) {
    throw new Error("Lidarr is not configured");
  }

  return {
    client: new LidarrClient(config.lidarrUrl, config.lidarrApiKey),
    config
  };
};

// Serialises the duplicate check and insert per release, so two identical requests at once can't both pass the check
const lockRelease = (tx: Prisma.TransactionClient, key: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

const hasDuplicateArtistRequest = async (tx: Prisma.TransactionClient, foreignArtistId?: string) => {
  if (!foreignArtistId) return null;

  return tx.request.findFirst({
    where: {
      requestType: RequestType.ARTIST,
      foreignArtistId,
      OR: DUPLICATE_BLOCKING
    }
  });
};

const hasDuplicateAlbumRequest = async (tx: Prisma.TransactionClient, input: {
  foreignAlbumId?: string;
  artistName: string;
  albumTitle: string;
}) => {
  if (input.foreignAlbumId) {
    return tx.request.findFirst({
      where: {
        requestType: RequestType.ALBUM,
        foreignAlbumId: input.foreignAlbumId,
        OR: DUPLICATE_BLOCKING
      }
    });
  }

  return tx.request.findFirst({
    where: {
      requestType: RequestType.ALBUM,
      artistName: input.artistName,
      albumTitle: input.albumTitle,
      OR: DUPLICATE_BLOCKING
    }
  });
};

const positiveNumber = (value?: number | null) =>
  typeof value === "number" && value > 0 ? value : undefined;

const nonEmptyText = (value?: string | null) =>
  typeof value === "string" && value.trim().length > 0 ? value : undefined;

const toInputJsonValue = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

const normalizeIdentity = (value?: string | null) =>
  (value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const matchesRequestedAlbum = (
  album: {
    title?: string;
    artistName?: string;
    foreignAlbumId?: string;
    foreignArtistId?: string;
  },
  input: {
    artistName: string;
    albumTitle: string;
    foreignArtistId?: string;
    foreignAlbumId?: string;
  }
) => {
  if (input.foreignAlbumId && album.foreignAlbumId === input.foreignAlbumId) {
    return true;
  }

  const sameTitle = normalizeIdentity(album.title) === normalizeIdentity(input.albumTitle);
  const sameArtist = normalizeIdentity(album.artistName) === normalizeIdentity(input.artistName);
  const sameForeignArtist = !input.foreignArtistId || album.foreignArtistId === input.foreignArtistId;

  return sameTitle && sameArtist && sameForeignArtist;
};

const resolveRequestedAlbum = async (
  client: LidarrClient,
  input: {
    artistName: string;
    albumTitle: string;
    foreignArtistId?: string;
    foreignAlbumId?: string;
  },
  lidarrArtistId?: number
) => {
  if (lidarrArtistId && lidarrArtistId > 0) {
    const trackedArtistAlbums = await client.getAlbumsByArtistId(lidarrArtistId);
    const trackedMatch = trackedArtistAlbums.find((album) => matchesRequestedAlbum(album, input));

    if (trackedMatch?.id) {
      return await client.getAlbumById(trackedMatch.id) ?? trackedMatch;
    }
  }

  if (input.foreignAlbumId) {
    const byForeignId = await client.getExistingAlbumByForeignId(input.foreignAlbumId);
    if (byForeignId) {
      return byForeignId;
    }
  }

  if (!input.foreignArtistId) {
    return null;
  }

  const artistAlbums = await client.getAlbumsByArtistForeignId(input.foreignArtistId, input.artistName);
  const match = artistAlbums.find((album) => matchesRequestedAlbum(album, input));

  if (match?.id) {
    return await client.getAlbumById(match.id) ?? match;
  }

  if (match?.foreignAlbumId) {
    return await client.getExistingAlbumByForeignId(match.foreignAlbumId);
  }

  return null;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const resolveRequestedAlbumWithRetries = async (
  client: LidarrClient,
  input: {
    artistName: string;
    albumTitle: string;
    foreignArtistId?: string;
    foreignAlbumId?: string;
  },
  lidarrArtistId?: number
) => {
  const delays = [0, 150, 300, 600, 900];

  for (const delayMs of delays) {
    if (delayMs > 0) {
      await wait(delayMs);
    }

    const resolved = await resolveRequestedAlbum(client, input, lidarrArtistId);
    if (resolved?.id) {
      return resolved;
    }
  }

  return null;
};

export const syncSubmittedAlbumRequests = async () => {
  const { client, config } = await getLidarrClientOrThrow();
  // Client calls return null/[] when Lidarr is down; never time requests out then
  if (!(await client.isAvailable())) return [];
  return trackAlbumRequests(client, timeLimitRange(config), new Date());
};

export const runRequestTracking = async (now = new Date()) => {
  const { client, config } = await getLidarrClientOrThrow();
  if (!(await client.isAvailable())) return;
  const range = timeLimitRange(config);
  await trackAlbumRequests(client, range, now);
  await trackArtistRequests(client, range, now);
};

export const syncSubmittedAlbumRequestsIfStale = async () => {
  const now = Date.now();
  if (submittedAlbumRequestSyncPromise) {
    return submittedAlbumRequestSyncPromise;
  }

  if (now - lastSubmittedAlbumRequestSyncAt < REQUEST_SYNC_COOLDOWN_MS) {
    return [];
  }

  submittedAlbumRequestSyncPromise = syncSubmittedAlbumRequests()
    .then((result) => {
      lastSubmittedAlbumRequestSyncAt = Date.now();
      return result;
    })
    .finally(() => {
      submittedAlbumRequestSyncPromise = null;
    });

  return submittedAlbumRequestSyncPromise;
};

const submitArtistToLidarr = async (input: {
  artistName: string;
  foreignArtistId?: string;
  mbid?: string;
}) => {
  const { client, config } = await getLidarrClientOrThrow();
  const defaults = await client.getEffectiveAddDefaults({
    rootFolderPath: config.lidarrRootFolder,
    qualityProfileId: config.lidarrQualityProfileId,
    metadataProfileId: config.lidarrMetadataProfileId
  });

  if (!defaults.rootFolderPath || !defaults.qualityProfileId) {
    throw new Error("Lidarr root folder and quality profile are required");
  }

  if (input.foreignArtistId) {
    const existing = await client.getExistingArtistByForeignId(input.foreignArtistId);
    if (existing) {
      return { exists: true, lidarrArtistId: existing.id, payload: existing };
    }
  }

  const created = await client.addArtist({
    artistName: input.artistName,
    foreignArtistId: input.foreignArtistId,
    mbid: input.mbid,
    qualityProfileId: defaults.qualityProfileId,
    metadataProfileId: defaults.metadataProfileId,
    rootFolderPath: defaults.rootFolderPath,
    monitorMode: config.lidarrMonitorMode
  });

  return { exists: false, lidarrArtistId: created.id, payload: created };
};

const submitAlbumToLidarr = async (input: {
  artistName: string;
  albumTitle: string;
  foreignArtistId?: string;
  foreignAlbumId?: string;
}) => {
  const { client, config } = await getLidarrClientOrThrow();
  let existingArtist = input.foreignArtistId
    ? await client.getExistingArtistByForeignId(input.foreignArtistId)
    : null;
  const defaults = await client.getEffectiveAddDefaults({
    rootFolderPath: nonEmptyText(existingArtist?.rootFolderPath) ?? config.lidarrRootFolder,
    qualityProfileId: positiveNumber(existingArtist?.qualityProfileId) ?? config.lidarrQualityProfileId,
    metadataProfileId: positiveNumber(existingArtist?.metadataProfileId) ?? config.lidarrMetadataProfileId
  });
  // Best effort: the album is already marked and searched, and tracking retries the artist later
  const monitorExistingArtist = async (albumId: number) => {
    if (existingArtist?.monitored !== false) return;
    await monitorArtistForRequest(client, existingArtist.id, albumId).catch((error) =>
      console.error("Monitoring artist in Lidarr failed", existingArtist?.id, error)
    );
  };
  const qualityProfileId = defaults.qualityProfileId;
  const metadataProfileId = defaults.metadataProfileId;
  const rootFolderPath = defaults.rootFolderPath;

  if (input.foreignAlbumId) {
    const existingAlbum = await client.getExistingAlbumByForeignId(input.foreignAlbumId);
    if (existingAlbum) {
      const wasAlreadyMonitored = existingAlbum.monitored === true;
      await client.setAlbumsMonitored([existingAlbum.id], true);
      await client.triggerAlbumSearch([existingAlbum.id]);
      await monitorExistingArtist(existingAlbum.id);

      return {
        exists: wasAlreadyMonitored,
        lidarrArtistId: existingArtist?.id,
        lidarrAlbumId: existingAlbum.id,
        payload: existingAlbum
      };
    }
  }

  if (!existingArtist && (!qualityProfileId || !rootFolderPath)) {
    throw new Error("Lidarr root folder and quality profile are required");
  }

  if (!existingArtist) {
    existingArtist = await client.addArtist({
      artistName: input.artistName,
      foreignArtistId: input.foreignArtistId,
      qualityProfileId: qualityProfileId!,
      metadataProfileId,
      rootFolderPath: rootFolderPath!,
      // Lidarr forces the artist unmonitored when this is "none", whatever "monitored" says. With an album
      // list Lidarr ignores this for albums, so "unknown" keeps the artist monitored and only the list wanted.
      // No list (no album ID): stay on "none" so nothing else gets wanted; tracking monitors the artist later.
      monitorMode: input.foreignAlbumId ? "unknown" : "none",
      // Lidarr applies monitorMode to every album once the artist finishes loading, which
      // unmarked the requested album a few seconds after we marked it; listing it here keeps it wanted
      albumsToMonitor: input.foreignAlbumId ? [input.foreignAlbumId] : [],
      // Lidarr's Wanted list and automatic grabbing skip albums whose artist isn't monitored
      monitored: true,
      monitorNewItems: "none",
      searchForMissingAlbums: false
    });
  }

  const resolvedAlbum = await resolveRequestedAlbumWithRetries(client, input, existingArtist?.id);

  if (!resolvedAlbum?.id) {
    throw new Error("Selected Lidarr release could not be resolved for monitoring");
  }

  await client.setAlbumsMonitored([resolvedAlbum.id], true);
  await client.triggerAlbumSearch([resolvedAlbum.id]);
  await monitorExistingArtist(resolvedAlbum.id);

  return {
    exists: false,
    lidarrArtistId: existingArtist?.id,
    lidarrAlbumId: resolvedAlbum.id,
    payload: resolvedAlbum
  };
};

export const createArtistRequest = async (input: CreateArtistRequestInput) => {
  const claim = await prisma.$transaction(async (tx) => {
    await lockRelease(tx, `artist:${input.foreignArtistId ?? input.artistName}`);
    const duplicate = await hasDuplicateArtistRequest(tx, input.foreignArtistId);
    if (duplicate) return { duplicate };

    const { requestAutoApprove, defaultRequestLimit } = await getRuntimeConfig();
    // Per person, because the release lock doesn't stop different releases all passing the count at once
    await lockRelease(tx, `limit:${input.requestedById}`);
    await assertUnderRequestLimit(tx, input.requestedById, defaultRequestLimit);
    const created = await tx.request.create({
      data: {
        requestType: RequestType.ARTIST,
        requestedById: input.requestedById,
        artistName: input.artistName,
        foreignArtistId: input.foreignArtistId,
        mbid: input.mbid,
        status: requestAutoApprove ? RequestStatus.APPROVED : RequestStatus.PENDING
      }
    });
    return { created, requestAutoApprove };
  });

  if (claim.duplicate) return { request: claim.duplicate, duplicate: true };
  const { created } = claim;
  if (!claim.requestAutoApprove) return { request: created, duplicate: false };

  try {
    const result = await submitArtistToLidarr(input);
    const updated = await prisma.request.update({
      where: { id: created.id },
      data: {
        status: result.exists ? RequestStatus.ALREADY_EXISTS : RequestStatus.SUBMITTED,
        ...(result.exists ? {} : { submittedAt: new Date() }),
        lidarrArtistId: result.lidarrArtistId,
        lidarrResponse: toInputJsonValue(result.payload),
        failureReason: null
      }
    });

    return { request: updated, duplicate: false };
  } catch (error) {
    const updated = await prisma.request.update({
      where: { id: created.id },
      data: {
        status: RequestStatus.FAILED,
        failureReason: error instanceof Error ? error.message : "Unknown Lidarr error"
      }
    });

    return { request: updated, duplicate: false };
  }
};

export const createAlbumRequest = async (input: CreateAlbumRequestInput) => {
  const claim = await prisma.$transaction(async (tx) => {
    await lockRelease(tx, `album:${input.foreignAlbumId ?? `${input.artistName}\u0000${input.albumTitle}`}`);
    const duplicate = await hasDuplicateAlbumRequest(tx, input);
    if (duplicate) return { duplicate };

    const { requestAutoApprove, defaultRequestLimit } = await getRuntimeConfig();
    // Per person, because the release lock doesn't stop different releases all passing the count at once
    await lockRelease(tx, `limit:${input.requestedById}`);
    await assertUnderRequestLimit(tx, input.requestedById, defaultRequestLimit);
    const created = await tx.request.create({
      data: {
        requestType: RequestType.ALBUM,
        requestedById: input.requestedById,
        artistName: input.artistName,
        albumTitle: input.albumTitle,
        foreignArtistId: input.foreignArtistId,
        foreignAlbumId: input.foreignAlbumId,
        status: requestAutoApprove ? RequestStatus.APPROVED : RequestStatus.PENDING
      }
    });
    return { created, requestAutoApprove };
  });

  if (claim.duplicate) return { request: claim.duplicate, duplicate: true };
  const { created } = claim;
  if (!claim.requestAutoApprove) return { request: created, duplicate: false };

  try {
    const result = await submitAlbumToLidarr(input);
    const updated = await prisma.request.update({
      where: { id: created.id },
      data: {
        status: result.exists ? RequestStatus.ALREADY_EXISTS : RequestStatus.SUBMITTED,
        ...(result.exists ? {} : { submittedAt: new Date() }),
        lidarrArtistId: result.lidarrArtistId ?? null,
        lidarrAlbumId: result.lidarrAlbumId,
        lidarrResponse: toInputJsonValue(result.payload),
        failureReason: null
      }
    });

    return { request: updated, duplicate: false };
  } catch (error) {
    const updated = await prisma.request.update({
      where: { id: created.id },
      data: {
        status: RequestStatus.FAILED,
        failureReason: error instanceof Error ? error.message : "Unknown Lidarr error"
      }
    });

    return { request: updated, duplicate: false };
  }
};

// Approving a pending request and retrying a failed one both claim it, then send it to Lidarr.
// A retry always restarts the time limit: Lidarr may already have it marked from the first attempt.
const claimAndSubmit = async (requestId: string, from: typeof RequestStatus.PENDING | typeof RequestStatus.FAILED) => {
  const request = await prisma.request.findUnique({ where: { id: requestId } });
  if (!request) {
    throw new Error("Request not found");
  }

  if (request.status !== from) {
    return request;
  }

  const retry = from === RequestStatus.FAILED;
  // Only one person can claim it; whoever loses the race gets the current request back
  const claimed = await prisma.request.updateMany({
    where: { id: requestId, status: from },
    data: retry ? { status: RequestStatus.APPROVED, stuck: false, failureReason: null } : { status: RequestStatus.APPROVED }
  });
  if (claimed.count === 0) {
    return (await prisma.request.findUnique({ where: { id: requestId } })) ?? request;
  }

  const submitted = (exists: boolean) =>
    exists && !retry
      ? { status: RequestStatus.ALREADY_EXISTS }
      : { status: RequestStatus.SUBMITTED, submittedAt: new Date() };

  try {
    if (request.requestType === RequestType.ALBUM) {
      if (!request.albumTitle) {
        throw new Error("Album title is missing for this request");
      }

      const result = await submitAlbumToLidarr({
        artistName: request.artistName,
        albumTitle: request.albumTitle,
        foreignArtistId: request.foreignArtistId ?? undefined,
        foreignAlbumId: request.foreignAlbumId ?? undefined
      });

      return prisma.request.update({
        where: { id: requestId },
        data: {
          ...submitted(result.exists),
          lidarrArtistId: result.lidarrArtistId ?? null,
          lidarrAlbumId: result.lidarrAlbumId,
          lidarrResponse: toInputJsonValue(result.payload),
          failureReason: null
        }
      });
    }

    const result = await submitArtistToLidarr({
      artistName: request.artistName,
      foreignArtistId: request.foreignArtistId ?? undefined,
      mbid: request.mbid ?? undefined
    });
    if (retry && result.exists) {
      const { client } = await getLidarrClientOrThrow();
      await client.triggerArtistSearch(result.lidarrArtistId);
    }

    return prisma.request.update({
      where: { id: requestId },
      data: {
        ...submitted(result.exists),
        lidarrArtistId: result.lidarrArtistId,
        lidarrResponse: toInputJsonValue(result.payload),
        failureReason: null
      }
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown Lidarr error";
    const failed = await prisma.request.update({
      where: { id: requestId },
      data: { status: RequestStatus.FAILED, failureReason: reason }
    });
    // A retry shows its error on screen; only a first failure is worth an email or phone notification
    if (!retry) {
      await notifyRequestEvent({
        kind: "failed",
        userId: request.requestedById,
        artistName: request.artistName,
        albumTitle: request.albumTitle ?? undefined,
        reason
      });
    }
    return failed;
  }
};

export const approvePendingRequest = (requestId: string) => claimAndSubmit(requestId, RequestStatus.PENDING);

export const retryFailedRequest = (requestId: string) => claimAndSubmit(requestId, RequestStatus.FAILED);
