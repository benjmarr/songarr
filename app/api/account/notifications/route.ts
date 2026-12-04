import { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { jsonError, jsonOk } from "@/lib/http";
import { validateMutationRequest } from "@/lib/http/mutation-guard";
import { isWithinRange } from "@/lib/notifications/time-limit";
import { getRuntimeConfig } from "@/lib/settings/store";

const schema = z.object({
  email: z.union([z.literal("").transform(() => null), z.string().trim().email(), z.null()]),
  timeLimitValue: z.number().int().min(1),
  timeLimitUnit: z.enum(["HOURS", "DAYS"]),
  artistNotifyMode: z.enum(["EVERY_ALBUM", "FIRST_ALBUM", "OFF"])
});

export async function PUT(req: NextRequest) {
  try {
    const blocked = await validateMutationRequest(req);
    if (blocked) return blocked;

    const user = await requireUser(req);
    const data = schema.parse(await req.json());
    const config = await getRuntimeConfig();
    const range = { minHours: config.timeLimitMinHours, maxDays: config.timeLimitMaxDays };
    if (!isWithinRange(data.timeLimitValue, data.timeLimitUnit, range)) {
      return jsonError(`Choose between ${range.minHours} hours and ${range.maxDays} days`, 400);
    }
    await prisma.user.update({ where: { id: user.id }, data });
    return jsonOk({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "Invalid payload", 400);
    }
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to save", status);
  }
}
