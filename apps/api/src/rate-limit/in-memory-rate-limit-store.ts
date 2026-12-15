import type { Clock, RateLimitDecision, RateLimitStore } from '@notebook/shared';

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly timestamps = new Map<string, number[]>();
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const now = this.clock.nowMs();
    const cutoff = now - windowMs;
    const current = this.timestamps.get(key) ?? [];
    const active = current.filter((ts) => ts > cutoff);

    if (active.length >= limit) {
      this.timestamps.set(key, active);
      const oldest = active.at(0) ?? now;
      return Promise.resolve({
        allowed: false,
        remaining: 0,
        resetAtMs: oldest + windowMs,
      });
    }

    active.push(now);
    this.timestamps.set(key, active);
    const oldest = active.at(0) ?? now;
    return Promise.resolve({
      allowed: true,
      remaining: Math.max(0, limit - active.length),
      resetAtMs: oldest + windowMs,
    });
  }
}
