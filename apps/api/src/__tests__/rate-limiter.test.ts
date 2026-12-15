import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '@notebook/shared';
import { InMemoryRateLimitStore } from '../rate-limit/in-memory-rate-limit-store.js';
import { RedisRateLimitStore, type RedisEvalClient } from '../rate-limit/redis-rate-limit-store.js';
import { RateLimiter } from '../services/rate-limiter.js';

function createSteppingClock(initialMs = 1_700_000_000_000): {
  readonly clock: Clock;
  advance(ms: number): void;
} {
  let current = initialMs;
  return {
    clock: {
      nowMs: () => current,
      nowDate: () => new Date(current),
    },
    advance(ms: number) {
      current += ms;
    },
  };
}

describe('InMemoryRateLimitStore & RateLimiter', () => {
  it('enforces sliding window counts per bucket and ip without cross-bucket interference', async () => {
    const stepper = createSteppingClock();
    const store = new InMemoryRateLimitStore(stepper.clock);
    const limiter = new RateLimiter(
      store,
      {
        write: { limit: 2, windowMs: 1_000 },
        zip: { limit: 1, windowMs: 5_000 },
      },
      stepper.clock,
    );

    const w1 = await limiter.check('write', '203.0.113.10');
    expect(w1.allowed).toBe(true);
    expect(w1.remaining).toBe(1);
    expect(w1.limit).toBe(2);

    stepper.advance(400);
    const w2 = await limiter.check('write', '203.0.113.10');
    expect(w2.allowed).toBe(true);
    expect(w2.remaining).toBe(0);

    // 3rd request within rolling 1000ms window is blocked cleanly
    stepper.advance(200);
    const w3 = await limiter.check('write', '203.0.113.10');
    expect(w3.allowed).toBe(false);
    expect(w3.remaining).toBe(0);
    expect(w3.retryAfterSeconds).toBe(1);

    // Separate bucket ('zip') and separate IP are unaffected
    const z1 = await limiter.check('zip', '203.0.113.10');
    expect(z1.allowed).toBe(true);
    const otherIp = await limiter.check('write', '203.0.113.11');
    expect(otherIp.allowed).toBe(true);

    // Advance past oldest write timestamp (initial + 1000ms -> already at +600, advance +401ms)
    stepper.advance(401);
    const w4 = await limiter.check('write', '203.0.113.10');
    expect(w4.allowed).toBe(true);
    expect(w4.remaining).toBe(0);
  });

  it('uses strict default policies for write, zip, abuse, and read', async () => {
    const { clock } = createSteppingClock();
    const limiter = new RateLimiter(new InMemoryRateLimitStore(clock));

    expect((await limiter.check('write', '1.1.1.1')).limit).toBe(60);
    expect((await limiter.check('zip', '1.1.1.1')).limit).toBe(10);
    expect((await limiter.check('abuse', '1.1.1.1')).limit).toBe(5);
    expect((await limiter.check('read', '1.1.1.1')).limit).toBe(240);
  });
});

describe('RedisRateLimitStore', () => {
  it('executes atomic Lua sliding-window script and translates Redis tuple output cleanly', async () => {
    const { clock } = createSteppingClock(1_700_000_005_000);
    const evalMock = vi
      .fn<RedisEvalClient['eval']>()
      .mockResolvedValueOnce([1, 9, 1_700_000_065_000])
      .mockResolvedValueOnce([0, 0, 1_700_000_065_000])
      .mockResolvedValueOnce('corrupt-reply');

    const store = new RedisRateLimitStore({ eval: evalMock }, clock);

    const first = await store.consume('zip:10.0.0.1', 10, 60_000);
    expect(first).toEqual({
      allowed: true,
      remaining: 9,
      resetAtMs: 1_700_000_065_000,
    });
    expect(evalMock).toHaveBeenCalledTimes(1);
    const firstCall = evalMock.mock.calls.at(0);
    expect(firstCall?.[0]).toContain('ZREMRANGEBYSCORE');
    expect(firstCall?.[1]).toBe(1);
    expect(firstCall?.[2]).toBe('rl:zip:10.0.0.1');
    expect(firstCall?.[3]).toBe(1_700_000_005_000);
    expect(firstCall?.[4]).toBe(60_000);
    expect(firstCall?.[5]).toBe(10);

    const second = await store.consume('zip:10.0.0.1', 10, 60_000);
    expect(second.allowed).toBe(false);
    expect(second.remaining).toBe(0);

    await expect(store.consume('zip:10.0.0.1', 10, 60_000)).rejects.toThrow(
      /Unexpected response from Redis/i,
    );
  });
});
