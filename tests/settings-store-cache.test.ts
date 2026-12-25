import { beforeEach, describe, expect, it, vi } from "vitest";

const appConfig = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { appConfig } }));
vi.mock("@/lib/runtime/app-config", () => ({ ensureAppConfig: vi.fn(async () => undefined) }));
vi.mock("@/lib/crypto/secrets", () => ({ decryptText: vi.fn(), encryptText: vi.fn() }));

const row = {
  appUrl: "https://songarr.example",
  jellyfinUrl: null, jellyfinApiKeyEncrypted: null,
  lidarrUrl: "http://lidarr:8686", lidarrApiKeyEncrypted: null,
  lidarrRootFolder: null, lidarrQualityProfileId: null, lidarrMetadataProfileId: null,
  lidarrMonitorMode: "all", requestAutoApprove: true, debugMode: false,
  smtpHost: null, smtpPort: null, smtpUsername: null, smtpPasswordEncrypted: null, smtpFrom: null,
  timeLimitMinHours: 6, timeLimitMaxDays: 30
};

describe("getRuntimeConfig cache", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    appConfig.findUnique.mockResolvedValue(row);
  });

  it("reads the database once for back-to-back calls", async () => {
    const { getRuntimeConfig } = await import("@/lib/settings/store");
    await getRuntimeConfig();
    await getRuntimeConfig();
    expect(appConfig.findUnique).toHaveBeenCalledTimes(1);
  });

  it("re-reads after settings are saved, so a new value is live straight away", async () => {
    const { getRuntimeConfig, updateConfig } = await import("@/lib/settings/store");
    await getRuntimeConfig();
    appConfig.findUnique.mockResolvedValue({ ...row, lidarrUrl: "http://new-lidarr:8686" });
    await updateConfig({ lidarrUrl: "http://new-lidarr:8686" });
    expect((await getRuntimeConfig()).lidarrUrl).toBe("http://new-lidarr:8686");
  });
});
