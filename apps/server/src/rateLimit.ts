/**
 * Small in-memory fixed-window rate limiter. Fine for a single server process
 * (this app runs exactly one). State resets on restart, which is acceptable here.
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = Date.now();

  constructor(private readonly enabled = true) {}

  /** Returns seconds to wait if the limit is exceeded, otherwise 0 (and records the hit). */
  hit(key: string, limit: number, windowMs: number): number {
    if (!this.enabled) return 0;
    const now = Date.now();
    this.sweep(now);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + windowMs });
      return 0;
    }
    entry.count++;
    if (entry.count > limit) return Math.ceil((entry.resetAt - now) / 1000);
    return 0;
  }

  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
