import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestStatus, RequestType } from "@prisma/client";

const prismaRequest = {
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  findUnique: vi.fn(),
  count: vi.fn().mockResolvedValue(0)
};

const prismaUser = {
  findUnique: vi.fn().mockResolvedValue({ role: "USER", requestLimitMode: "DEFAULT", requestLimit: null })
};

const getRuntimeConfig = vi.fn();

const clientInstance = {
  getExistingArtistByForeignId: vi.fn(),
  getEffectiveAddDefaults: vi.fn(),
  getExistingAlbumByForeignId: vi.fn(),
  addArtist: vi.fn(),
  getAlbumsByArtistId: vi.fn(),
  getAlbumsByArtistForeignId: vi.fn(),
  getAlbumById: vi.fn(),
  isAlbumFullyAvailable: vi.fn(),
  isAvailable: vi.fn(),
  setAlbumsMonitored: vi.fn(),
  setArtistsMonitored: vi.fn(),
  triggerAlbumSearch: vi.fn(),
  triggerArtistSearch: vi.fn(),
  addAlbum: vi.fn()
};

const LidarrClient = vi.fn(function LidarrClientMock() {
  return clientInstance;
});

const executeRaw = vi.fn();
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    request: prismaRequest,
    $transaction: async (fn: (tx: unknown) => unknown) => fn({ request: prismaRequest, user: prismaUser, $executeRaw: executeRaw })
  }
}));

const notifyRequestEvent = vi.fn();
vi.mock("@/lib/notifications/notify", () => ({ notifyRequestEvent }));

vi.mock("@/lib/settings/store", () => ({
  getRuntimeConfig
}));

vi.mock("@/lib/lidarr/client", () => ({
  LidarrClient
}));

describe("request service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("adds the artist shell, then monitors and searches only the selected release", async () => {
    prismaRequest.findFirst.mockResolvedValue(null);
    prismaRequest.create
      .mockResolvedValueOnce({
        id: "request-1",
        requestType: RequestType.ALBUM,
        artistName: "U2",
        albumTitle: "War",
        status: RequestStatus.APPROVED
      });
    prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "request-1",
      requestType: RequestType.ALBUM,
      artistName: "U2",
      albumTitle: "War",
      ...data
    }));

    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr",
      lidarrApiKey: "test-key",
      lidarrRootFolder: "/music",
      lidarrQualityProfileId: 7,
      lidarrMetadataProfileId: 3,
      requestAutoApprove: true
    });

    clientInstance.getExistingArtistByForeignId.mockResolvedValue(null);
    clientInstance.getEffectiveAddDefaults.mockResolvedValue({
      rootFolderPath: "/music",
      qualityProfileId: 7,
      metadataProfileId: 3
    });
    clientInstance.getExistingAlbumByForeignId.mockResolvedValue(null);
    clientInstance.addArtist.mockResolvedValue({
      id: 41,
      artistName: "U2",
      foreignArtistId: "artist-u2",
      qualityProfileId: 7,
      metadataProfileId: 3,
      rootFolderPath: "/music"
    });
    clientInstance.getAlbumsByArtistId.mockResolvedValue([
      {
        id: 99,
        title: "War",
        foreignAlbumId: "album-war",
        artistName: "U2",
        foreignArtistId: "artist-u2"
      }
    ]);
    clientInstance.getAlbumById.mockResolvedValue({
      id: 99,
      title: "War",
      foreignAlbumId: "album-war",
      artist: {
        artistName: "U2",
        foreignArtistId: "artist-u2"
      }
    });
    clientInstance.setAlbumsMonitored.mockResolvedValue(undefined);
    clientInstance.triggerAlbumSearch.mockResolvedValue(undefined);

    const { createAlbumRequest } = await import("../lib/requests/service");
    const result = await createAlbumRequest({
      requestedById: "user-1",
      artistName: "U2",
      albumTitle: "War",
      foreignArtistId: "artist-u2",
      foreignAlbumId: "album-war"
    });

    expect(clientInstance.addArtist).toHaveBeenCalledWith(
      expect.objectContaining({
        artistName: "U2",
        foreignArtistId: "artist-u2",
        // Lidarr forces the artist unmonitored for "none"; with an album list, "unknown" leaves only that album wanted
        monitorMode: "unknown",
        albumsToMonitor: ["album-war"],
        // Lidarr's Wanted list and automatic grabbing skip albums whose artist isn't monitored
        monitored: true,
        monitorNewItems: "none",
        searchForMissingAlbums: false
      })
    );
    expect(clientInstance.setAlbumsMonitored).toHaveBeenCalledWith([99], true);
    expect(clientInstance.triggerAlbumSearch).toHaveBeenCalledWith([99]);
    expect(clientInstance.addAlbum).not.toHaveBeenCalled();
    expect(result.request).toMatchObject({
      status: RequestStatus.SUBMITTED,
      lidarrArtistId: 41,
      lidarrAlbumId: 99
    });
  });

  it("monitors existing unmonitored albums and marks request as SUBMITTED, not ALREADY_EXISTS", async () => {
    prismaRequest.findFirst.mockResolvedValue(null);
    prismaRequest.create.mockResolvedValueOnce({
      id: "request-2",
      requestType: RequestType.ALBUM,
      artistName: "U2",
      albumTitle: "War",
      status: RequestStatus.APPROVED
    });
    prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "request-2",
      requestType: RequestType.ALBUM,
      ...data
    }));

    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr",
      lidarrApiKey: "test-key",
      requestAutoApprove: true
    });

    clientInstance.getExistingArtistByForeignId.mockResolvedValue({
      id: 41,
      artistName: "U2",
      foreignArtistId: "artist-u2",
      monitored: false
    });

    clientInstance.getEffectiveAddDefaults.mockResolvedValue({
      rootFolderPath: "/music",
      qualityProfileId: 7,
      metadataProfileId: 3
    });

    clientInstance.getExistingAlbumByForeignId.mockResolvedValue({
      id: 99,
      title: "War",
      foreignAlbumId: "album-war",
      monitored: false
    });

    clientInstance.setAlbumsMonitored.mockResolvedValue(undefined);
    clientInstance.triggerAlbumSearch.mockResolvedValue(undefined);
    clientInstance.getAlbumsByArtistId.mockResolvedValue([{ id: 99, monitored: true }]);

    const { createAlbumRequest } = await import("../lib/requests/service");
    const result = await createAlbumRequest({
      requestedById: "user-1",
      artistName: "U2",
      albumTitle: "War",
      foreignArtistId: "artist-u2",
      foreignAlbumId: "album-war"
    });

    // We shouldn't add an artist because getExistingAlbumByForeignId succeeds and returns early
    expect(clientInstance.addArtist).not.toHaveBeenCalled();
    // The artist was in Lidarr but not monitored, which hides the album from Wanted
    expect(clientInstance.setArtistsMonitored).toHaveBeenCalledWith([41]);
    expect(clientInstance.setAlbumsMonitored).toHaveBeenCalledWith([99], true);
    expect(clientInstance.triggerAlbumSearch).toHaveBeenCalledWith([99]);
    expect(result.request).toMatchObject({
      status: RequestStatus.SUBMITTED,
      lidarrArtistId: 41,
      lidarrAlbumId: 99
    });
  });

  it("marks submitted album requests as COMPLETED when Lidarr reports full availability", async () => {
    prismaRequest.findMany.mockResolvedValue([
      {
        id: "request-3",
        requestType: RequestType.ALBUM,
        status: RequestStatus.SUBMITTED,
        lidarrAlbumId: 99,
        requestedById: "user-1",
        artistName: "U2",
        albumTitle: "1984",
        createdAt: new Date(),
        submittedAt: new Date(),
        requestedBy: { timeLimitValue: 3, timeLimitUnit: "DAYS" },
      }
    ]);
    prismaRequest.updateMany.mockResolvedValue({ count: 1 });

    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr",
      lidarrApiKey: "test-key",
      timeLimitMinHours: 6,
      timeLimitMaxDays: 30
    });

    clientInstance.isAvailable.mockResolvedValue(true);
    clientInstance.getAlbumById.mockResolvedValue({
      id: 99,
      title: "1984",
      statistics: {
        trackFileCount: 10,
        trackCount: 10
      }
    });
    clientInstance.isAlbumFullyAvailable.mockReturnValue(true);

    const { syncSubmittedAlbumRequests } = await import("../lib/requests/service");
    const result = await syncSubmittedAlbumRequests();

    expect(clientInstance.getAlbumById).toHaveBeenCalledWith(99);
    expect(clientInstance.isAlbumFullyAvailable).toHaveBeenCalledWith(
      expect.objectContaining({ id: 99 })
    );
    expect(prismaRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "request-3", status: RequestStatus.SUBMITTED },
      data: { status: RequestStatus.COMPLETED, stuck: false, failureReason: null }
    });
    expect(result).toEqual(["request-3"]);
  });

  it("leaves submitted album requests as SUBMITTED when Lidarr does not report full availability", async () => {
    prismaRequest.findMany.mockResolvedValue([
      {
        id: "request-4",
        requestType: RequestType.ALBUM,
        status: RequestStatus.SUBMITTED,
        lidarrAlbumId: 44,
        requestedById: "user-1",
        artistName: "U2",
        albumTitle: "1984",
        createdAt: new Date(),
        submittedAt: new Date(),
        requestedBy: { timeLimitValue: 3, timeLimitUnit: "DAYS" }
      }
    ]);

    getRuntimeConfig.mockResolvedValue({
      lidarrUrl: "http://lidarr",
      lidarrApiKey: "test-key",
      timeLimitMinHours: 6,
      timeLimitMaxDays: 30
    });

    clientInstance.isAvailable.mockResolvedValue(true);
    clientInstance.getAlbumById.mockResolvedValue({
      id: 44,
      title: "1984",
      statistics: {
        trackFileCount: 1,
        trackCount: 10
      }
    });
    clientInstance.isAlbumFullyAvailable.mockReturnValue(false);

    const { syncSubmittedAlbumRequests } = await import("../lib/requests/service");
    const result = await syncSubmittedAlbumRequests();

    expect(prismaRequest.updateMany).not.toHaveBeenCalled();
    expect(result).toEqual([]);
  });

  describe("retryFailedRequest", () => {
    const lidarrReady = () => {
      prismaRequest.updateMany.mockResolvedValue({ count: 1 });
      prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
      getRuntimeConfig.mockResolvedValue({ lidarrUrl: "http://lidarr", lidarrApiKey: "k" });
      clientInstance.getEffectiveAddDefaults.mockResolvedValue({ rootFolderPath: "/music", qualityProfileId: 7, metadataProfileId: 3 });
      clientInstance.getExistingArtistByForeignId.mockResolvedValue({ id: 41, artistName: "U2", foreignArtistId: "artist-u2", monitored: true });
    };

    it("marks a timed-out album wanted again, searches, and restarts its time limit", async () => {
      lidarrReady();
      prismaRequest.findUnique.mockResolvedValue({
        id: "req-9", status: RequestStatus.FAILED, stuck: true, requestType: RequestType.ALBUM,
        artistName: "U2", albumTitle: "War", foreignArtistId: "artist-u2", foreignAlbumId: "album-war", requestedById: "user-1"
      });
      // Lidarr still has it marked from the first attempt; a plain approve would call that "already exists"
      clientInstance.getExistingAlbumByForeignId.mockResolvedValue({ id: 99, title: "War", foreignAlbumId: "album-war", monitored: true });

      const { retryFailedRequest } = await import("../lib/requests/service");
      const result = await retryFailedRequest("req-9");

      expect(prismaRequest.updateMany).toHaveBeenCalledWith({
        where: { id: "req-9", status: RequestStatus.FAILED },
        data: { status: RequestStatus.APPROVED, stuck: false, failureReason: null }
      });
      expect(clientInstance.setAlbumsMonitored).toHaveBeenCalledWith([99], true);
      expect(clientInstance.triggerAlbumSearch).toHaveBeenCalledWith([99]);
      expect(result).toMatchObject({ status: RequestStatus.SUBMITTED, submittedAt: expect.any(Date), lidarrAlbumId: 99 });
    });

    it("asks Lidarr to search an artist it already has when retrying an artist request", async () => {
      lidarrReady();
      prismaRequest.findUnique.mockResolvedValue({
        id: "req-10", status: RequestStatus.FAILED, stuck: true, requestType: RequestType.ARTIST,
        artistName: "U2", foreignArtistId: "artist-u2", requestedById: "user-1"
      });

      const { retryFailedRequest } = await import("../lib/requests/service");
      const result = await retryFailedRequest("req-10");

      expect(clientInstance.triggerArtistSearch).toHaveBeenCalledWith(41);
      expect(result).toMatchObject({ status: RequestStatus.SUBMITTED, submittedAt: expect.any(Date) });
    });

    it("does nothing for a request that is not failed, or that someone else is already retrying", async () => {
      prismaRequest.findUnique.mockResolvedValue({ id: "req-11", status: RequestStatus.FAILED, requestType: RequestType.ALBUM, artistName: "U2" });
      prismaRequest.updateMany.mockResolvedValue({ count: 0 });

      const { retryFailedRequest } = await import("../lib/requests/service");
      await retryFailedRequest("req-11");

      expect(LidarrClient).not.toHaveBeenCalled();
    });

    it("reports a failed retry on screen without sending another failure notification", async () => {
      prismaRequest.findUnique.mockResolvedValue({
        id: "req-12", status: RequestStatus.FAILED, requestType: RequestType.ARTIST, artistName: "U2", requestedById: "user-1"
      });
      prismaRequest.updateMany.mockResolvedValue({ count: 1 });
      prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
      getRuntimeConfig.mockResolvedValue({ lidarrUrl: "", lidarrApiKey: "" });

      const { retryFailedRequest } = await import("../lib/requests/service");
      const result = await retryFailedRequest("req-12");

      expect(result).toMatchObject({ status: RequestStatus.FAILED, failureReason: "Lidarr is not configured" });
      expect(notifyRequestEvent).not.toHaveBeenCalled();
    });
  });

  it("does not send a request to Lidarr when another approver claimed it first", async () => {
    const { approvePendingRequest } = await import("@/lib/requests/service");
    prismaRequest.findUnique
      .mockResolvedValueOnce({ id: "req-1", status: RequestStatus.PENDING, requestType: RequestType.ARTIST, artistName: "U2" })
      .mockResolvedValueOnce({ id: "req-1", status: RequestStatus.SUBMITTED, requestType: RequestType.ARTIST, artistName: "U2" });
    prismaRequest.updateMany.mockResolvedValueOnce({ count: 0 });

    const result = await approvePendingRequest("req-1");

    expect(result).toMatchObject({ status: RequestStatus.SUBMITTED });
    expect(prismaRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "req-1", status: RequestStatus.PENDING },
      data: { status: RequestStatus.APPROVED }
    });
    expect(clientInstance.addArtist).not.toHaveBeenCalled();
    expect(LidarrClient).not.toHaveBeenCalled();
  });

  it("stamps submittedAt on created SUBMITTED requests", async () => {
    prismaRequest.findFirst.mockResolvedValue(null);
    prismaRequest.create.mockResolvedValue({ id: "request-5", status: RequestStatus.APPROVED });
    prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
    getRuntimeConfig.mockResolvedValue({ lidarrUrl: "http://lidarr", lidarrApiKey: "k", requestAutoApprove: true });
    clientInstance.getEffectiveAddDefaults.mockResolvedValue({ rootFolderPath: "/music", qualityProfileId: 7, metadataProfileId: 3 });
    clientInstance.getExistingArtistByForeignId.mockResolvedValue(null);
    clientInstance.addArtist.mockResolvedValue({ id: 41 });

    const { createArtistRequest } = await import("../lib/requests/service");
    await createArtistRequest({ requestedById: "user-1", artistName: "U2", foreignArtistId: "artist-u2" });

    expect(prismaRequest.update).toHaveBeenCalledWith({
      where: { id: "request-5" },
      data: expect.objectContaining({ status: RequestStatus.SUBMITTED, submittedAt: expect.any(Date) })
    });
  });

  it("notifies the requester once when an approval is refused by Lidarr", async () => {
    prismaRequest.findUnique.mockResolvedValue({
      id: "req-2", status: RequestStatus.PENDING, requestType: RequestType.ARTIST,
      artistName: "U2", requestedById: "user-1"
    });
    prismaRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
    getRuntimeConfig.mockResolvedValue({ lidarrUrl: "", lidarrApiKey: "" });

    const { approvePendingRequest } = await import("../lib/requests/service");
    await approvePendingRequest("req-2");

    expect(notifyRequestEvent).toHaveBeenCalledTimes(1);
    expect(notifyRequestEvent).toHaveBeenCalledWith({
      kind: "failed", userId: "user-1", artistName: "U2", albumTitle: undefined, reason: "Lidarr is not configured"
    });
  });

  it("does not notify when a create-path request is refused", async () => {
    prismaRequest.findFirst.mockResolvedValue(null);
    prismaRequest.create.mockResolvedValue({ id: "request-6", status: RequestStatus.APPROVED });
    prismaRequest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
    getRuntimeConfig.mockResolvedValue({ lidarrUrl: "", lidarrApiKey: "", requestAutoApprove: true });

    const { createArtistRequest } = await import("../lib/requests/service");
    const { request } = await createArtistRequest({ requestedById: "user-1", artistName: "U2", foreignArtistId: "x" });

    expect(request).toMatchObject({ status: RequestStatus.FAILED });
    expect(notifyRequestEvent).not.toHaveBeenCalled();
  });

  it.each([
    ["album", async (svc: typeof import("../lib/requests/service")) =>
      svc.createAlbumRequest({ requestedById: "user-1", artistName: "U2", albumTitle: "Boy", foreignAlbumId: "a1" })],
    ["artist", async (svc: typeof import("../lib/requests/service")) =>
      svc.createArtistRequest({ requestedById: "user-1", artistName: "U2", foreignArtistId: "x" })]
  ])("takes a per-release lock before the %s duplicate check, so two identical requests can't both get in", async (_kind, create) => {
    prismaRequest.findFirst.mockResolvedValue(null);
    prismaRequest.create.mockResolvedValue({ id: "r", status: RequestStatus.PENDING });
    getRuntimeConfig.mockResolvedValue({ requestAutoApprove: false });

    await create(await import("../lib/requests/service"));

    // release lock, then the per-person lock so different releases can't all pass the limit count
    expect(executeRaw).toHaveBeenCalledTimes(2);
    expect(executeRaw.mock.calls[1][1]).toBe("limit:user-1");
    expect(executeRaw.mock.invocationCallOrder[1]).toBeLessThan(prismaRequest.count.mock.invocationCallOrder[0]);
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(prismaRequest.findFirst.mock.invocationCallOrder[0]);
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(prismaRequest.create.mock.invocationCallOrder[0]);
  });

  it("treats a stuck FAILED request as a duplicate", async () => {
    prismaRequest.findFirst.mockResolvedValue({ id: "dup" });

    const { createArtistRequest } = await import("../lib/requests/service");
    const result = await createArtistRequest({ requestedById: "user-1", artistName: "U2", foreignArtistId: "x" });

    expect(result.duplicate).toBe(true);
    expect(prismaRequest.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        OR: expect.arrayContaining([{ status: RequestStatus.FAILED, stuck: true }])
      })
    });
  });

  describe.each([
    ["album", async (svc: typeof import("../lib/requests/service")) =>
      svc.createAlbumRequest({ requestedById: "user-1", artistName: "U2", albumTitle: "Boy", foreignAlbumId: "a1" })],
    ["artist", async (svc: typeof import("../lib/requests/service")) =>
      svc.createArtistRequest({ requestedById: "user-1", artistName: "U2", foreignArtistId: "x" })]
  ])("%s request at the weekly limit", (_kind, create) => {
    beforeEach(() => {
      prismaRequest.findFirst.mockReset();
      prismaRequest.count.mockResolvedValue(15);
      getRuntimeConfig.mockResolvedValue({ requestAutoApprove: false, defaultRequestLimit: 15 });
    });

    afterEach(() => {
      prismaRequest.count.mockResolvedValue(0);
    });

    it("is refused with 429 and creates nothing", async () => {
      prismaRequest.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ createdAt: new Date() });

      await expect(create(await import("../lib/requests/service"))).rejects.toMatchObject({ status: 429 });
      expect(prismaRequest.create).not.toHaveBeenCalled();
    });

    it("still returns an existing duplicate", async () => {
      prismaRequest.findFirst.mockResolvedValueOnce({ id: "dup" });

      const result = await create(await import("../lib/requests/service"));

      expect(result).toEqual({ request: { id: "dup" }, duplicate: true });
    });
  });

  it.each(["syncSubmittedAlbumRequests", "runRequestTracking"] as const)(
    "%s does nothing while Lidarr is unreachable",
    async (fn) => {
      getRuntimeConfig.mockResolvedValue({
        lidarrUrl: "http://lidarr", lidarrApiKey: "k", timeLimitMinHours: 6, timeLimitMaxDays: 30
      });
      clientInstance.isAvailable.mockResolvedValue(false);

      const service = await import("../lib/requests/service");
      await service[fn]();

      expect(prismaRequest.findMany).not.toHaveBeenCalled();
      expect(prismaRequest.updateMany).not.toHaveBeenCalled();
      expect(notifyRequestEvent).not.toHaveBeenCalled();
    }
  );
});
