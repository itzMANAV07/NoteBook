import { randomUUID } from 'node:crypto';
import type { Clock, RateLimitDecision, RateLimitStore } from '@notebook/shared';

export interface RedisEvalClient {
  eval(script: string, numkeys: number, ...args: (string | number)[]): Promise<unknown>;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - window_ms

redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local reset_at = now + window_ms
  if #oldest >= 2 then
    reset_at = tonumber(oldest[2]) + window_ms
  end
  return { 0, 0, reset_at }
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window_ms)
local remaining = limit - (count + 1)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local reset_at = now + window_ms
if #oldest >= 2 then
  reset_at = tonumber(oldest[2]) + window_ms
end
return { 1, remaining, reset_at }
`;

export class RedisRateLimitStore implements RateLimitStore {
  private readonly redis: RedisEvalClient;
  private readonly clock: Clock;

  constructor(redis: RedisEvalClient, clock: Clock) {
    this.redis = redis;
    this.clock = clock;
  }

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> {
    const now = this.clock.nowMs();
    const member = `${String(now)}:${randomUUID()}`;
    const raw = await this.redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      `rl:${key}`,
      now,
      windowMs,
      limit,
      member,
    );

    if (!Array.isArray(raw) || raw.length < 3) {
      throw new Error('Unexpected response from Redis rate limit script.');
    }

    const allowedFlag = Number(raw.at(0));
    const remaining = Number(raw.at(1));
    const resetAtMs = Number(raw.at(2));
    if (
      !Number.isFinite(allowedFlag) ||
      !Number.isFinite(remaining) ||
      !Number.isFinite(resetAtMs)
    ) {
      throw new Error('Non-numeric values returned from Redis rate limit script.');
    }

    return {
      allowed: allowedFlag === 1,
      remaining: Math.max(0, remaining),
      resetAtMs,
    };
  }
}
