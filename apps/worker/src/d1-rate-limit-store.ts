import type { Clock, RateLimitDecision, RateLimitStore } from '@notebook/shared';
import type { D1DatabaseLike } from './d1-types.js';

interface RateLimitRow {
  readonly count: number;
  readonly reset_at_ms: number;
}

export class D1RateLimitStore implements RateLimitStore {
  private readonly db: D1DatabaseLike;
  private readonly clock: Clock;

  constructor(db: D1DatabaseLike, clock: Clock) {
    this.db = db;
    this.clock = clock;
  }

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const nowMs = this.clock.nowMs();
    const nextResetMs = nowMs + windowMs;

    const row = await this.db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, count, reset_at_ms)
         VALUES (?, 1, ?)
         ON CONFLICT (bucket_key) DO UPDATE SET
           count = CASE WHEN rate_limits.reset_at_ms <= ? THEN 1 ELSE rate_limits.count + 1 END,
           reset_at_ms = CASE WHEN rate_limits.reset_at_ms <= ? THEN excluded.reset_at_ms ELSE rate_limits.reset_at_ms END
         RETURNING count, reset_at_ms`,
      )
      .bind(key, nextResetMs, nowMs, nowMs)
      .first<RateLimitRow>();

    if (row === null) {
      throw new Error(`Failed to update D1 rate limit bucket for ${key}.`);
    }

    return {
      allowed: row.count <= limit,
      remaining: Math.max(0, limit - row.count),
      resetAtMs: row.reset_at_ms,
    };
  }
}
