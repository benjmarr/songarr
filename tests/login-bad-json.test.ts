import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: vi.fn(async () => null) }));
vi.mock("@/lib/app-state", () => ({ isAppInitialized: vi.fn(async () => true) }));
vi.mock("@/lib/runtime/secret", () => ({ getRuntimeSecret: vi.fn(async () => "s") }));

describe("login with a malformed body", () => {
  beforeEach(() => vi.clearAllMocks());
  it("returns 400, not 500, when the JSON body cannot be parsed", async () => {
    const route = await import("../app/api/auth/login/route");
    const res = await route.POST(
      new NextRequest("http://localhost/api/auth/login", { method: "POST", body: "not json" })
    );
    expect(res.status).toBe(400);
  });
});
