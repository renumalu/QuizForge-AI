// Token-bucket rate limiter. Per-isolate in-memory state — good enough for
// demos and abuse spikes; production would move this to Redis / KV.
//
// Usage:
//   assertRateLimit({ key: `askKit:${userId ?? ip}`, capacity: 20, refillPerMin: 10 })

interface Bucket {
  tokens: number;
  updated: number;
}

const buckets = new Map<string, Bucket>();

export class RateLimitError extends Error {
  status = 429;
  constructor(public retryAfterSec: number) {
    super(`Too many requests. Try again in ${retryAfterSec}s.`);
    this.name = "RateLimitError";
  }
}

export function assertRateLimit(opts: {
  key: string;
  capacity: number; // max burst
  refillPerMin: number; // sustained rate
}) {
  const now = Date.now();
  const refillPerMs = opts.refillPerMin / 60000;
  const b = buckets.get(opts.key) ?? { tokens: opts.capacity, updated: now };
  const elapsed = now - b.updated;
  b.tokens = Math.min(opts.capacity, b.tokens + elapsed * refillPerMs);
  b.updated = now;
  if (b.tokens < 1) {
    const retry = Math.ceil((1 - b.tokens) / refillPerMs / 1000);
    buckets.set(opts.key, b);
    throw new RateLimitError(Math.max(1, retry));
  }
  b.tokens -= 1;
  buckets.set(opts.key, b);
}

// Derive a stable rate-limit key from a request, preferring the authenticated
// user, falling back to IP.
export function rateKeyFor(name: string, userId: string | null, request?: Request): string {
  if (userId) return `${name}:u:${userId}`;
  const ip =
    request?.headers.get("cf-connecting-ip") ||
    request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request?.headers.get("x-real-ip") ||
    "anon";
  return `${name}:ip:${ip}`;
}
