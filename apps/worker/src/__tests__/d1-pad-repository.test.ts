import { describe, expect, it } from 'vitest';
import type { Clock } from '@notebook/shared';
import { D1AbuseReportRepository, hashReporterIp } from '../d1-abuse-report-repository.js';
import { D1PadRepository } from '../d1-pad-repository.js';
import { D1RateLimitStore } from '../d1-rate-limit-store.js';
import { FakeD1Database } from './fake-d1.js';

describe('D1PadRepository, D1RateLimitStore, and D1AbuseReportRepository', () => {
  it('supports conditional reads, monotonic updates, 409 conflicts, empty deletion, and underscore isolation', async () => {
    let now = 1000;
    const clock: Clock = {
      nowMs: () => {
        now += 100;
        return now;
      },
      nowDate: () => new Date(now),
    };
    const db = new FakeD1Database();
    const repo = new D1PadRepository(db, clock);

    expect(await repo.getPad('team', 0)).toEqual({ changed: false, version: 0, lastUpdate: 0 });
    expect(await repo.getPad('team')).toEqual({
      changed: true,
      body: '',
      version: 0,
      lastUpdate: 0,
    });

    const created = await repo.savePad('team', '', 'hello', 0);
    expect(created).toEqual({ status: 'saved', deleted: false, version: 1, lastUpdate: 1100 });

    const createConflict = await repo.savePad('team', '', 'race', 0);
    expect(createConflict).toEqual({
      status: 'conflict',
      currentBody: 'hello',
      currentVersion: 1,
      lastUpdate: 1100,
    });

    expect(await repo.getPad('team', 1100)).toEqual({
      changed: false,
      version: 1,
      lastUpdate: 1100,
    });

    const updated = await repo.savePad('team', '', 'hello v2', 1);
    expect(updated).toEqual({ status: 'saved', deleted: false, version: 2, lastUpdate: 1300 });

    const staleUpdate = await repo.savePad('team', '', 'stale', 1);
    expect(staleUpdate).toEqual({
      status: 'conflict',
      currentBody: 'hello v2',
      currentVersion: 2,
      lastUpdate: 1300,
    });

    await repo.savePad('team/sub', 'team', 'sub body', 0);
    await repo.savePad('team/sub/leaf', 'team/sub', 'leaf body', 0);
    await repo.savePad('team_alpha', '', 'unrelated', 0);
    await repo.savePad('team0extra', '', 'upper bound check', 0);

    expect(await repo.listSubpages('team')).toEqual(['team/sub']);
    expect(await repo.listSubtree('team')).toEqual([
      { path: 'team', body: 'hello v2' },
      { path: 'team/sub', body: 'sub body' },
      { path: 'team/sub/leaf', body: 'leaf body' },
    ]);

    expect(await repo.savePad('team', '', '', 0)).toMatchObject({ status: 'conflict' });
    expect(await repo.savePad('team', '', '', 1)).toMatchObject({ status: 'conflict' });
    expect(await repo.savePad('team', '', '', 2)).toEqual({
      status: 'saved',
      deleted: true,
      version: 0,
      lastUpdate: 0,
    });
    expect(await repo.savePad('team', '', '', 2)).toEqual({
      status: 'saved',
      deleted: true,
      version: 0,
      lastUpdate: 0,
    });
    expect(await repo.savePad('team', '', 'after delete', 2)).toEqual({
      status: 'conflict',
      currentBody: '',
      currentVersion: 0,
      lastUpdate: 0,
    });

    expect(await repo.pruneExpiredPads(1650, 10)).toBe(2);
    expect(await repo.getPad('team/sub')).toMatchObject({ body: '', version: 0 });
  });

  it('tracks fixed-window D1 rate limits and resets after window expiration', async () => {
    let now = 10_000;
    const clock: Clock = {
      nowMs: () => now,
      nowDate: () => new Date(now),
    };
    const db = new FakeD1Database();
    const store = new D1RateLimitStore(db, clock);

    expect(await store.consume('write:1.2.3.4', 2, 1000)).toEqual({
      allowed: true,
      remaining: 1,
      resetAtMs: 11_000,
    });
    expect(await store.consume('write:1.2.3.4', 2, 1000)).toEqual({
      allowed: true,
      remaining: 0,
      resetAtMs: 11_000,
    });
    expect(await store.consume('write:1.2.3.4', 2, 1000)).toEqual({
      allowed: false,
      remaining: 0,
      resetAtMs: 11_000,
    });

    now = 11_000;
    expect(await store.consume('write:1.2.3.4', 2, 1000)).toEqual({
      allowed: true,
      remaining: 1,
      resetAtMs: 12_000,
    });
  });

  it('stores abuse reports in D1 and hashes client IPs with SHA-256', async () => {
    const db = new FakeD1Database();
    const clock: Clock = { nowMs: () => 50_000, nowDate: () => new Date(50_000) };
    const repo = new D1AbuseReportRepository(db, clock);

    const hashA = await hashReporterIp('203.0.113.10', 'salt-1');
    const hashB = await hashReporterIp('203.0.113.10', 'salt-2');
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).not.toBe(hashB);

    const receipt = await repo.createReport({
      padPath: 'spam-pad',
      reason: 'spam',
      details: 'Phishing links',
      reporterHash: hashA,
    });
    expect(receipt).toEqual({
      id: '1',
      createdAt: new Date(50_000).toISOString(),
    });
  });
});
