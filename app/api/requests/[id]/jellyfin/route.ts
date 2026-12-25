import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { jsonError } from "@/lib/http";
import { findJellyfinLink } from "@/lib/jellyfin/link";
import { getRequestStatusGroup } from "@/lib/requests/status-labels";
import { getRuntimeConfig } from "@/lib/settings/store";

// "Open in Jellyfin" on the Requests page: looks the album up when tapped, as Jellyfin may have scanned it since
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req);
    const { id } = await context.params;
    const request = await prisma.request.findUnique({ where: { id } });
    if (
      !request ||
      (request.requestedById !== user.id && user.role !== Role.ADMIN) ||
      getRequestStatusGroup(request.status) !== "ready"
    ) {
      return jsonError("Request not found", 404);
    }
    const link = await findJellyfinLink(await getRuntimeConfig(), request.artistName, request.albumTitle);
    return link ? NextResponse.redirect(link, 302) : jsonError("Jellyfin links are off", 404);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to open Jellyfin", status);
  }
}
