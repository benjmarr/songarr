import { Prisma, RequestLimitMode, Role } from "@prisma/client";
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { isSetupAdmin } from "@/lib/auth/setup-admin";
import { prisma } from "@/lib/db/prisma";
import { jsonError, jsonOk } from "@/lib/http";
import { validateMutationRequest } from "@/lib/http/mutation-guard";
import { loadPeople } from "@/lib/people";

const updateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("role"), role: z.enum(Role) }),
  z.object({ action: z.literal("block") }),
  z.object({ action: z.literal("unblock") }),
  z.object({ action: z.literal("signOut") }),
  z
    .object({
      action: z.literal("limit"),
      mode: z.enum(RequestLimitMode),
      limit: z.number().int().min(1).max(10_000, "Use 10,000 or fewer").optional()
    })
    .refine((body) => body.mode !== RequestLimitMode.CUSTOM || body.limit !== undefined, {
      message: "Enter a number for a custom limit"
    })
]);

// The lock stops two admins demoting or blocking each other at once; throwing rolls the change back
const keepingAnAdmin = (change: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('people'))`;
    await change(tx);
    if ((await tx.user.count({ where: { role: Role.ADMIN, blockedAt: null } })) === 0) {
      throw Object.assign(new Error("Songarr needs at least one admin"), { status: 400 });
    }
  });

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const blocked = await validateMutationRequest(req);
    if (blocked) return blocked;

    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = updateSchema.parse(await req.json());

    if (id === admin.id && ["role", "block", "signOut"].includes(body.action)) {
      return jsonError("You can't change your own account here", 400);
    }
    if ((body.action === "role" || body.action === "block") && (await isSetupAdmin(id))) {
      return jsonError("The account made at setup can't be made a regular user or blocked", 400);
    }
    if (!(await prisma.user.findUnique({ where: { id }, select: { id: true } }))) {
      return jsonError("Person not found", 404);
    }

    switch (body.action) {
      case "role":
        await keepingAnAdmin((tx) => tx.user.update({ where: { id }, data: { role: body.role } }));
        break;
      case "block":
        await keepingAnAdmin(async (tx) => {
          await tx.user.update({ where: { id }, data: { blockedAt: new Date() } });
          await tx.session.deleteMany({ where: { userId: id } });
        });
        break;
      case "unblock":
        await prisma.user.update({ where: { id }, data: { blockedAt: null } });
        break;
      case "signOut":
        await prisma.session.deleteMany({ where: { userId: id } });
        break;
      case "limit":
        await prisma.user.update({
          where: { id },
          data: {
            requestLimitMode: body.mode,
            requestLimit: body.mode === RequestLimitMode.CUSTOM ? body.limit : null
          }
        });
        break;
    }

    const [person] = await loadPeople(id);
    return jsonOk({ person });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "Invalid payload", 400);
    }

    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to update person", status);
  }
}
