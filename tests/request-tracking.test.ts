import { beforeEach, describe, expect, it, vi } from "vitest";

const req = { findMany: vi.fn(), updateMany: vi.fn() };
const notifyRequestEvent = vi.fn();
vi.mock("@/lib/db/prisma", () => ({ prisma: { request: req } }));
vi.mock("@/lib/notifications/notify", () => ({ notifyRequestEvent }));

const client = {
  getAlbumById: vi.fn(),
  setAlbumsMonitored: vi.fn(),
  setArtistsMonitored: vi.fn(),
  triggerAlbumSearch: vi.fn(),
  getAlbumsByArtistId: vi.fn(),
  isAlbumFullyAvailable: vi.fn()
};
const range = { minHours: 6, maxDays: 30 };
const now = new Date("2026-12-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3600_000);

const album = (o: Record<string, unknown> = {}) => ({
  id: "r1",
  requestedById: "u1",
  artistName: "U2",
  albumTitle: "War",
  status: "SUBMITTED",
  stuck: false,
  lidarrAlbumId: 99,
  submittedAt: ago(1),
  createdAt: ago(1),
  requestedBy: { timeLimitValue: 3, timeLimitUnit: "DAYS" },
  ...o
});

const artist = (o: Record<string, unknown> = {}, mode = "EVERY_ALBUM") => ({
  id: "a1",
  requestedById: "u1",
  artistName: "U2",
  status: "SUBMITTED",
  stuck: false,
  lidarrArtistId: 5,
  notifiedAlbumIds: [] as number[],
  submittedAt: ago(1),
  createdAt: ago(1),
  requestedBy: { timeLimitValue: 3, timeLimitUnit: "DAYS", artistNotifyMode: mode },
  ...o
});

const albumsOf = (...ids: number[]) => ids.map((id) => ({ id, title: `Album ${id}`, statistics: {} }));

beforeEach(() => {
  vi.resetAllMocks();
  req.updateMany.mockResolvedValue({ count: 1 });
});

describe("trackAlbumRequests", () => {
  const run = async () => (await import("../lib/requests/tracking")).trackAlbumRequests(client as never, range, now);

  it("completes an available album once", async () => {
    req.findMany.mockResolvedValue([album()]);
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(true);
    expect(await run()).toEqual(["r1"]);
    expect(req.updateMany).toHaveBeenCalledWith({
      where: { id: "r1", status: "SUBMITTED" },
      data: { status: "COMPLETED", stuck: false, failureReason: null }
    });
    expect(notifyRequestEvent).toHaveBeenCalledTimes(1);
    expect(notifyRequestEvent).toHaveBeenCalledWith({ userId: "u1", kind: "ready", artistName: "U2", albumTitle: "War" });
  });

  it("marks a requested album as wanted again when Lidarr has unmarked it, and searches for it", async () => {
    req.findMany.mockResolvedValue([album()]);
    client.getAlbumById.mockResolvedValue({ id: 99, monitored: false });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    await run();
    expect(client.setAlbumsMonitored).toHaveBeenCalledWith([99], true);
    expect(client.triggerAlbumSearch).toHaveBeenCalledWith([99]);
  });

  describe("an open request whose artist Lidarr has unmonitored", () => {
    const setup = (artistAlbums: Array<Record<string, unknown>>, requestedElsewhere: Array<{ lidarrAlbumId: number }>) => {
      req.findMany.mockResolvedValueOnce([album()]).mockResolvedValueOnce(requestedElsewhere);
      client.getAlbumById.mockResolvedValue({ id: 99, monitored: true, artistId: 25, artist: { monitored: false } });
      client.getAlbumsByArtistId.mockResolvedValue(artistAlbums);
      client.isAlbumFullyAvailable.mockImplementation((a: { statistics?: { trackFileCount?: number } }) => (a.statistics?.trackFileCount ?? 0) > 0);
    };

    it("monitors the artist so the album shows under Wanted", async () => {
      setup([{ id: 99, monitored: true }, { id: 98, monitored: false }, { id: 96, monitored: true, statistics: { trackFileCount: 12 } }], []);
      await run();
      expect(client.setArtistsMonitored).toHaveBeenCalledWith([25]);
      expect(client.setAlbumsMonitored).not.toHaveBeenCalled();
    });

    it("leaves the artist alone when it has other marked, missing albums nobody requested (they would start downloading)", async () => {
      setup([{ id: 99, monitored: true }, { id: 97, monitored: true }], []);
      await run();
      expect(client.setArtistsMonitored).not.toHaveBeenCalled();
    });

    it("still monitors it when those other missing albums were requested through Songarr too", async () => {
      setup([{ id: 99, monitored: true }, { id: 97, monitored: true }], [{ lidarrAlbumId: 97 }]);
      await run();
      expect(client.setArtistsMonitored).toHaveBeenCalledWith([25]);
    });
  });

  it("still fails a request past its limit when the Lidarr repair call fails", async () => {
    req.findMany.mockResolvedValue([album({ id: "r7", submittedAt: ago(73) })]);
    client.getAlbumById.mockResolvedValue({ id: 99, monitored: false });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    client.setAlbumsMonitored.mockRejectedValue(new Error("Lidarr API error (500)"));
    await run();
    expect(req.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", failureReason: "Not found after 3 days" }) })
    );
  });

  it("re-marks an album every run but searches for it at most once a day", async () => {
    req.findMany.mockResolvedValue([album({ id: "r8" })]);
    client.getAlbumById.mockResolvedValue({ id: 99, monitored: false });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    const { trackAlbumRequests } = await import("../lib/requests/tracking");
    await trackAlbumRequests(client as never, range, now);
    await trackAlbumRequests(client as never, range, new Date(now.getTime() + 5 * 60_000));
    expect(client.setAlbumsMonitored).toHaveBeenCalledTimes(2);
    expect(client.triggerAlbumSearch).toHaveBeenCalledTimes(1);
    await trackAlbumRequests(client as never, range, new Date(now.getTime() + 25 * 3600_000));
    expect(client.triggerAlbumSearch).toHaveBeenCalledTimes(2);
  });

  it("leaves wanted albums and failed requests alone", async () => {
    req.findMany.mockResolvedValue([album(), album({ id: "r2", lidarrAlbumId: 98, status: "FAILED", stuck: true })]);
    client.getAlbumById.mockImplementation(async (id: number) => ({ id, monitored: id === 99 }));
    client.isAlbumFullyAvailable.mockReturnValue(false);
    await run();
    expect(client.setAlbumsMonitored).not.toHaveBeenCalled();
    expect(client.setArtistsMonitored).not.toHaveBeenCalled();
    expect(client.triggerAlbumSearch).not.toHaveBeenCalled();
  });

  it("does not notify when another run won", async () => {
    req.findMany.mockResolvedValue([album()]);
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(true);
    req.updateMany.mockResolvedValue({ count: 0 });
    expect(await run()).toEqual([]);
    expect(notifyRequestEvent).not.toHaveBeenCalled();
  });

  it("fails an album past the 3 day limit", async () => {
    req.findMany.mockResolvedValue([album({ submittedAt: ago(73) })]);
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    await run();
    expect(req.updateMany).toHaveBeenCalledWith({
      where: { id: "r1", status: "SUBMITTED" },
      data: { status: "FAILED", stuck: true, failureReason: "Not found after 3 days" }
    });
    expect(notifyRequestEvent).toHaveBeenCalledWith({
      userId: "u1", kind: "failed", artistName: "U2", albumTitle: "War", reason: "Not found after 3 days"
    });
  });

  it("leaves an album inside the limit", async () => {
    req.findMany.mockResolvedValue([album({ submittedAt: ago(71) })]);
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    await run();
    expect(req.updateMany).not.toHaveBeenCalled();
    expect(notifyRequestEvent).not.toHaveBeenCalled();
  });

  it("clamps a below-range limit to the minimum", async () => {
    const u = { timeLimitValue: 2, timeLimitUnit: "HOURS" };
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    req.findMany.mockResolvedValue([album({ requestedBy: u, submittedAt: ago(5) })]);
    await run();
    expect(req.updateMany).not.toHaveBeenCalled();
    req.findMany.mockResolvedValue([album({ requestedBy: u, submittedAt: ago(6) })]);
    await run();
    expect(req.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ failureReason: "Not found after 6 hours" }) })
    );
  });

  it("falls back to createdAt when submittedAt is null", async () => {
    req.findMany.mockResolvedValue([album({ submittedAt: null, createdAt: ago(73) })]);
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(false);
    await run();
    expect(req.updateMany).toHaveBeenCalledTimes(1);
  });

  it("completes a stuck FAILED album that became available", async () => {
    req.findMany.mockResolvedValue([album({ status: "FAILED", stuck: true })]);
    client.getAlbumById.mockResolvedValue({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(true);
    await run();
    expect(req.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "r1", status: "FAILED" } }));
    expect(notifyRequestEvent).toHaveBeenCalledWith(expect.objectContaining({ kind: "ready" }));
  });

  it("does not fail an overdue album when Lidarr returns null (outage)", async () => {
    req.findMany.mockResolvedValue([album({ submittedAt: ago(100) })]);
    client.getAlbumById.mockResolvedValue(null);
    expect(await run()).toEqual([]);
    expect(req.updateMany).not.toHaveBeenCalled();
    expect(notifyRequestEvent).not.toHaveBeenCalled();
  });

  it("skips a request when Lidarr throws and continues", async () => {
    req.findMany.mockResolvedValue([album({ id: "bad" }), album({ id: "good" })]);
    client.getAlbumById.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ id: 99 });
    client.isAlbumFullyAvailable.mockReturnValue(true);
    expect(await run()).toEqual(["good"]);
  });
});

describe("trackArtistRequests", () => {
  const run = async () => (await import("../lib/requests/tracking")).trackArtistRequests(client as never, range, now);
  const withAlbums = (r: unknown, ids: number[]) => {
    req.findMany.mockResolvedValue([r]);
    client.getAlbumsByArtistId.mockResolvedValue(albumsOf(...ids));
    client.isAlbumFullyAvailable.mockReturnValue(true);
  };

  it("EVERY_ALBUM notifies each new album", async () => {
    withAlbums(artist(), [1, 2]);
    await run();
    expect(req.updateMany).toHaveBeenCalledWith({
      where: { id: "a1", notifiedAlbumIds: { equals: [] } },
      data: { notifiedAlbumIds: [1, 2], status: "COMPLETED", stuck: false, failureReason: null }
    });
    expect(notifyRequestEvent).toHaveBeenCalledTimes(2);
    expect(notifyRequestEvent).toHaveBeenCalledWith({ userId: "u1", kind: "ready", artistName: "U2", albumTitle: "Album 1" });
    expect(notifyRequestEvent).toHaveBeenCalledWith({ userId: "u1", kind: "ready", artistName: "U2", albumTitle: "Album 2" });
  });

  it("FIRST_ALBUM notifies once only when nothing was notified before", async () => {
    withAlbums(artist({}, "FIRST_ALBUM"), [1, 2, 3]);
    await run();
    expect(notifyRequestEvent).toHaveBeenCalledTimes(1);
    vi.clearAllMocks();
    req.updateMany.mockResolvedValue({ count: 1 });
    withAlbums(artist({ notifiedAlbumIds: [1], status: "COMPLETED" }, "FIRST_ALBUM"), [1, 2]);
    await run();
    expect(req.updateMany).toHaveBeenCalledTimes(1);
    expect(notifyRequestEvent).not.toHaveBeenCalled();
  });

  it("OFF updates but never notifies", async () => {
    withAlbums(artist({}, "OFF"), [1]);
    await run();
    expect(req.updateMany).toHaveBeenCalledTimes(1);
    req.findMany.mockResolvedValue([artist({ status: "SUBMITTED", submittedAt: ago(100) }, "OFF")]);
    client.getAlbumsByArtistId.mockResolvedValue([]);
    await run();
    expect(req.updateMany).toHaveBeenCalledTimes(2);
    expect(notifyRequestEvent).not.toHaveBeenCalled();
  });

  it("fails an empty artist past the limit without albumTitle", async () => {
    req.findMany.mockResolvedValue([artist({ submittedAt: ago(73) })]);
    client.getAlbumsByArtistId.mockResolvedValue([]);
    await run();
    expect(req.updateMany).toHaveBeenCalledWith({
      where: { id: "a1", status: "SUBMITTED" },
      data: { status: "FAILED", stuck: true, failureReason: "Not found after 3 days" }
    });
    expect(notifyRequestEvent).toHaveBeenCalledWith({
      userId: "u1", kind: "failed", artistName: "U2", reason: "Not found after 3 days"
    });
  });

  it("does nothing for already-notified albums", async () => {
    withAlbums(artist({ notifiedAlbumIds: [1, 2], status: "COMPLETED" }), [1, 2]);
    await run();
    expect(req.updateMany).not.toHaveBeenCalled();
  });
});
