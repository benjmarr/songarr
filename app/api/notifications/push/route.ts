import { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { jsonError, jsonOk } from "@/lib/http";
import { validateMutationRequest } from "@/lib/http/mutation-guard";
import { getVapidPublicKey } from "@/lib/notifications/push";
import { isUnsafeHostname, resolveToUnsafeAddress } from "@/lib/http/ssrf";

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

// Block a subscription whose endpoint points at an internal host, so a logged-in user can't turn
// our later web-push delivery into a request to a private service (SSRF). DNS failures fall through:
// an endpoint that can't resolve can't reach anything, and real push services resolve fine.
const assertSafeEndpoint = async (endpoint: string) => {
  const { hostname } = new URL(endpoint);
  if (isUnsafeHostname(hostname)) {
    throw Object.assign(new Error("Endpoint host is not allowed"), { status: 400 });
  }
  const unsafe = await resolveToUnsafeAddress(hostname).catch(() => null);
  if (unsafe) {
    throw Object.assign(new Error("Endpoint host is not allowed"), { status: 400 });
  }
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
    await assertSafeEndpoint(endpoint);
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
