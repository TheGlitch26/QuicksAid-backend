// Simple in-memory fixed-window limiter (one server process). Used against password and code guessing.
// With several instances this moves to Redis (PLAN.md → Later).
export interface RateLimiter {
  /** Counts one attempt; returns false when the key is over its limit. */
  hit(key: string): boolean;
  reset(key: string): void;
}

export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }, now = () => Date.now()): RateLimiter {
  const buckets = new Map<string, { count: number; until: number }>();

  return {
    hit(key) {
      const time = now();
      const bucket = buckets.get(key);
      if (!bucket || bucket.until <= time) {
        buckets.set(key, { count: 1, until: time + windowMs });
        if (buckets.size > 10_000) {
          for (const [k, b] of buckets) if (b.until <= time) buckets.delete(k);
        }
        return true;
      }
      bucket.count += 1;
      return bucket.count <= limit;
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}
