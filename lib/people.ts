import { getSetupAdminId } from "@/lib/auth/setup-admin";
import { prisma } from "@/lib/db/prisma";
import { countedRequestsWhere } from "@/lib/requests/limit";

// Everyone, or just `id`
export const loadPeople = async (id?: string) => {
  const now = new Date();
  const [users, weekCounts, setupAdminId] = await Promise.all([
    prisma.user.findMany({
      where: { id },
      select: {
        id: true,
        username: true,
        jellyfinUserId: true,
        role: true,
        lastLoginAt: true,
        blockedAt: true,
        requestLimitMode: true,
        requestLimit: true,
        _count: { select: { requests: true } },
        sessions: { where: { expiresAt: { gt: now } }, select: { id: true }, take: 1 }
      }
    }),
    prisma.request.groupBy({
      by: ["requestedById"],
      where: { requestedById: id, ...countedRequestsWhere(now) },
      _count: { _all: true }
    }),
    getSetupAdminId()
  ]);
  const week = new Map(weekCounts.map((row) => [row.requestedById, row._count._all]));

  // Blocked last, then newest sign-in first, never signed in last
  users.sort(
    (a, b) =>
      Number(!!a.blockedAt) - Number(!!b.blockedAt) ||
      (b.lastLoginAt?.getTime() ?? 0) - (a.lastLoginAt?.getTime() ?? 0)
  );

  return users.map(({ jellyfinUserId, _count, sessions, ...user }) => ({
    ...user,
    provider: jellyfinUserId ? ("jellyfin" as const) : ("local" as const),
    totalRequests: _count.requests,
    weekRequests: week.get(user.id) ?? 0,
    // A sign-in racing a block can leave a session behind
    signedIn: !user.blockedAt && sessions.length > 0,
    setupAdmin: user.id === setupAdminId
  }));
};
