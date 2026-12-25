import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Role } from "@prisma/client";

const requireUser = vi.fn();
const findUnique = vi.fn();
const update = vi.fn();
const retryFailedRequest = vi.fn();
const approvePendingRequest = vi.fn();

vi.mock("@/lib/db/prisma", () => ({ prisma: { request: { findUnique, update, delete: vi.fn() } } }));
vi.mock("@/lib/auth/session", () => ({
  requireUser,
  requireAdmin: async (req: NextRequest) => {
    const user = await requireUser(req);
    if (user.role !== Role.ADMIN) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return user;
  }
}));
vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: async () => null }));
vi.mock("@/lib/requests/service", () => ({ retryFailedRequest, approvePendingRequest }));

const patch = async (action: string) => {
  const { PATCH } = await import("../app/api/requests/[id]/route");
  const req = new NextRequest("http://localhost:3000/api/requests/req-1", {
    method: "PATCH",
    body: JSON.stringify({ action }),
    headers: { "Content-Type": "application/json" }
  });
  return PATCH(req, { params: Promise.resolve({ id: "req-1" }) });
};

describe("PATCH /api/requests/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findUnique.mockResolvedValue({ id: "req-1", requestedById: "ann", status: "FAILED" });
    retryFailedRequest.mockResolvedValue({ id: "req-1", status: "SUBMITTED" });
  });

  it("lets the person who made a request try it again", async () => {
    requireUser.mockResolvedValue({ id: "ann", role: Role.USER });
    const response = await patch("retry");
    expect(response.status).toBe(200);
    expect(retryFailedRequest).toHaveBeenCalledWith("req-1");
  });

  it("lets an admin try anyone's request again", async () => {
    requireUser.mockResolvedValue({ id: "boss", role: Role.ADMIN });
    expect((await patch("retry")).status).toBe(200);
    expect(retryFailedRequest).toHaveBeenCalledWith("req-1");
  });

  it("does not let other users try someone else's request again", async () => {
    requireUser.mockResolvedValue({ id: "bob", role: Role.USER });
    const response = await patch("retry");
    expect(response.status).toBe(404); // same answer as a request that doesn't exist: no peeking at others' requests
    expect(retryFailedRequest).not.toHaveBeenCalled();
  });

  it("still keeps approving for admins", async () => {
    requireUser.mockResolvedValue({ id: "ann", role: Role.USER });
    expect((await patch("approve")).status).toBe(403);
    expect(approvePendingRequest).not.toHaveBeenCalled();
  });
});
