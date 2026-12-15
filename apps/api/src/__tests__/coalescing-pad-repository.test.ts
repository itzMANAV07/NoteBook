import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Clock, PadReadResult, PadRepository, PadSaveResult } from '@notebook/shared';
import { CoalescingPadRepository } from '../db/coalescing-pad-repository.js';
import { InMemoryWriteBufferStore } from '../db/in-memory-write-buffer-store.js';
import {
  RedisWriteBufferStore,
  type RedisWriteBufferClient,
} from '../db/redis-write-buffer-store.js';

class SpyPadRepository implements PadRepository {
  readonly pads = new Map<
    string,
    { parentPath: string; body: string; version: number; lastUpdate: number }
  >();
  readonly saveCalls: {
    path: string;
    body: string;
    baseVersion: number;
    targetVersion: number | undefined;
  }[] = [];
  private now = 1_700_000_000_000;

  getPad(path: string, lastUpdate?: number): Promise<PadReadResult> {
    const row = this.pads.get(path);
    if (row === undefined) {
      if (lastUpdate === 0) {
        return Promise.resolve({ changed: false, version: 0, lastUpdate: 0 });
      }
      return Promise.resolve({ changed: true, body: '', version: 0, lastUpdate: 0 });
    }
    if (lastUpdate !== undefined && lastUpdate !== 0 && lastUpdate >= row.lastUpdate) {
      return Promise.resolve({ changed: false, version: row.version, lastUpdate: row.lastUpdate });
    }
    return Promise.resolve({
      changed: true,
      body: row.body,
      version: row.version,
      lastUpdate: row.lastUpdate,
    });
  }

  savePad(
    path: string,
    parentPath: string,
    body: string,
    baseVersion: number,
    targetVersion?: number,
  ): Promise<PadSaveResult> {
    this.saveCalls.push({ path, body, baseVersion, targetVersion });
    const existing = this.pads.get(path);
    if (body === '') {
      if (existing === undefined) {
        return Promise.resolve({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
      }
      if (existing.version !== baseVersion) {
        return Promise.resolve({
          status: 'conflict',
          currentBody: existing.body,
          currentVersion: existing.version,
          lastUpdate: existing.lastUpdate,
        });
      }
      this.pads.delete(path);
      return Promise.resolve({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
    }

    if ((existing?.version ?? 0) !== baseVersion) {
      return Promise.resolve({
        status: 'conflict',
        currentBody: existing?.body ?? '',
        currentVersion: existing?.version ?? 0,
        lastUpdate: existing?.lastUpdate ?? 0,
      });
    }

    const version = targetVersion ?? baseVersion + 1;
    this.now += 1000;
    this.pads.set(path, { parentPath, body, version, lastUpdate: this.now });
    return Promise.resolve({ status: 'saved', deleted: false, version, lastUpdate: this.now });
  }

  listSubpages(parentPath: string): Promise<readonly string[]> {
    return Promise.resolve(
      Array.from(this.pads.entries())
        .filter(([, row]) => row.parentPath === parentPath)
        .map(([key]) => key)
        .sort((a, b) => a.localeCompare(b)),
    );
  }

  listSubtree(pathPrefix: string) {
    return Promise.resolve(
      Array.from(this.pads.entries())
        .filter(([key]) => key === pathPrefix || key.startsWith(`${pathPrefix}/`))
        .map(([path, row]) => ({ path, body: row.body }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    );
  }
}

describe('CoalescingPadRepository', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces rapid edits, serves buffered reads/subpages/subtrees, preserves 409s, and flushes single transaction', async () => {
    vi.useFakeTimers();
    let tick = 1_700_000_000_000;
    const clock: Clock = { nowMs: () => (tick += 100), nowDate: () => new Date(tick) };
    const inner = new SpyPadRepository();
    const buffer = new InMemoryWriteBufferStore();
    const onBuffered = vi.fn();
    const onFlushed = vi.fn();

    const repo = new CoalescingPadRepository(inner, buffer, clock, {
      flushIntervalMs: 4_000,
      onBuffered,
      onFlushed,
    });

    // Rapid edits v0 -> v1 -> v2 -> v3 stay buffered without hitting Postgres yet
    const s1 = await repo.savePad('team/doc', 'team', 'a', 0);
    expect(s1).toEqual({
      status: 'saved',
      deleted: false,
      version: 1,
      lastUpdate: 1_700_000_000_100,
    });
    const s2 = await repo.savePad('team/doc', 'team', 'ab', 1);
    expect(s2).toEqual({
      status: 'saved',
      deleted: false,
      version: 2,
      lastUpdate: 1_700_000_000_200,
    });
    const s3 = await repo.savePad('team/doc', 'team', 'abc', 2);
    expect(s3).toEqual({
      status: 'saved',
      deleted: false,
      version: 3,
      lastUpdate: 1_700_000_000_300,
    });
    expect(inner.saveCalls).toHaveLength(0);
    expect(onBuffered).toHaveBeenCalledTimes(3);

    // Buffered state is visible immediately to other tabs / reads / subpages / ZIP subtree
    expect(await repo.getPad('team/doc')).toEqual({
      changed: true,
      body: 'abc',
      version: 3,
      lastUpdate: 1_700_000_000_300,
    });
    expect(await repo.getPad('team/doc', 1_700_000_000_300)).toEqual({
      changed: false,
      version: 3,
      lastUpdate: 1_700_000_000_300,
    });
    expect(await repo.listSubpages('team')).toEqual(['team/doc']);
    expect(await repo.listSubtree('team')).toEqual([{ path: 'team/doc', body: 'abc' }]);

    // Stale baseVersion=1 returns 409 immediately against buffered state
    expect(await repo.savePad('team/doc', 'team', 'stale', 1)).toEqual({
      status: 'conflict',
      currentBody: 'abc',
      currentVersion: 3,
      lastUpdate: 1_700_000_000_300,
    });

    // Scheduled 4000ms timer flushes 3 buffered writes into ONE Postgres call preserving targetVersion=3
    await vi.advanceTimersByTimeAsync(4_000);
    expect(inner.saveCalls).toEqual([
      { path: 'team/doc', body: 'abc', baseVersion: 0, targetVersion: 3 },
    ]);
    expect(inner.pads.get('team/doc')?.version).toBe(3);
    expect(onFlushed).toHaveBeenCalledWith(1);

    await repo.close();
  });

  it('handles create-then-delete inside buffer without DB writes and flushes dirty deletes on close()', async () => {
    let tick = 1_700_000_000_000;
    const clock: Clock = { nowMs: () => (tick += 100), nowDate: () => new Date(tick) };
    const inner = new SpyPadRepository();
    await inner.savePad('existing/pad', 'existing', 'stored', 0);
    inner.saveCalls.length = 0;

    const repo = new CoalescingPadRepository(inner, new InMemoryWriteBufferStore(), clock, {
      flushIntervalMs: 0,
    });

    // Brand new pad created then emptied before flush triggers zero Postgres writes
    await repo.savePad('temp/draft', 'temp', 'hi', 0);
    await repo.savePad('temp/draft', 'temp', '', 1);
    await repo.flushAll();
    expect(inner.saveCalls).toHaveLength(0);

    // Existing DB row deleted inside buffer hides from reads & subpages and flushes on close()
    const delRes = await repo.savePad('existing/pad', 'existing', '', 1);
    expect(delRes).toEqual({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
    expect(await repo.getPad('existing/pad')).toEqual({
      changed: true,
      body: '',
      version: 0,
      lastUpdate: 0,
    });
    expect(await repo.listSubpages('existing')).toEqual([]);
    expect(await repo.listSubtree('existing')).toEqual([]);

    await repo.close();
    expect(inner.saveCalls).toEqual([
      { path: 'existing/pad', body: '', baseVersion: 1, targetVersion: undefined },
    ]);
    expect(inner.pads.has('existing/pad')).toBe(false);
  });
});

describe('RedisWriteBufferStore', () => {
  it('reads, writes, lists all, and runs atomic Lua deleteIfVersion safely', async () => {
    const hash = new Map<string, string>();
    const client: RedisWriteBufferClient = {
      hget: vi.fn<RedisWriteBufferClient['hget']>((_k, field) =>
        Promise.resolve(hash.get(field) ?? null),
      ),
      hset: vi.fn<RedisWriteBufferClient['hset']>((_k, field, val) => {
        hash.set(field, val);
        return Promise.resolve(1);
      }),
      hgetall: vi.fn<RedisWriteBufferClient['hgetall']>(() =>
        Promise.resolve(Object.fromEntries(hash.entries())),
      ),
      eval: vi.fn<RedisWriteBufferClient['eval']>((_script, _n, ...args) => {
        const [, field, expectedVer, expectedTs] = args;
        if (field === undefined) {
          return Promise.resolve(0);
        }
        const raw = hash.get(String(field));
        if (raw === undefined) {
          return Promise.resolve(0);
        }
        const parsed = JSON.parse(raw) as { version: number; lastUpdate: number };
        if (parsed.version === Number(expectedVer) && parsed.lastUpdate === Number(expectedTs)) {
          hash.delete(String(field));
          return Promise.resolve(1);
        }
        return Promise.resolve(0);
      }),
    };

    const store = new RedisWriteBufferStore(client);
    const entry = {
      path: 'team/note',
      parentPath: 'team',
      body: 'hi',
      flushBaseVersion: 0,
      version: 1,
      lastUpdate: 555,
      deleted: false,
    };

    await store.set(entry);
    expect(await store.get('team/note')).toEqual(entry);
    expect(await store.getAll()).toEqual([entry]);
    expect(await store.deleteIfVersion('team/note', 2, 555)).toBe(false);
    expect(await store.deleteIfVersion('team/note', 1, 555)).toBe(true);
    expect(await store.get('team/note')).toBeUndefined();
  });
});
