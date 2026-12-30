import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RequestLimitMode, Role } from "@prisma/client";

const { requireUser, db, tx, transaction } = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    user: { update: vi.fn(), count: vi.fn() },
    session: { deleteMany: vi.fn() }
  };
  return {
    requireUser: vi.fn(),
    tx,
    transaction: vi.fn(),
    db: {
      user: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
      session: { deleteMany: vi.fn() },
      request: { groupBy: vi.fn() }
    }
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: { ...db, $transaction: transaction } }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => {
    const user = await requireUser();
    if (user.role !== Role.ADMIN) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return user;
  }
}));
vi.mock("@/lib/http/mutation-guard", () => ({ validateMutationRequest: async () => null }));
vi.mock("@/lib/settings/store", () => ({ getRuntimeConfig: async () => ({ defaultRequestLimit: 15 }) }));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  username: id,
  jellyfinUserId: null,
  role: Role.USER,
  lastLoginAt: null,
  blockedAt: null,
  requestLimitMode: RequestLimitMode.DEFAULT,
  requestLimit: null,
  _count: { requests: 0 },
  sessions: [],
  ...over
});

const get = async () => {
  const { GET } = await import("../app/api/people/route");
  return GET(new NextRequest("http://localhost:3000/api/people"));
};

const patch = async (body: unknown, id = "ann") => {
  const { PATCH } = await import("../app/api/people/[id]/route");
  const req = new NextRequest(`http://localhost:3000/api/people/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body)
  });
  return PATCH(req, { params: Promise.resolve({ id }) });
};

beforeEach(() => {
  vi.clearAllMocks();
  requireUser.mockResolvedValue({ id: "boss", role: Role.ADMIN });
  transaction.mockImplementation(async (run: (client: typeof tx) => unknown) => run(tx));
  tx.user.count.mockResolvedValue(1);
  db.user.findUnique.mockResolvedValue({ id: "ann" });
  db.user.findFirst.mockResolvedValue({ id: "boss", passwordHash: "x" });
  db.user.findMany.mockResolvedValue([row("ann")]);
  db.request.groupBy.mockResolvedValue([]);
});

describe("GET /api/people", () => {
  it("is for admins only", async () => {
    requireUser.mockResolvedValue({ id: "ann", role: Role.USER });
    expect((await get()).status).toBe(403);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("lists blocked people last, then newest sign-in first, never signed in last", async () => {
    db.user.findMany.mockResolvedValue([
      row("never"),
      row("blocked", { blockedAt: new Date("2026-12-01"), lastLoginAt: new Date("2026-12-29") }),
      row("old", { lastLoginAt: new Date("2026-11-01") }),
      row("new", {
        jellyfinUserId: "jf-1",
        lastLoginAt: new Date("2026-12-20"),
        sessions: [{ id: "s1" }],
        _count: { requests: 9 }
      })
    ]);
    db.request.groupBy.mockResolvedValue([{ requestedById: "new", _count: { _all: 4 } }]);

    const body = await (await get()).json();

    expect(body.defaultRequestLimit).toBe(15);
    expect(body.people.map((person: { id: string }) => person.id)).toEqual(["new", "old", "never", "blocked"]);
    expect(body.people[0]).toEqual({
      id: "new",
      username: "new",
      provider: "jellyfin",
      role: "USER",
      lastLoginAt: "2026-12-20T00:00:00.000Z",
      blockedAt: null,
      requestLimitMode: "DEFAULT",
      requestLimit: null,
      totalRequests: 9,
      weekRequests: 4,
      signedIn: true,
      setupAdmin: false
    });
    expect(body.people[1]).toMatchObject({ provider: "local", signedIn: false, weekRequests: 0 });
    expect(db.user.findMany.mock.calls[0][0].select.sessions.where.expiresAt.gt).toBeInstanceOf(Date);
    expect(db.request.groupBy.mock.calls[0][0].where.status).toEqual({ not: "REJECTED" });
  });
});

describe("GET /api/people, blocked with a leftover session", () => {
  it("is not shown as signed in", async () => {
    db.user.findMany.mockResolvedValue([row("ann", { blockedAt: new Date("2026-12-01"), sessions: [{ id: "s1" }] })]);
    expect((await (await get()).json()).people[0].signedIn).toBe(false);
  });
});

describe("PATCH /api/people/[id]", () => {
  it("is for admins only", async () => {
    requireUser.mockResolvedValue({ id: "bob", role: Role.USER });
    expect((await patch({ action: "block" })).status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([{ action: "role", role: "USER" }, { action: "block" }, { action: "signOut" }])(
    "refuses $action on yourself",
    async (body) => {
      const response = await patch(body, "boss");
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("You can't change your own account here");
      expect(transaction).not.toHaveBeenCalled();
      expect(db.session.deleteMany).not.toHaveBeenCalled();
    }
  );

  it("404s for someone who doesn't exist", async () => {
    db.user.findUnique.mockResolvedValue(null);
    const response = await patch({ action: "unblock" });
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("Person not found");
  });

  it.each([{ action: "role", role: "USER" }, { action: "block" }])(
    "won't $action the only active admin",
    async (body) => {
      tx.user.count.mockResolvedValue(0);
      const response = await patch(body);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("Songarr needs at least one admin");
      expect(tx.user.count).toHaveBeenCalledWith({ where: { role: "ADMIN", blockedAt: null } });
      expect(tx.$executeRaw).toHaveBeenCalled();
    }
  );

  it("changes a role", async () => {
    const response = await patch({ action: "role", role: "ADMIN" });
    expect(response.status).toBe(200);
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "ann" }, data: { role: "ADMIN" } });
    expect(tx.session.deleteMany).not.toHaveBeenCalled();
    expect((await response.json()).person).toMatchObject({ id: "ann", provider: "local" });
  });

  it("blocks and signs out in one transaction", async () => {
    expect((await patch({ action: "block" })).status).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "ann" }, data: { blockedAt: expect.any(Date) } });
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "ann" } });
  });

  it("unblocks", async () => {
    expect((await patch({ action: "unblock" })).status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "ann" }, data: { blockedAt: null } });
  });

  it("signs someone out", async () => {
    expect((await patch({ action: "signOut" })).status).toBe(200);
    expect(db.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "ann" } });
  });

  it.each([
    [{ mode: "UNLIMITED", limit: 4 }, null],
    [{ mode: "DEFAULT" }, null],
    [{ mode: "CUSTOM", limit: 4 }, 4]
  ])("sets the limit %o", async (input, stored) => {
    expect((await patch({ action: "limit", ...input })).status).toBe(200);
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "ann" },
      data: { requestLimitMode: input.mode, requestLimit: stored }
    });
  });

  it.each([
    { action: "limit", mode: "CUSTOM" },
    { action: "limit", mode: "CUSTOM", limit: 0 },
    { action: "limit", mode: "CUSTOM", limit: 1.5 },
    { action: "limit", mode: "CUSTOM", limit: 3_000_000_000 },
    { action: "delete" }
  ])("rejects %o", async (body) => {
    if ("limit" in body && body.limit === 3_000_000_000) {
      expect((await (await patch(body)).json()).error).toBe("Use 10,000 or fewer");
    }
    expect((await patch(body)).status).toBe(400);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe("the account made at setup", () => {
  beforeEach(() => db.user.findFirst.mockResolvedValue({ id: "ann", passwordHash: "x" }));

  it.each([{ action: "role", role: Role.USER }, { action: "block" }])("can't be changed by %o", async (body) => {
    const response = await patch(body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("The account made at setup can't be made a regular user or blocked");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("isn't the oldest admin when that admin has no local password", async () => {
    db.user.findFirst.mockResolvedValue({ id: "ann", passwordHash: null });
    expect((await patch({ action: "block" })).status).toBe(200);
  });

  it("is marked in the list", async () => {
    const body = await (await get()).json();
    expect(body.people[0]).toMatchObject({ id: "ann", setupAdmin: true });
  });

  it("can still get a limit", async () => {
    expect((await patch({ action: "limit", mode: "UNLIMITED" })).status).toBe(200);
  });
});
