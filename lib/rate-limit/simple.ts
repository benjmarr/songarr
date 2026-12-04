import { pruneMemoryStore } from "@/lib/cache/bounded-store";
import { redis } from "@/lib/db/redis";

type RateLimitConfig = {
  max: number;
  windowSec: number;
};

type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
};

const memoryStore = new Map<string, { count: number; resetAt: number }>();

const inMemoryLimit = (key: string, config: RateLimitConfig): RateLimitResult => {
  const now = Date.now();
  const current = memoryStore.get(key);

  if (!current || current.resetAt <= now) {
    pruneMemoryStore(memoryStore, (entry) => entry.resetAt);
    memoryStore.set(key, { count: 1, resetAt: now + config.windowSec * 1000 });
    return { allowed: true, remaining: config.max - 1, retryAfterSec: config.windowSec };
  }

  current.count += 1;
  memoryStore.set(key, current);

  const remaining = Math.max(0, config.max - current.count);
  const retryAfterSec = Math.ceil((current.resetAt - now) / 1000);

  return {
    allowed: current.count <= config.max,
    remaining,
    retryAfterSec
  };
};

export const enforceRateLimit = async (
  key: string,
  config: RateLimitConfig
): Promise<RateLimitResult> => {
  if (!redis) {
    return inMemoryLimit(key, config);
  }

  try {
    const redisKey = `ratelimit:${key}`;
    await redis.connect().catch(() => undefined);

    // One transaction: a separate EXPIRE that failed after INCR left a counter that never reset,
    // so login:global could block every sign-in for good. NX keeps the window from sliding.
    const results = await redis
      .multi()
      .incr(redisKey)
      .expire(redisKey, config.windowSec, "NX")
      .ttl(redisKey)
      .exec();
    const failed = !results || results.some(([error]) => error);
    if (failed) {
      throw new Error("Rate limit transaction failed");
    }

    const count = Number(results[0][1]);
    const ttl = Number(results[2][1]);
    const remaining = Math.max(0, config.max - count);

    return {
      allowed: count <= config.max,
      remaining,
      retryAfterSec: ttl > 0 ? ttl : config.windowSec
    };
  } catch {
    return inMemoryLimit(key, config);
  }
};
