import process from 'node:process';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Clock, PadRepository } from '@notebook/shared';
import { CoalescingPadRepository } from '../db/coalescing-pad-repository.js';
import { RedisWriteBufferStore } from '../db/redis-write-buffer-store.js';

function requireRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (url === undefined || url.trim() === '') {
    throw new Error('REDIS_URL environment variable is required for Redis integration tests.');
  }
  return url;
}

describe('RedisWriteBufferStore + CoalescingPadRepository (real Redis 7.4 integration)', () => {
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

  it('buffers edits in real Redis 7.4 and flushes single transaction cleanly', async () => {
    if (redis === undefined) {
      throw new Error('Redis client not initialized');
    }
    let now = 1_700_000_000_000;
    const clock: Clock = { nowMs: () => (now += 100), nowDate: () => new Date(now) };
    const persisted = new Map<string, { body: string; version: number; lastUpdate: number }>();

    const inner: PadRepository = {
      getPad: (path) => {
        const hit = persisted.get(path);
        return Promise.resolve(
          hit === undefined
            ? { changed: true, body: '', version: 0, lastUpdate: 0 }
            : { changed: true, ...hit },
        );
      },
      savePad: (path, _parent, body, baseVersion, targetVersion) => {
        const version = targetVersion ?? baseVersion + 1;
        const ts = clock.nowMs();
        persisted.set(path, { body, version, lastUpdate: ts });
        return Promise.resolve({ status: 'saved', deleted: false, version, lastUpdate: ts });
      },
      listSubpages: () => Promise.resolve([]),
      listSubtree: () => Promise.resolve([]),
    };

    const repo = new CoalescingPadRepository(inner, new RedisWriteBufferStore(redis), clock, {
      flushIntervalMs: 0,
    });

    await repo.savePad('redis_pad', '', 'v1', 0);
    await repo.savePad('redis_pad', '', 'v2', 1);
    expect(persisted.has('redis_pad')).toBe(false);

    await repo.flushAll();
    expect(persisted.get('redis_pad')?.body).toBe('v2');
    expect(persisted.get('redis_pad')?.version).toBe(2);
    await repo.close();
  });
});
