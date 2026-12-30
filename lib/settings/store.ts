import { AppConfig } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { decryptText, encryptText } from "@/lib/crypto/secrets";
import { env } from "@/lib/env";
import { ensureAppConfig } from "@/lib/runtime/app-config";

export type RuntimeConfig = {
  appUrl: string;
  jellyfinUrl: string | null;
  // Where links to Jellyfin point (reachable from outside home); null means no links
  jellyfinPublicUrl: string | null;
  jellyfinApiKey: string | null;
  lidarrUrl: string | null;
  lidarrApiKey: string | null;
  lidarrRootFolder: string | null;
  lidarrQualityProfileId: number | null;
  lidarrMetadataProfileId: number | null;
  lidarrMonitorMode: string;
  requestAutoApprove: boolean;
  debugMode: boolean;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUsername: string | null;
  smtpPassword: string | null;
  smtpFrom: string | null;
  timeLimitMinHours: number;
  timeLimitMaxDays: number;
  defaultRequestLimit: number;
};

const defaultRuntimeConfig: RuntimeConfig = {
  appUrl: env.appUrl?.trim() || "http://localhost:3000",
  jellyfinUrl: env.jellyfinUrl ?? null,
  jellyfinPublicUrl: null,
  jellyfinApiKey: env.jellyfinApiKey ?? null,
  lidarrUrl: env.lidarrUrl ?? null,
  lidarrApiKey: env.lidarrApiKey ?? null,
  lidarrRootFolder: env.lidarrRootFolder ?? null,
  lidarrQualityProfileId: env.lidarrQualityProfileId ?? null,
  lidarrMetadataProfileId: env.lidarrMetadataProfileId ?? null,
  lidarrMonitorMode: env.lidarrMonitorMode ?? "all",
  requestAutoApprove: env.requestAutoApprove ?? true,
  debugMode: false,
  smtpHost: null,
  smtpPort: null,
  smtpUsername: null,
  smtpPassword: null,
  smtpFrom: null,
  timeLimitMinHours: 6,
  timeLimitMaxDays: 30,
  defaultRequestLimit: 15
};

const fromAppConfig = async (config: AppConfig): Promise<RuntimeConfig> => {
  const [jellyfinApiKey, lidarrApiKey, smtpPassword] = await Promise.all([
    config.jellyfinApiKeyEncrypted
      ? decryptText(config.jellyfinApiKeyEncrypted)
      : Promise.resolve(null),
    config.lidarrApiKeyEncrypted
      ? decryptText(config.lidarrApiKeyEncrypted)
      : Promise.resolve(null),
    config.smtpPasswordEncrypted
      ? decryptText(config.smtpPasswordEncrypted)
      : Promise.resolve(null)
  ]);

  return {
    appUrl: config.appUrl?.trim() || env.appUrl?.trim() || "http://localhost:3000",
    jellyfinUrl: config.jellyfinUrl,
    jellyfinPublicUrl: config.jellyfinPublicUrl,
    jellyfinApiKey,
    lidarrUrl: config.lidarrUrl,
    lidarrApiKey,
    lidarrRootFolder: config.lidarrRootFolder,
    lidarrQualityProfileId: config.lidarrQualityProfileId,
    lidarrMetadataProfileId: config.lidarrMetadataProfileId,
    lidarrMonitorMode: config.lidarrMonitorMode ?? "all",
    requestAutoApprove: config.requestAutoApprove,
    debugMode: config.debugMode ?? false,
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpUsername: config.smtpUsername,
    smtpPassword,
    smtpFrom: config.smtpFrom,
    timeLimitMinHours: config.timeLimitMinHours,
    timeLimitMaxDays: config.timeLimitMaxDays,
    defaultRequestLimit: config.defaultRequestLimit
  };
};

const loadRuntimeConfig = async (): Promise<RuntimeConfig> => {
  const persisted = await prisma.appConfig.findUnique({ where: { id: 1 } });
  const base = persisted ? await fromAppConfig(persisted) : defaultRuntimeConfig;

  return {
    appUrl: base.appUrl,
    jellyfinUrl: env.jellyfinUrl ?? base.jellyfinUrl,
    jellyfinPublicUrl: base.jellyfinPublicUrl,
    jellyfinApiKey: env.jellyfinApiKey ?? base.jellyfinApiKey,
    lidarrUrl: env.lidarrUrl ?? base.lidarrUrl,
    lidarrApiKey: env.lidarrApiKey ?? base.lidarrApiKey,
    lidarrRootFolder: env.lidarrRootFolder ?? base.lidarrRootFolder,
    lidarrQualityProfileId: env.lidarrQualityProfileId ?? base.lidarrQualityProfileId,
    lidarrMetadataProfileId: env.lidarrMetadataProfileId ?? base.lidarrMetadataProfileId,
    lidarrMonitorMode: env.lidarrMonitorMode ?? base.lidarrMonitorMode,
    requestAutoApprove: env.requestAutoApprove ?? base.requestAutoApprove,
    debugMode: base.debugMode,
    smtpHost: base.smtpHost,
    smtpPort: base.smtpPort,
    smtpUsername: base.smtpUsername,
    smtpPassword: base.smtpPassword,
    smtpFrom: base.smtpFrom,
    timeLimitMinHours: base.timeLimitMinHours,
    timeLimitMaxDays: base.timeLimitMaxDays,
    defaultRequestLimit: base.defaultRequestLimit
  };
};

// Every image proxy hit and API call reads this; a page of covers did one DB read and three decrypts
// per image. Sharing the promise for a few seconds also merges those parallel reads into one.
const CONFIG_TTL_MS = 5_000;
let cached: { at: number; value: Promise<RuntimeConfig> } | null = null;

export const getRuntimeConfig = (): Promise<RuntimeConfig> => {
  if (cached && Date.now() - cached.at < CONFIG_TTL_MS) return cached.value;
  const value = loadRuntimeConfig();
  const entry = { at: Date.now(), value };
  cached = entry;
  value.catch(() => {
    if (cached === entry) cached = null;
  });
  return value;
};

export type UpdateConfigInput = {
  appUrl?: string | null;
  jellyfinUrl?: string | null;
  jellyfinPublicUrl?: string | null;
  jellyfinApiKey?: string | null;
  lidarrUrl?: string | null;
  lidarrApiKey?: string | null;
  lidarrRootFolder?: string | null;
  lidarrQualityProfileId?: number | null;
  lidarrMetadataProfileId?: number | null;
  lidarrMonitorMode?: string | null;
  requestAutoApprove?: boolean;
  debugMode?: boolean;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpUsername?: string | null;
  smtpPassword?: string | null;
  smtpFrom?: string | null;
  timeLimitMinHours?: number;
  timeLimitMaxDays?: number;
  defaultRequestLimit?: number;
};

export const updateConfig = async (input: UpdateConfigInput): Promise<RuntimeConfig> => {
  await ensureAppConfig();

  const updateData: Record<string, unknown> = {};

  if (Object.prototype.hasOwnProperty.call(input, "appUrl")) {
    updateData.appUrl = input.appUrl;
  }
  if (Object.prototype.hasOwnProperty.call(input, "jellyfinUrl")) {
    updateData.jellyfinUrl = input.jellyfinUrl;
  }
  if (Object.prototype.hasOwnProperty.call(input, "jellyfinPublicUrl")) {
    updateData.jellyfinPublicUrl = input.jellyfinPublicUrl;
  }
  if (Object.prototype.hasOwnProperty.call(input, "jellyfinApiKey")) {
    updateData.jellyfinApiKeyEncrypted = input.jellyfinApiKey
      ? await encryptText(input.jellyfinApiKey)
      : null;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lidarrUrl")) {
    updateData.lidarrUrl = input.lidarrUrl;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lidarrApiKey")) {
    updateData.lidarrApiKeyEncrypted = input.lidarrApiKey
      ? await encryptText(input.lidarrApiKey)
      : null;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lidarrRootFolder")) {
    updateData.lidarrRootFolder = input.lidarrRootFolder;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lidarrQualityProfileId")) {
    updateData.lidarrQualityProfileId = input.lidarrQualityProfileId;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lidarrMetadataProfileId")) {
    updateData.lidarrMetadataProfileId = input.lidarrMetadataProfileId;
  }
  if (Object.prototype.hasOwnProperty.call(input, "lidarrMonitorMode")) {
    updateData.lidarrMonitorMode = input.lidarrMonitorMode;
  }
  if (Object.prototype.hasOwnProperty.call(input, "requestAutoApprove")) {
    updateData.requestAutoApprove = input.requestAutoApprove;
  }
  if (Object.prototype.hasOwnProperty.call(input, "debugMode")) {
    updateData.debugMode = input.debugMode;
  }

  if (Object.prototype.hasOwnProperty.call(input, "smtpHost")) {
    updateData.smtpHost = input.smtpHost;
  }
  if (Object.prototype.hasOwnProperty.call(input, "smtpPort")) {
    updateData.smtpPort = input.smtpPort;
  }
  if (Object.prototype.hasOwnProperty.call(input, "smtpUsername")) {
    updateData.smtpUsername = input.smtpUsername;
  }
  if (Object.prototype.hasOwnProperty.call(input, "smtpFrom")) {
    updateData.smtpFrom = input.smtpFrom;
  }
  if (Object.prototype.hasOwnProperty.call(input, "timeLimitMinHours")) {
    updateData.timeLimitMinHours = input.timeLimitMinHours;
  }
  if (Object.prototype.hasOwnProperty.call(input, "timeLimitMaxDays")) {
    updateData.timeLimitMaxDays = input.timeLimitMaxDays;
  }
  if (Object.prototype.hasOwnProperty.call(input, "defaultRequestLimit")) {
    updateData.defaultRequestLimit = input.defaultRequestLimit;
  }
  if (Object.prototype.hasOwnProperty.call(input, "smtpPassword")) {
    updateData.smtpPasswordEncrypted = input.smtpPassword
      ? await encryptText(input.smtpPassword)
      : null;
  }

  await prisma.appConfig.update({
    where: { id: 1 },
    data: updateData
  });

  cached = null;
  return getRuntimeConfig();
};
