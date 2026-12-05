import type { RequestHandler } from 'express';
import { HttpError } from './errors';

/** Fixed-window counter per key, kept in memory (one server process). */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; reset: number }>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Counts one hit. `retryAfter` is in seconds. */
  take(key: string): { ok: boolean; retryAfter: number } {
    const t = this.now();
    let h = this.hits.get(key);
    if (!h || h.reset <= t) {
      h = { count: 0, reset: t + this.windowMs };
      this.hits.set(key, h);
      if (this.hits.size > 50_000) this.sweep();
    }
    h.count++;
    return { ok: h.count <= this.limit, retryAfter: Math.max(1, Math.ceil((h.reset - t) / 1000)) };
  }

  /** Whether a key is still under the limit, without counting a hit. */
  peek(key: string): { ok: boolean; retryAfter: number } {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || h.reset <= t) return { ok: true, retryAfter: 0 };
    return { ok: h.count < this.limit, retryAfter: Math.max(1, Math.ceil((h.reset - t) / 1000)) };
  }

  /** Forgets expired windows. */
  sweep(): void {
    const t = this.now();
    for (const [k, h] of this.hits) if (h.reset <= t) this.hits.delete(k);
  }

  /** Forgets everything (tests). */
  clear(): void {
    this.hits.clear();
  }

  get size(): number {
    return this.hits.size;
  }
}

/** Middleware: 429 `rate_limited` once a key goes over the limit. */
export function rateLimit(limiter: RateLimiter, key: (req: Parameters<RequestHandler>[0]) => string): RequestHandler {
  return (req, res, next) => {
    const r = limiter.take(key(req));
    if (r.ok) return next();
    res.setHeader('Retry-After', String(r.retryAfter));
    next(new HttpError(429, 'rate_limited', `Too many requests. Try again in ${r.retryAfter} s.`));
  };
}

/**
 * Who a request comes from, for rate limits: an IPv4 address, or the /64 network of an IPv6 one (one home or
 * phone gets a whole /64, so limiting single IPv6 addresses would limit nobody).
 */
export function clientKey(ip: string | undefined): string {
  if (!ip) return '?';
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(':')) return ip;
  const bare = ip.split('%')[0].toLowerCase();
  const [head, tail] = bare.split('::');
  const left = head ? head.split(':') : [];
  const right = tail === undefined ? [] : tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
