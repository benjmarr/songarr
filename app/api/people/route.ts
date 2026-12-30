import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/session";
import { jsonError, jsonOk } from "@/lib/http";
import { loadPeople } from "@/lib/people";
import { getRuntimeConfig } from "@/lib/settings/store";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);

    const [people, { defaultRequestLimit }] = await Promise.all([loadPeople(), getRuntimeConfig()]);
    return jsonOk({ people, defaultRequestLimit });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return jsonError(error instanceof Error ? error.message : "Failed to load people", status);
  }
}
