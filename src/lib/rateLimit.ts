/** In-memory sliding-window rate limiter (per process). Documented as single-node. */
type Bucket = { hits: number[]; blockedUntil: number };

const globalForLimiter = globalThis as typeof globalThis & { __ludatomLimiter?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = globalForLimiter.__ludatomLimiter ?? new Map();
globalForLimiter.__ludatomLimiter = buckets;

export interface RateLimitResult {
  ok: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export function rateLimit(key: string, limit: number, windowMs: number, blockMs = 0): RateLimitResult {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [k, bucket] of buckets) {
      if (bucket.hits.length === 0 && bucket.blockedUntil < now) buckets.delete(k);
    }
  }
  const bucket = buckets.get(key) ?? { hits: [], blockedUntil: 0 };
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);

  if (bucket.blockedUntil > now) {
    buckets.set(key, bucket);
    return { ok: false, retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000), remaining: 0 };
  }
  if (bucket.hits.length >= limit) {
    bucket.blockedUntil = now + (blockMs || windowMs);
    buckets.set(key, bucket);
    return { ok: false, retryAfterSeconds: Math.ceil((blockMs || windowMs) / 1000), remaining: 0 };
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return { ok: true, retryAfterSeconds: 0, remaining: Math.max(0, limit - bucket.hits.length) };
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}
