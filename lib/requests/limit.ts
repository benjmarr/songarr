import { Prisma, RequestLimitMode, RequestStatus, Role, User } from "@prisma/client";

export const REQUEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const countedRequestsWhere = (now: Date) => ({
  createdAt: { gte: new Date(now.getTime() - REQUEST_WINDOW_MS) },
  status: { not: RequestStatus.REJECTED }
});

// null means unlimited
export const effectiveRequestLimit = (
  user: Pick<User, "role" | "requestLimitMode" | "requestLimit">,
  defaultLimit: number
): number | null => {
  if (user.requestLimitMode === RequestLimitMode.UNLIMITED) return null;
  if (user.requestLimitMode === RequestLimitMode.CUSTOM && user.requestLimit !== null) return user.requestLimit;
  return user.role === Role.ADMIN ? null : defaultLimit;
};

export const formatFreeIn = (ms: number) => {
  const [unit, size] =
    ms < 3_600_000 ? (["minute", 60_000] as const)
    : ms < 86_400_000 ? (["hour", 3_600_000] as const)
    : (["day", 86_400_000] as const);
  return new Intl.RelativeTimeFormat("en", { numeric: "always" }).format(Math.ceil(ms / size), unit);
};

// `oldest` is the request whose expiry frees the next slot: not the very oldest when `used` is over `limit`
export const getRequestUsage = async (
  db: Prisma.TransactionClient,
  userId: string,
  now = new Date(),
  limit: number | null = null
) => {
  const where = { requestedById: userId, ...countedRequestsWhere(now) };
  const used = await db.request.count({ where });
  const first = await db.request.findFirst({
    where,
    orderBy: { createdAt: "asc" },
    skip: limit === null ? 0 : Math.max(0, used - limit),
    select: { createdAt: true }
  });
  return { used, oldest: first?.createdAt ?? null };
};

export const assertUnderRequestLimit = async (
  tx: Prisma.TransactionClient,
  userId: string,
  defaultLimit: number,
  now = new Date()
) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { role: true, requestLimitMode: true, requestLimit: true }
  });
  const limit = user ? effectiveRequestLimit(user, defaultLimit) : null;
  if (limit === null) return;

  const { used, oldest } = await getRequestUsage(tx, userId, now, limit);
  if (used < limit || !oldest) return;

  const freeIn = formatFreeIn(oldest.getTime() + REQUEST_WINDOW_MS - now.getTime());
  throw Object.assign(
    new Error(`You've reached your limit of ${limit} ${limit === 1 ? "request" : "requests"} this week. Your next one is free ${freeIn}.`),
    { status: 429 }
  );
};
