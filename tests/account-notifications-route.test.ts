import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn(async () => ({ id: "u1" })) }));
vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: vi.fn(async () => null) }));
vi.mock("@/lib/settings/store", () => ({
  getRuntimeConfig: vi.fn(async () => ({ timeLimitMinHours: 6, timeLimitMaxDays: 30 }))
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { update: mocks.update } } }));

const valid = { email: "a@b.co", timeLimitValue: 2, timeLimitUnit: "DAYS", artistNotifyMode: "OFF" };
const put = async (body: unknown) => {
  const { PUT } = await import("../app/api/account/notifications/route");
  return PUT(new NextRequest("http://localhost/api/account/notifications", { method: "PUT", body: JSON.stringify(body) }));
};

beforeEach(() => vi.clearAllMocks());

describe("account notifications route", () => {
  it("saves valid prefs", async () => {
    expect((await put(valid)).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: valid });
  });
  it("rejects out of range", async () => {
    const res = await put({ ...valid, timeLimitValue: 5, timeLimitUnit: "HOURS" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Choose between 6 hours and 30 days");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("rejects a bad email", async () => {
    expect((await put({ ...valid, email: "nope" })).status).toBe(400);
  });
  it("stores empty email as null", async () => {
    await put({ ...valid, email: "" });
    expect(mocks.update.mock.calls[0][0].data.email).toBeNull();
  });
});
