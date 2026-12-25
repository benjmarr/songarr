import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ upsert: vi.fn(), deleteMany: vi.fn(), requireUser: vi.fn(), isUnsafeHostname: vi.fn(), resolveToUnsafeAddress: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: vi.fn(async () => null) }));
vi.mock("@/lib/notifications/push", () => ({ getVapidPublicKey: vi.fn(async () => "PUB") }));
vi.mock("@/lib/http/ssrf", () => ({ isUnsafeHostname: mocks.isUnsafeHostname, resolveToUnsafeAddress: mocks.resolveToUnsafeAddress }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { pushSubscription: { upsert: mocks.upsert, deleteMany: mocks.deleteMany } }
}));

const call = async (method: "GET" | "POST" | "DELETE", body?: unknown) => {
  const route = await import("../app/api/notifications/push/route");
  return route[method](
    new NextRequest("http://localhost/api/notifications/push", { method, body: body ? JSON.stringify(body) : undefined })
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireUser.mockResolvedValue({ id: "u1" });
  mocks.isUnsafeHostname.mockReturnValue(false);
  mocks.resolveToUnsafeAddress.mockResolvedValue(null);
});

describe("push route", () => {
  it("returns the public key", async () => {
    expect(await (await call("GET")).json()).toEqual({ publicKey: "PUB" });
  });
  it("upserts for the current user", async () => {
    const res = await call("POST", { endpoint: "https://e/1", keys: { p256dh: "p", auth: "a" } });
    expect(res.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledWith({
      where: { endpoint: "https://e/1" },
      create: { userId: "u1", endpoint: "https://e/1", p256dh: "p", auth: "a" },
      update: { userId: "u1", p256dh: "p", auth: "a" }
    });
  });
  it("deletes scoped to the current user", async () => {
    await call("DELETE", { endpoint: "https://e/1" });
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { endpoint: "https://e/1", userId: "u1" } });
  });
  it("rejects an endpoint on a private/loopback host without touching the database", async () => {
    mocks.isUnsafeHostname.mockReturnValue(true);
    const res = await call("POST", { endpoint: "http://127.0.0.1/push", keys: { p256dh: "p", auth: "a" } });
    expect(res.status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("rejects an endpoint whose host resolves to a private address", async () => {
    mocks.resolveToUnsafeAddress.mockResolvedValue("10.0.0.5");
    const res = await call("POST", { endpoint: "https://sneaky.example/push", keys: { p256dh: "p", auth: "a" } });
    expect(res.status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("401s when signed out", async () => {
    mocks.requireUser.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
    expect((await call("GET")).status).toBe(401);
    expect((await call("POST", { endpoint: "x", keys: { p256dh: "p", auth: "a" } })).status).toBe(401);
  });
});
