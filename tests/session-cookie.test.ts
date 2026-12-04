import { describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/env", () => ({ isProduction: true }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
const getEffectiveAppUrl = vi.fn(async () => "http://localhost:3000");
vi.mock("@/lib/runtime/app-config", () => ({ getEffectiveAppUrl }));

const { attachSessionCookie } = await import("../lib/auth/session");

const secureFlagFor = async (url: string, headers: Record<string, string> = {}) => {
  const response = await attachSessionCookie(new NextRequest(url, { headers }), NextResponse.json({}), "token", new Date(Date.now() + 60_000));
  return response.cookies.get("songarr_session")?.secure;
};

describe("session cookie Secure flag", () => {
  it("is set for https through a proxy even when the App URL says http", async () => {
    expect(await secureFlagFor("http://songarr:3000/api/auth/login", { "x-forwarded-proto": "https" })).toBe(true);
  });

  it("is not set on the plain http LAN address even when the App URL says https", async () => {
    getEffectiveAppUrl.mockResolvedValueOnce("https://musicrequests.example");
    expect(await secureFlagFor("http://192.168.1.10:30000/api/auth/login")).toBe(false);
  });
});
