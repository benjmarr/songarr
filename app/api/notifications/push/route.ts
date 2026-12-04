import { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { jsonError, jsonOk } from "@/lib/http";
import { validateMutationRequest } from "@/lib/http/mutation-guard";
import { getVapidPublicKey } from "@/lib/notifications/push";

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) })
});
const unsubscribeSchema = z.object({ endpoint: z.string().min(1) });

const fail = (error: unknown) => {
  if (error instanceof z.ZodError) return jsonError(error.issues[0]?.message ?? "Invalid payload", 400);
  const status = (error as { status?: number }).status ?? 500;
  return jsonError(error instanceof Error ? error.message : "Request failed", status);
};

export async function GET(req: NextRequest) {
  try {
    await requireUser(req);
    return jsonOk({ publicKey: await getVapidPublicKey() });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const blocked = await validateMutationRequest(req);
    if (blocked) return blocked;
    const user = await requireUser(req);
    const { endpoint, keys } = subscribeSchema.parse(await req.json());
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth },
      update: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth }
    });
    return jsonOk({ ok: true });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const blocked = await validateMutationRequest(req);
    if (blocked) return blocked;
    const user = await requireUser(req);
    const { endpoint } = unsubscribeSchema.parse(await req.json());
    await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
    return jsonOk({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
