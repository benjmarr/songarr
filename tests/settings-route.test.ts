import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const base = {
  smtpHost: "smtp.test",
  smtpPort: 587,
  smtpUsername: "u",
  smtpPassword: "secret",
  smtpFrom: "songarr@test.dev",
  timeLimitMinHours: 6,
  timeLimitMaxDays: 30
};

const mocks = vi.hoisted(() => ({
  getRuntimeConfig: vi.fn(),
  updateConfig: vi.fn(),
  findUnique: vi.fn(),
  sendEmail: vi.fn()
}));

vi.mock("@/lib/auth/session", () => ({ requireAdmin: vi.fn(async () => ({ id: "admin1" })) }));
vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: vi.fn(async () => null) }));
vi.mock("@/lib/settings/store", () => ({
  getRuntimeConfig: mocks.getRuntimeConfig,
  updateConfig: mocks.updateConfig
}));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { user: { findUnique: mocks.findUnique, findFirst: vi.fn(async () => ({ id: "admin1", passwordHash: "x" })) } }
}));
vi.mock("@/lib/notifications/email", async () => ({
  isEmailConfigured: (c: typeof base) => Boolean(c.smtpHost && c.smtpPort && c.smtpFrom),
  sendEmail: mocks.sendEmail
}));

const put = async (body: unknown) => {
  const { PUT } = await import("../app/api/settings/route");
  return PUT(new NextRequest("http://localhost/api/settings", { method: "PUT", body: JSON.stringify(body) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getRuntimeConfig.mockResolvedValue({ ...base });
  mocks.updateConfig.mockImplementation(async (input: object) => ({ ...base, ...input }));
  mocks.findUnique.mockResolvedValue({ id: "admin1", passwordHash: "x", email: "admin@test.dev" });
});

describe("settings route", () => {
  it("masks the SMTP password on GET", async () => {
    const { GET } = await import("../app/api/settings/route");
    const body = await (await GET(new NextRequest("http://localhost/api/settings"))).json();
    expect(body.config.smtpPassword).toBe("********");
    expect(body.config.smtpHost).toBe("smtp.test");
  });

  it("rejects a minimum of 0", async () => {
    const res = await put({ timeLimitMinHours: 0 });
    expect(res.status).toBe(400);
    expect(mocks.updateConfig).not.toHaveBeenCalled();
  });

  it("rejects a range where min exceeds max, using the saved other value", async () => {
    expect((await put({ timeLimitMinHours: 800, timeLimitMaxDays: 30 })).status).toBe(400);
    const res = await put({ timeLimitMinHours: 800 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Minimum must be at least 1 hour and no more than the maximum");
  });

  it("saves a valid range", async () => {
    expect((await put({ timeLimitMinHours: 12, timeLimitMaxDays: 10 })).status).toBe(200);
    expect(mocks.updateConfig).toHaveBeenCalledWith({ timeLimitMinHours: 12, timeLimitMaxDays: 10 });
  });

  it("saves the default request limit and rejects 0", async () => {
    expect((await put({ defaultRequestLimit: 20 })).status).toBe(200);
    expect(mocks.updateConfig).toHaveBeenCalledWith({ defaultRequestLimit: 20 });
    mocks.updateConfig.mockClear();
    expect((await put({ defaultRequestLimit: 0 })).status).toBe(400);
    const tooBig = await put({ defaultRequestLimit: 3_000_000_000 });
    expect(tooBig.status).toBe(400);
    expect((await tooBig.json()).error).toBe("Use 10,000 or fewer");
    expect(mocks.updateConfig).not.toHaveBeenCalled();
  });

  it("leaves the password out of the update when it is the mask", async () => {
    await put({ smtpHost: "mail.test", smtpPassword: "********" });
    expect(mocks.updateConfig).toHaveBeenCalledWith({ smtpHost: "mail.test" });
  });

  it("test email: 400 when the admin has no email", async () => {
    mocks.findUnique.mockResolvedValue({ id: "admin1", email: null });
    const res = await put({ testEmail: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Add your email on the Account page first");
  });

  it("test email: 400 when SMTP is not set", async () => {
    mocks.getRuntimeConfig.mockResolvedValue({ ...base, smtpHost: null });
    const res = await put({ testEmail: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Set the mail server, port and from address first");
  });

  it("test email: sends to the admin using unsaved values without saving", async () => {
    const res = await put({ testEmail: true, smtpHost: "unsaved.test" });
    expect(res.status).toBe(200);
    expect(mocks.updateConfig).not.toHaveBeenCalled();
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ smtpHost: "unsaved.test", smtpPassword: "secret" }),
      expect.objectContaining({ to: "admin@test.dev", subject: "Songarr test email" })
    );
  });
});
