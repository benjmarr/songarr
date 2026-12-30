import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Role } from "@prisma/client";

const findMany = vi.fn();
const count = vi.fn().mockResolvedValue(0);
const findFirst = vi.fn().mockResolvedValue(null);
const requireUser = vi.fn();
const syncSubmittedAlbumRequestsIfStale = vi.fn();
const shouldRunRequestListSync = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    request: {
      findMany,
      count,
      findFirst
    }
  }
}));

vi.mock("@/lib/auth/session", () => ({
  requireUser
}));

vi.mock("@/lib/requests/service", () => ({
  syncSubmittedAlbumRequestsIfStale
}));

vi.mock("@/lib/requests/sync-rate-limit", () => ({
  shouldRunRequestListSync
}));

const getRuntimeConfig = vi.fn();
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig }));

describe("GET /api/requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    shouldRunRequestListSync.mockResolvedValue(true);
    getRuntimeConfig.mockResolvedValue({ jellyfinPublicUrl: null, defaultRequestLimit: 15 });
  });

  it("tells the page where Jellyfin links point, for ready requests", async () => {
    requireUser.mockResolvedValue({ id: "u1", role: Role.USER });
    syncSubmittedAlbumRequestsIfStale.mockResolvedValue([]);
    findMany.mockResolvedValue([]);
    getRuntimeConfig.mockResolvedValue({ jellyfinPublicUrl: "https://jf.example" });

    const { GET } = await import("../app/api/requests/route");
    const payload = await (await GET(new NextRequest("http://localhost:3000/api/requests"))).json();

    expect(payload.jellyfinPublicUrl).toBe("https://jf.example");
  });

  it("returns paginated requests with nextCursor and hasMore", async () => {
    requireUser.mockResolvedValue({ id: "admin-1", role: Role.ADMIN });
    syncSubmittedAlbumRequestsIfStale.mockResolvedValue([]);
    findMany.mockResolvedValue([
      { id: "req-3", artistName: "Artist 3", status: "PENDING", createdAt: "2026-03-12T12:00:00.000Z" },
      { id: "req-2", artistName: "Artist 2", status: "PENDING", createdAt: "2026-03-12T11:00:00.000Z" },
      { id: "req-1", artistName: "Artist 1", status: "PENDING", createdAt: "2026-03-12T10:00:00.000Z" }
    ]);

    const { GET } = await import("../app/api/requests/route");
    const request = new NextRequest("http://localhost:3000/api/requests?limit=2");
    const response = await GET(request);
    const payload = await response.json();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 3
    }));
    expect(syncSubmittedAlbumRequestsIfStale).toHaveBeenCalledTimes(1);
    expect(payload).toEqual({
      requests: [
        { id: "req-3", artistName: "Artist 3", status: "PENDING", createdAt: "2026-03-12T12:00:00.000Z" },
        { id: "req-2", artistName: "Artist 2", status: "PENDING", createdAt: "2026-03-12T11:00:00.000Z" }
      ],
      nextCursor: "req-2",
      hasMore: true,
      jellyfinPublicUrl: null,
      usage: { used: 0, limit: null }
    });
  });

  it("applies the user filter and cursor for non-admins", async () => {
    requireUser.mockResolvedValue({ id: "user-1", role: Role.USER });
    syncSubmittedAlbumRequestsIfStale.mockResolvedValue([]);
    findMany.mockResolvedValue([
      { id: "req-2", artistName: "Artist 2", status: "APPROVED", createdAt: "2026-03-12T11:00:00.000Z" }
    ]);

    const { GET } = await import("../app/api/requests/route");
    const request = new NextRequest("http://localhost:3000/api/requests?cursor=req-3&limit=500");
    await GET(request);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { requestedById: "user-1" },
      cursor: { id: "req-3" },
      skip: 1,
      take: 101
    }));
  });

  it("tells a limited person how much of their week is used", async () => {
    requireUser.mockResolvedValue({ id: "user-1", role: Role.USER, requestLimitMode: "DEFAULT", requestLimit: null });
    findMany.mockResolvedValue([]);
    count.mockResolvedValueOnce(4);

    const { GET } = await import("../app/api/requests/route");
    const payload = await (await GET(new NextRequest("http://localhost:3000/api/requests"))).json();

    expect(payload.usage).toEqual({ used: 4, limit: 15 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("reports usage for an admin with a custom limit", async () => {
    requireUser.mockResolvedValue({ id: "admin-1", role: Role.ADMIN, requestLimitMode: "CUSTOM", requestLimit: 5 });
    findMany.mockResolvedValue([]);
    count.mockResolvedValueOnce(2);

    const { GET } = await import("../app/api/requests/route");
    const payload = await (await GET(new NextRequest("http://localhost:3000/api/requests"))).json();

    expect(payload.usage).toEqual({ used: 2, limit: 5 });
  });

  it("still returns requests when sync fails", async () => {
    requireUser.mockResolvedValue({ id: "admin-1", role: Role.ADMIN });
    syncSubmittedAlbumRequestsIfStale.mockRejectedValue(new Error("sync failed"));
    findMany.mockResolvedValue([
      { id: "req-1", artistName: "Artist 1", status: "PENDING", createdAt: "2026-03-12T10:00:00.000Z" }
    ]);

    const { GET } = await import("../app/api/requests/route");
    const request = new NextRequest("http://localhost:3000/api/requests");
    const response = await GET(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(payload).toEqual({
      requests: [
        { id: "req-1", artistName: "Artist 1", status: "PENDING", createdAt: "2026-03-12T10:00:00.000Z" }
      ],
      nextCursor: null,
      hasMore: false,
      jellyfinPublicUrl: null,
      usage: { used: 0, limit: null }
    });
    expect(count).not.toHaveBeenCalled();
  });

  it("skips request sync when the sync side effect is rate limited", async () => {
    requireUser.mockResolvedValue({ id: "user-1", role: Role.USER });
    shouldRunRequestListSync.mockResolvedValue(false);
    findMany.mockResolvedValue([]);

    const { GET } = await import("../app/api/requests/route");
    const request = new NextRequest("http://localhost:3000/api/requests");
    const response = await GET(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(syncSubmittedAlbumRequestsIfStale).not.toHaveBeenCalled();
    expect(payload).toEqual({ requests: [], nextCursor: null, hasMore: false, jellyfinPublicUrl: null, usage: { used: 0, limit: 15 } });
  });
});
