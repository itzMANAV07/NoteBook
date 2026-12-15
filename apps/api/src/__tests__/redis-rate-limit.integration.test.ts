import process from 'node:process';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Clock } from '@notebook/shared';
import { RedisRateLimitStore } from '../rate-limit/redis-rate-limit-store.js';
import { RateLimiter } from '../services/rate-limiter.js';

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url.trim() === '') {
    throw new Error(
      'REDIS_URL environment variable is required to run real Redis integration tests.',
    );
  }
  return url;
}

describe('RedisRateLimitStore (real Redis 7.4 integration)', () => {
  let redis: Redis | undefined;

  beforeAll(async () => {
    const client = new Redis(requireRedisUrl());
    redis = client;
    await client.flushdb();
  });

  afterAll(async () => {
    if (redis !== undefined) {
      await redis.quit();
    }
  });

  it('atomically enforces Lua sliding-window rate limits against real Redis', async () => {
    if (redis === undefined) {
      throw new Error('Redis client not initialized');
    }
    let now = 1_700_000_000_000;
    const clock: Clock = { nowMs: () => now, nowDate: () => new Date(now) };
    const limiter = new RateLimiter(
      new RedisRateLimitStore(redis, clock),
      { zip: { limit: 2, windowMs: 1_000 } },
      clock,
    );

    const r1 = await limiter.check('zip', '192.0.2.10');
    const r2 = await limiter.check('zip', '192.0.2.10');
    const r3 = await limiter.check('zip', '192.0.2.10');
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);

    now += 1_100;
    const r4 = await limiter.check('zip', '192.0.2.10');
    expect(r4.allowed).toBe(true);
  });
});
