import { describe, expect, it, vi } from 'vitest';
import type { AbuseReportRepository, Clock } from '@notebook/shared';
import type { QueryResultRow } from 'pg';
import type { DbPool, DbQueryResult } from '../db/pool.js';
import { PostgresAbuseReportRepository } from '../db/postgres-abuse-report-repository.js';
import { InMemoryRateLimitStore } from '../rate-limit/in-memory-rate-limit-store.js';
import { AbuseReportService } from '../services/abuse-report-service.js';
import { RateLimiter } from '../services/rate-limiter.js';
import { buildApp } from '../app.js';

describe('AbuseReportService & PostgresAbuseReportRepository', () => {
  it('validates payloads, hashes reporter IP with salt, and stores parameterized DB rows', async () => {
    const calls: { sql: string; values: readonly unknown[] | undefined }[] = [];
    const createdAt = new Date('2026-12-15T20:00:00.000Z');
    const pool: DbPool = {
      query<R extends QueryResultRow = QueryResultRow>(
        sql: string,
        values?: readonly unknown[],
      ): Promise<DbQueryResult<R>> {
        calls.push({ sql, values });
        return Promise.resolve({
          rows: [{ id: '17', created_at: createdAt }] as unknown as R[],
          rowCount: 1,
        });
      },
      connect: vi.fn(),
      end: vi.fn(),
    };

    const repo = new PostgresAbuseReportRepository(pool);
    const service = new AbuseReportService(repo, 'test-salt-value');

    const bad = await service.submitReport({ padPath: 'api/forbidden', reason: 'spam' }, '1.2.3.4');
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.statusCode).toBe(400);
    }
    expect(calls).toHaveLength(0);

    const res = await service.submitReport(
      { padPath: 'team/leaked_note', reason: 'illegal_content', details: ' Urgent takedown ' },
      '198.51.100.42',
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toEqual({
        id: '17',
        status: 'received',
        createdAt: '2026-12-15T20:00:00.000Z',
      });
    }
    expect(calls).toHaveLength(1);
    const storedHash = calls.at(0)?.values?.at(3);
    expect(typeof storedHash).toBe('string');
    expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(storedHash).not.toContain('198.51.100.42');
  });

  it('enforces POST /api/abuse-reports validation and strict 429 rate limiting', async () => {
    const createReport = vi
      .fn<AbuseReportRepository['createReport']>()
      .mockResolvedValue({ id: '1', createdAt: '2026-12-15T20:00:00.000Z' });
    const clock: Clock = { nowMs: () => 1_700_000_000_000, nowDate: () => new Date() };
    const rateLimiter = new RateLimiter(
      new InMemoryRateLimitStore(clock),
      { abuse: { limit: 2, windowMs: 60_000 } },
      clock,
    );

    const app = await buildApp({
      padRepo: {
        getPad: () => Promise.resolve({ changed: true, body: '', version: 0, lastUpdate: 0 }),
        savePad: () =>
          Promise.resolve({ status: 'saved', deleted: false, version: 1, lastUpdate: 1 }),
        listSubpages: () => Promise.resolve([]),
        listSubtree: () => Promise.resolve([]),
      },
      abuseRepo: { createReport },
      rateLimiter,
    });

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/abuse-reports',
      payload: { padPath: 'invalid!', reason: 'spam' },
    });
    expect(invalid.statusCode).toBe(400);

    const r1 = await app.inject({
      method: 'POST',
      url: '/api/abuse-reports',
      payload: { padPath: 'bad/pad', reason: 'spam', details: 'flood' },
    });
    expect(r1.statusCode).toBe(201);

    // Note invalid request also counted toward strict abuse endpoint rate limit (limit=2)
    const throttled = await app.inject({
      method: 'POST',
      url: '/api/abuse-reports',
      payload: { padPath: 'bad/pad', reason: 'spam' },
    });
    expect(throttled.statusCode).toBe(429);
    expect(throttled.headers['retry-after']).toBeDefined();

    await app.close();
  });
});
