import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Clock, RateLimitDecision, RateLimitStore } from '@notebook/shared';
import type { MetricsRegistry } from './metrics.js';

export type RateLimitBucket = 'write' | 'zip' | 'abuse' | 'read';

export interface RateLimitPolicy {
  readonly limit: number;
  readonly windowMs: number;
}

export type RateLimitPolicies = {
  readonly [K in RateLimitBucket]?: RateLimitPolicy;
};

export interface RateLimitCheckResult extends RateLimitDecision {
  readonly limit: number;
  readonly retryAfterSeconds: number;
}

const DEFAULT_POLICIES: ReadonlyMap<RateLimitBucket, RateLimitPolicy> = new Map([
  ['write', { limit: 60, windowMs: 60_000 }],
  ['zip', { limit: 10, windowMs: 60_000 }],
  ['abuse', { limit: 5, windowMs: 60_000 }],
  ['read', { limit: 240, windowMs: 60_000 }],
]);

const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};

export class RateLimiter {
  private readonly store: RateLimitStore;
  private readonly policies: ReadonlyMap<RateLimitBucket, RateLimitPolicy>;
  private readonly clock: Clock;

  constructor(
    store: RateLimitStore,
    overrides: RateLimitPolicies = {},
    clock: Clock = systemClock,
  ) {
    this.store = store;
    this.clock = clock;
    this.policies = new Map<RateLimitBucket, RateLimitPolicy>([
      [
        'write',
        overrides.write ?? DEFAULT_POLICIES.get('write') ?? { limit: 60, windowMs: 60_000 },
      ],
      ['zip', overrides.zip ?? DEFAULT_POLICIES.get('zip') ?? { limit: 10, windowMs: 60_000 }],
      ['abuse', overrides.abuse ?? DEFAULT_POLICIES.get('abuse') ?? { limit: 5, windowMs: 60_000 }],
      ['read', overrides.read ?? DEFAULT_POLICIES.get('read') ?? { limit: 240, windowMs: 60_000 }],
    ]);
  }

  async check(bucket: RateLimitBucket, clientIp: string): Promise<RateLimitCheckResult> {
    const policy = this.policies.get(bucket) ?? { limit: 60, windowMs: 60_000 };
    const normalizedIp = clientIp.trim() !== '' ? clientIp.trim() : 'unknown';
    const decision = await this.store.consume(
      `${bucket}:${normalizedIp}`,
      policy.limit,
      policy.windowMs,
    );
    const waitMs = Math.max(1_000, decision.resetAtMs - this.clock.nowMs());
    return {
      ...decision,
      limit: policy.limit,
      retryAfterSeconds: Math.ceil(waitMs / 1_000),
    };
  }
}

export async function enforceRateLimit(
  request: FastifyRequest,
  reply: FastifyReply,
  rateLimiter: RateLimiter,
  bucket: RateLimitBucket,
  metrics?: MetricsRegistry,
): Promise<boolean> {
  const result = await rateLimiter.check(bucket, request.ip);
  void reply.header('X-RateLimit-Limit', String(result.limit));
  void reply.header('X-RateLimit-Remaining', String(result.remaining));
  void reply.header('X-RateLimit-Reset', String(Math.ceil(result.resetAtMs / 1_000)));

  if (!result.allowed) {
    metrics?.recordRateLimitBlock(bucket);
    void reply.header('Retry-After', String(result.retryAfterSeconds));
    await reply.status(429).send({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests — please wait a moment and retry.',
      },
    });
    return false;
  }

  return true;
}
