import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { jsonError, jsonOk } from "@/lib/http";
import { validateMutationRequest } from "@/lib/http/mutation-guard";
import { JellyfinClient } from "@/lib/jellyfin/client";
import { LidarrClient } from "@/lib/lidarr/client";
import { prisma } from "@/lib/db/prisma";
import { isEmailConfigured, sendEmail } from "@/lib/notifications/email";
import { isRangeValid } from "@/lib/notifications/time-limit";
import { getRuntimeConfig, updateConfig, type RuntimeConfig } from "@/lib/settings/store";

const settingsSchema = z.object({
  appUrl: z.string().url().nullable().optional(),
  jellyfinUrl: z.string().url().nullable().optional(),
  jellyfinPublicUrl: z.string().url().nullable().optional(),
  jellyfinApiKey: z.string().min(1).nullable().optional(),
  lidarrUrl: z.string().url().nullable().optional(),
  lidarrApiKey: z.string().min(1).nullable().optional(),
  lidarrRootFolder: z.string().min(1).nullable().optional(),
  lidarrQualityProfileId: z.number().int().positive().nullable().optional(),
  lidarrMetadataProfileId: z.number().int().positive().nullable().optional(),
  lidarrMonitorMode: z.string().min(1).nullable().optional(),
  requestAutoApprove: z.boolean().optional(),
  debugMode: z.boolean().optional(),
  smtpHost: z.string().min(1).nullable().optional(),
  smtpPort: z.number().int().min(1).max(65535).nullable().optional(),
  smtpUsername: z.string().min(1).nullable().optional(),
  smtpPassword: z.string().min(1).nullable().optional(),
  smtpFrom: z.string().email().nullable().optional(),
  timeLimitMinHours: z.number().int().min(1).optional(),
  timeLimitMaxDays: z.number().int().min(1).optional(),
  defaultRequestLimit: z.number().int().min(1).optional(),
  testJellyfin: z.boolean().optional(),
  testLidarr: z.boolean().optional(),
  testEmail: z.boolean().optional()
});

export async function GET(req: NextRequest) {
  try {
    const actor = await requireAdmin(req);
    const [self, bootstrapAdmin] = await Promise.all([
      prisma.user.findUnique({
        where: { id: actor.id },
        select: { id: true, passwordHash: true }
      }),
      prisma.user.findFirst({
        where: { role: "ADMIN" },
        orderBy: { createdAt: "asc" },
        select: { id: true }
      })
    ]);

    const canManagePassword =
      Boolean(self?.passwordHash) && Boolean(bootstrapAdmin?.id === actor.id);

    const config = await getRuntimeConfig();

    return jsonOk({
      config: {
        ...config,
        jellyfinApiKey: config.jellyfinApiKey ? "********" : null,
        lidarrApiKey: config.lidarrApiKey ? "********" : null,
        smtpPassword: config.smtpPassword ? "********" : null
      },
      canManagePassword
    });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to load settings", status);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const blocked = await validateMutationRequest(req);
    if (blocked) return blocked;

    const actor = await requireAdmin(req);
    const payload = settingsSchema.parse(await req.json());

    const updateInput: Parameters<typeof updateConfig>[0] = {};

    if (Object.prototype.hasOwnProperty.call(payload, "appUrl")) {
      updateInput.appUrl = payload.appUrl;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "jellyfinUrl")) {
      updateInput.jellyfinUrl = payload.jellyfinUrl;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "jellyfinPublicUrl")) {
      updateInput.jellyfinPublicUrl = payload.jellyfinPublicUrl;
    }
    if (
      Object.prototype.hasOwnProperty.call(payload, "jellyfinApiKey") &&
      payload.jellyfinApiKey !== "********"
    ) {
      updateInput.jellyfinApiKey = payload.jellyfinApiKey;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "lidarrUrl")) {
      updateInput.lidarrUrl = payload.lidarrUrl;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "lidarrRootFolder")) {
      updateInput.lidarrRootFolder = payload.lidarrRootFolder;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "lidarrQualityProfileId")) {
      updateInput.lidarrQualityProfileId = payload.lidarrQualityProfileId;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "lidarrMetadataProfileId")) {
      updateInput.lidarrMetadataProfileId = payload.lidarrMetadataProfileId;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "lidarrMonitorMode")) {
      updateInput.lidarrMonitorMode = payload.lidarrMonitorMode;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "requestAutoApprove")) {
      updateInput.requestAutoApprove = payload.requestAutoApprove;
    }
    if (Object.prototype.hasOwnProperty.call(payload, "debugMode")) {
      updateInput.debugMode = payload.debugMode;
    }

    if (
      Object.prototype.hasOwnProperty.call(payload, "lidarrApiKey") &&
      payload.lidarrApiKey !== "********"
    ) {
      updateInput.lidarrApiKey = payload.lidarrApiKey;
    }

    for (const key of ["smtpHost", "smtpPort", "smtpUsername", "smtpFrom", "timeLimitMinHours", "timeLimitMaxDays", "defaultRequestLimit"] as const) {
      if (Object.prototype.hasOwnProperty.call(payload, key)) {
        Object.assign(updateInput, { [key]: payload[key] });
      }
    }
    if (
      Object.prototype.hasOwnProperty.call(payload, "smtpPassword") &&
      payload.smtpPassword !== "********"
    ) {
      updateInput.smtpPassword = payload.smtpPassword;
    }

    const isConnectionTest = Boolean(payload.testJellyfin || payload.testLidarr || payload.testEmail);
    const hasRange = payload.timeLimitMinHours !== undefined || payload.timeLimitMaxDays !== undefined;
    const currentConfig = isConnectionTest || hasRange ? await getRuntimeConfig() : null;

    if (hasRange && currentConfig) {
      const range = {
        minHours: updateInput.timeLimitMinHours ?? currentConfig.timeLimitMinHours,
        maxDays: updateInput.timeLimitMaxDays ?? currentConfig.timeLimitMaxDays
      };
      if (!isRangeValid(range)) {
        return jsonError("Minimum must be at least 1 hour and no more than the maximum", 400);
      }
    }

    const resolvedConfig = isConnectionTest
      ? {
          ...currentConfig,
          ...updateInput,
          jellyfinApiKey:
            updateInput.jellyfinApiKey === undefined
              ? currentConfig?.jellyfinApiKey ?? null
              : updateInput.jellyfinApiKey,
          lidarrApiKey:
            updateInput.lidarrApiKey === undefined
              ? currentConfig?.lidarrApiKey ?? null
              : updateInput.lidarrApiKey,
          smtpPassword:
            updateInput.smtpPassword === undefined
              ? currentConfig?.smtpPassword ?? null
              : updateInput.smtpPassword
        }
      : await updateConfig(updateInput);

    if (payload.testJellyfin) {
      if (!resolvedConfig.jellyfinUrl) {
        return jsonError("Set Jellyfin server URL before testing connection", 400);
      }
      if (!resolvedConfig.jellyfinApiKey) {
        return jsonError("Set Jellyfin API key before testing connection", 400);
      }

      const jellyfin = new JellyfinClient(resolvedConfig.jellyfinUrl, resolvedConfig.jellyfinApiKey);
      await jellyfin.healthCheck();
    }

    if (payload.testLidarr) {
      if (!resolvedConfig.lidarrUrl) {
        return jsonError("Set Lidarr server URL before testing connection", 400);
      }
      if (!resolvedConfig.lidarrApiKey) {
        return jsonError("Set Lidarr API key before testing connection", 400);
      }

      const lidarr = new LidarrClient(resolvedConfig.lidarrUrl, resolvedConfig.lidarrApiKey);
      await lidarr.healthCheck();
    }

    if (payload.testEmail) {
      if (!isEmailConfigured(resolvedConfig as RuntimeConfig)) {
        return jsonError("Set the mail server, port and from address first", 400);
      }
      const admin = await prisma.user.findUnique({ where: { id: actor.id }, select: { email: true } });
      if (!admin?.email) {
        return jsonError("Add your email on the Account page first", 400);
      }
      try {
        await sendEmail(resolvedConfig as RuntimeConfig, {
          to: admin.email,
          subject: "Songarr test email",
          text: "This is a test email from Songarr. Your mail settings work.",
          html: "<p>This is a test email from Songarr. Your mail settings work.</p>"
        });
      } catch (error) {
        return jsonError(error instanceof Error ? error.message : "Failed to send test email", 502);
      }
    }

    return jsonOk({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "Invalid settings payload", 400);
    }

    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to update settings", status);
  }
}
