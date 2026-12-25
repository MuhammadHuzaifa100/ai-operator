// In-memory rate limiter for auth endpoints. Single-instance only: on Vercel each
// serverless instance keeps its own buckets, so a determined attacker can spread
// requests across instances. For a multi-instance deploy, swap this for a shared
// store (for example a Postgres-backed counter table).
//
// The client IP is read from headers set by a trusted proxy/platform first, so
// a client cannot spoof it by sending X-Forwarded-For when the app is reached
// through Vercel or another proxy that sets a trusted header.
const buckets = new Map<string, { count: number; resetAt: number }>();

const MAX_BUCKETS = 10_000;

function prune(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, b] of buckets) {
    if (b.resetAt < now) buckets.delete(k);
    if (buckets.size < MAX_BUCKETS) return;
  }
}

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; remaining: number } {
  const now = Date.now();
  prune(now);
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1 };
  }
  if (b.count >= limit) return { ok: false, remaining: 0 };
  b.count += 1;
  return { ok: true, remaining: limit - b.count };
}

export function clientKey(req: Request): string {
  // Trusted platform/proxy headers take precedence over client-supplied ones.
  const vercel = req.headers.get('x-vercel-forwarded-for');
  if (vercel) {
    const ip = vercel.split(',')[0].trim();
    if (ip) return ip;
  }
  const real = req.headers.get('x-real-ip');
  if (real) {
    const ip = real.trim();
    if (ip) return ip;
  }
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const ip = fwd.split(',')[0].trim();
    if (ip) return ip;
  }
  return 'unknown';
}

// Test helper: clear all buckets.
export function resetRateLimit(): void {
  buckets.clear();
}