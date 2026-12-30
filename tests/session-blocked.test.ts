import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/prisma", () => ({ prisma: { session: { findFirst } } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "token" }) }) }));
vi.mock("@/lib/app-state", () => ({ isAppInitialized: vi.fn() }));

import { getAuthenticatedUser, requireUser } from "@/lib/auth/session";
import { getCurrentUser } from "@/lib/auth/server";

const req = new NextRequest("http://localhost/x", { headers: { cookie: "songarr_session=token" } });

describe("blocked users", () => {
  beforeEach(() => findFirst.mockResolvedValue({ user: { id: "u1", blockedAt: new Date() } }));

  it("have no API session", async () => {
    expect(await getAuthenticatedUser(req)).toBeNull();
    await expect(requireUser(req)).rejects.toMatchObject({ status: 401 });
  });

  it("have no page session", async () => {
    expect(await getCurrentUser()).toBeNull();
  });
});
