import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Role } from "@prisma/client";

const requireUser = vi.fn();
const findUnique = vi.fn();
const findJellyfinLink = vi.fn();

vi.mock("@/lib/db/prisma", () => ({ prisma: { request: { findUnique } } }));
vi.mock("@/lib/auth/session", () => ({ requireUser }));
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig: async () => ({ jellyfinPublicUrl: "https://jf.example" }) }));
vi.mock("@/lib/jellyfin/link", () => ({ findJellyfinLink }));

const open = async () => {
  const { GET } = await import("../app/api/requests/[id]/jellyfin/route");
  return GET(new NextRequest("http://localhost:3000/api/requests/req-1/jellyfin"), { params: Promise.resolve({ id: "req-1" }) });
};

describe("GET /api/requests/[id]/jellyfin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findUnique.mockResolvedValue({ id: "req-1", requestedById: "ann", status: "COMPLETED", artistName: "Aerosmith", albumTitle: "Pump" });
    findJellyfinLink.mockResolvedValue("https://jf.example/web/#/details?id=a1&serverId=s1");
  });

  it("sends the person who made the request to the album in Jellyfin", async () => {
    requireUser.mockResolvedValue({ id: "ann", role: Role.USER });
    const response = await open();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://jf.example/web/#/details?id=a1&serverId=s1");
    expect(findJellyfinLink).toHaveBeenCalledWith(expect.anything(), "Aerosmith", "Pump");
  });

  it("works for admins on anyone's request", async () => {
    requireUser.mockResolvedValue({ id: "boss", role: Role.ADMIN });
    expect((await open()).status).toBe(302);
  });

  it("hides other people's requests, and requests that aren't ready", async () => {
    requireUser.mockResolvedValue({ id: "bob", role: Role.USER });
    expect((await open()).status).toBe(404);
    requireUser.mockResolvedValue({ id: "ann", role: Role.USER });
    findUnique.mockResolvedValue({ id: "req-1", requestedById: "ann", status: "SUBMITTED", artistName: "Aerosmith", albumTitle: "Pump" });
    expect((await open()).status).toBe(404);
    expect(findJellyfinLink).not.toHaveBeenCalled();
  });
});
