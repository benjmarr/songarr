import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendMail, sendNotification, createTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  return { sendMail, sendNotification: vi.fn(), createTransport: vi.fn(() => ({ sendMail })) };
});
const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  pushSubscription: { findMany: vi.fn(), delete: vi.fn() },
  appConfig: { upsert: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() }
}));
const getRuntimeConfig = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig }));
vi.mock("@/lib/crypto/secrets", () => ({
  encryptText: async (s: string) => `enc:${s}`,
  decryptText: async (s: string) => s.replace(/^enc:/, "")
}));
vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("web-push", () => ({
  generateVAPIDKeys: () => ({ publicKey: "pub", privateKey: "priv" }),
  sendNotification
}));

import { buildNotificationMessage, notifyRequestEvent } from "@/lib/notifications/notify";
import { getVapidPublicKey } from "@/lib/notifications/push";

const smtp = { appUrl: "https://m.example", smtpHost: "h", smtpPort: 587, smtpFrom: "f@x", smtpUsername: null, smtpPassword: null };
const event = { userId: "u1", kind: "ready" as const, artistName: "Doja Cat", albumTitle: "Hot Pink" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  getRuntimeConfig.mockResolvedValue(smtp);
  db.user.findUnique.mockResolvedValue({ email: "a@b.c" });
  db.pushSubscription.findMany.mockResolvedValue([]);
  db.appConfig.upsert.mockResolvedValue({ vapidPublicKey: "pub", vapidPrivateKeyEncrypted: "enc:priv" });
});

describe("buildNotificationMessage", () => {
  it("ready", () => {
    const m = buildNotificationMessage(event, "https://m.example");
    expect(m.subject).toBe("Ready: Hot Pink by Doja Cat");
    expect(m.push).toEqual({ title: "Ready to play", body: "Hot Pink — Doja Cat", url: "/requests" });
    expect(m.text).toContain("https://m.example/requests");
  });
  it("ready, with a link to the album in Jellyfin", () => {
    const m = buildNotificationMessage(event, "https://m.example", "https://jf.example/web/#/details?id=a1&serverId=s1");
    expect(m.push.url).toBe("https://jf.example/web/#/details?id=a1&serverId=s1");
    expect(m.text).toContain("Open in Jellyfin: https://jf.example/web/#/details?id=a1&serverId=s1");
    expect(m.html).toContain('href="https://jf.example/web/#/details?id=a1&amp;serverId=s1"');
    expect(m.text).toContain("https://m.example/requests");
  });
  it("failed requests never link to Jellyfin", () => {
    const m = buildNotificationMessage({ ...event, kind: "failed" }, "https://m.example", "https://jf.example/web/#/details?id=a1");
    expect(m.push.url).toBe("/requests");
    expect(m.text).not.toContain("jf.example");
  });
  it("failed album", () => {
    const m = buildNotificationMessage({ ...event, kind: "failed", reason: "Not found after 3 days" }, "https://m.example");
    expect(m.subject).toBe("Couldn't get Hot Pink by Doja Cat");
    expect(m.push.body).toBe("Hot Pink — Doja Cat · Not found after 3 days");
    expect(m.push.title).toBe("Request failed");
    expect(m.text).toContain("Not found after 3 days");
  });
  it("failed artist", () => {
    const m = buildNotificationMessage({ userId: "u1", kind: "failed", artistName: "Doja Cat" }, "https://m.example");
    expect(m.subject).toBe("Couldn't get anything by Doja Cat");
  });
  it("escapes html", () => {
    const m = buildNotificationMessage({ ...event, artistName: "<b>x</b>", albumTitle: "<i>y</i>" }, "https://m.example");
    expect(m.html).not.toContain("<b>");
    expect(m.html).toContain("&lt;b&gt;");
    expect(m.html).toContain("&lt;i&gt;");
  });
});

describe("notifyRequestEvent", () => {
  it("emails the user", async () => {
    await notifyRequestEvent(event);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].to).toBe("a@b.c");
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 })
    );
  });
  it("sends nothing to a blocked user", async () => {
    db.user.findUnique.mockResolvedValue({ email: "a@b.c", blockedAt: new Date() });
    db.pushSubscription.findMany.mockResolvedValue([{ endpoint: "e1", p256dh: "p", auth: "a" }]);
    await notifyRequestEvent(event);
    expect(sendMail).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });
  it("skips email without address", async () => {
    db.user.findUnique.mockResolvedValue({ email: null });
    await notifyRequestEvent(event);
    expect(sendMail).not.toHaveBeenCalled();
  });
  it("skips email when SMTP unset", async () => {
    getRuntimeConfig.mockResolvedValue({ ...smtp, smtpHost: null });
    await notifyRequestEvent(event);
    expect(sendMail).not.toHaveBeenCalled();
  });
  it("prunes dead subscriptions and keeps sending", async () => {
    db.pushSubscription.findMany.mockResolvedValue([
      { endpoint: "e1", p256dh: "p", auth: "a" },
      { endpoint: "e2", p256dh: "p", auth: "a" }
    ]);
    sendNotification.mockRejectedValueOnce({ statusCode: 410 }).mockResolvedValueOnce({});
    await notifyRequestEvent(event);
    expect(sendNotification).toHaveBeenCalledTimes(2);
    expect(db.pushSubscription.delete).toHaveBeenCalledTimes(1);
    expect(db.pushSubscription.delete).toHaveBeenCalledWith({ where: { endpoint: "e1" } });
  });
  it("still pushes when email throws", async () => {
    sendMail.mockRejectedValue(new Error("smtp down"));
    db.pushSubscription.findMany.mockResolvedValue([{ endpoint: "e1", p256dh: "p", auth: "a" }]);
    await expect(notifyRequestEvent(event)).resolves.toBeUndefined();
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });
  it("bounds push sends with a timeout", async () => {
    db.pushSubscription.findMany.mockResolvedValue([{ endpoint: "e1", p256dh: "p", auth: "a" }]);
    await notifyRequestEvent(event);
    expect(sendNotification.mock.calls[0][2]).toEqual(expect.objectContaining({ timeout: 10_000 }));
  });
});

describe("getVapidPublicKey", () => {
  it("generates once and re-reads the stored pair", async () => {
    db.appConfig.upsert.mockResolvedValue({ vapidPublicKey: null, vapidPrivateKeyEncrypted: null });
    db.appConfig.findUniqueOrThrow.mockResolvedValue({ vapidPublicKey: "winner", vapidPrivateKeyEncrypted: "enc:p" });
    expect(await getVapidPublicKey()).toBe("winner");
    expect(db.appConfig.updateMany).toHaveBeenCalledWith({
      where: { id: 1, vapidPublicKey: null },
      data: { vapidPublicKey: "pub", vapidPrivateKeyEncrypted: "enc:priv" }
    });
  });
});
