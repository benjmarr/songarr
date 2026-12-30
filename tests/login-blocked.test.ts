import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn(), update: vi.fn() } }));
const createSession = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: vi.fn(async () => null) }));
vi.mock("@/lib/http/protocol", () => ({ isHttpsRequest: vi.fn(async () => true) }));
vi.mock("@/lib/app-state", () => ({ isAppInitialized: vi.fn(async () => true) }));
vi.mock("@/lib/runtime/secret", () => ({ getRuntimeSecret: vi.fn(async () => "s") }));
vi.mock("@/lib/auth/login-rate-limit", () => ({ enforceLoginRateLimit: vi.fn(async () => ({ allowed: true })) }));
vi.mock("@/lib/auth/session", () => ({ createSession, attachSessionCookie: vi.fn() }));
vi.mock("@/lib/auth/password", () => ({
  verifyPassword: vi.fn(async () => true),
  getDummyPasswordHash: vi.fn(async () => "dummy")
}));
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig: vi.fn(async () => ({ jellyfinUrl: "http://jf" })) }));
vi.mock("@/lib/jellyfin/client", () => ({
  authenticateWithJellyfin: vi.fn(async () => ({ userId: "j1", username: "ann" }))
}));

import { POST } from "@/app/api/auth/login/route";

const blockedUser = { id: "u1", username: "ann", role: "USER", passwordHash: "h", blockedAt: new Date() };

const login = (provider: "local" | "jellyfin") =>
  POST(
    new NextRequest("https://localhost/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ provider, username: "ann", password: "pw" })
    })
  );

describe("sign-in of a blocked user", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.user.findUnique.mockImplementation(async ({ where }) =>
      where.jellyfinUserId || where.username ? blockedUser : null
    );
    db.user.update.mockResolvedValue(blockedUser);
  });

  it.each(["local", "jellyfin"] as const)("is refused with no session (%s)", async (provider) => {
    const res = await login(provider);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Your account has been blocked" });
    expect(createSession).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled();
  });
});
