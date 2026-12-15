import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  MAX_BODY_BYTES,
  PadReadResultSchema,
  PadSaveResultSchema,
  type Clock,
  type PadReadResult,
  type PadRepository,
  type PadSaveResult,
} from '@notebook/shared';
import { buildApp } from '../app.js';

interface StoredPad {
  parentPath: string;
  body: string;
  version: number;
  lastUpdate: number;
}

class InMemoryPadRepository implements PadRepository {
  private readonly pads = new Map<string, StoredPad>();
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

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
  ): Promise<PadSaveResult> {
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

    if (existing === undefined) {
      if (baseVersion !== 0) {
        return Promise.resolve({
          status: 'conflict',
          currentBody: '',
          currentVersion: 0,
          lastUpdate: 0,
        });
      }
      const now = this.clock.nowMs();
      this.pads.set(path, { parentPath, body, version: 1, lastUpdate: now });
      return Promise.resolve({ status: 'saved', deleted: false, version: 1, lastUpdate: now });
    }

    if (existing.version !== baseVersion) {
      return Promise.resolve({
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: existing.lastUpdate,
      });
    }

    const now = this.clock.nowMs();
    const nextVersion = existing.version + 1;
    this.pads.set(path, { parentPath, body, version: nextVersion, lastUpdate: now });
    return Promise.resolve({
      status: 'saved',
      deleted: false,
      version: nextVersion,
      lastUpdate: now,
    });
  }

  listSubpages(parentPath: string): Promise<readonly string[]> {
    return Promise.resolve(
      Array.from(this.pads.entries())
        .filter(([, row]) => row.parentPath === parentPath)
        .map(([key]) => key)
        .sort((a, b) => a.localeCompare(b)),
    );
  }

  listSubtree(
    pathPrefix: string,
  ): Promise<readonly { readonly path: string; readonly body: string }[]> {
    return Promise.resolve(
      Array.from(this.pads.entries())
        .filter(([key]) => key === pathPrefix || key.startsWith(`${pathPrefix}/`))
        .map(([path, row]) => ({ path, body: row.body }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    );
  }
}

function createFakeClock(startMs = 1_700_000_000_000): Clock {
  let current = startMs;
  return {
    nowMs: () => {
      current += 1000;
      return current;
    },
    nowDate: () => new Date(current),
  };
}

describe('Fastify REST routes (M2)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves health endpoint with security headers', async () => {
    const clock = createFakeClock();
    const app = await buildApp({ padRepo: new InMemoryPadRepository(clock) });

    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(HealthResponseSchema.parse(res.json())).toEqual({ ok: true });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(res.headers['referrer-policy']).toBe('no-referrer');

    await app.close();
  });

  it('supports lazy creation, conditional polling, strictly increasing versions, 409 conflicts, and delete on empty', async () => {
    const clock = createFakeClock();
    const app = await buildApp({ padRepo: new InMemoryPadRepository(clock) });

    const initial = await app.inject({ method: 'GET', url: '/api/pads/Team//Notes/' });
    expect(initial.statusCode).toBe(200);
    expect(PadReadResultSchema.parse(initial.json())).toEqual({
      changed: true,
      body: '',
      version: 0,
      lastUpdate: 0,
    });

    const emptyPoll = await app.inject({ method: 'GET', url: '/api/pads/team/notes?lastUpdate=0' });
    expect(emptyPoll.statusCode).toBe(200);
    expect(emptyPoll.json()).toEqual({ changed: false, version: 0, lastUpdate: 0 });

    const v1 = await app.inject({
      method: 'POST',
      url: '/api/pads/Team//Notes/',
      payload: { body: 'first note', baseVersion: 0 },
    });
    expect(v1.statusCode).toBe(200);
    const v1Json = PadSaveResultSchema.parse(v1.json());
    if (v1Json.status !== 'saved') {
      throw new Error('Expected saved v1');
    }
    expect(v1Json.version).toBe(1);
    expect(v1Json.deleted).toBe(false);

    const unchangedPoll = await app.inject({
      method: 'GET',
      url: `/api/pads/team/notes?lastUpdate=${String(v1Json.lastUpdate)}`,
    });
    expect(unchangedPoll.statusCode).toBe(200);
    expect(unchangedPoll.json()).toEqual({
      changed: false,
      version: 1,
      lastUpdate: v1Json.lastUpdate,
    });

    const stalePoll = await app.inject({
      method: 'GET',
      url: `/api/pads/team/notes?lastUpdate=${String(v1Json.lastUpdate - 500)}`,
    });
    expect(stalePoll.statusCode).toBe(200);
    expect(stalePoll.json()).toEqual({
      changed: true,
      body: 'first note',
      version: 1,
      lastUpdate: v1Json.lastUpdate,
    });

    const v2 = await app.inject({
      method: 'POST',
      url: '/api/pads/team/notes',
      payload: { body: 'second note', baseVersion: 1 },
    });
    expect(v2.statusCode).toBe(200);
    const v2Json = PadSaveResultSchema.parse(v2.json());
    if (v2Json.status !== 'saved') {
      throw new Error('Expected saved v2');
    }
    expect(v2Json.version).toBe(2);

    const conflict = await app.inject({
      method: 'POST',
      url: '/api/pads/team/notes',
      payload: { body: 'stale write', baseVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);
    expect(PadSaveResultSchema.parse(conflict.json())).toEqual({
      status: 'conflict',
      currentBody: 'second note',
      currentVersion: 2,
      lastUpdate: v2Json.lastUpdate,
    });

    const deleted = await app.inject({
      method: 'POST',
      url: '/api/pads/team/notes',
      payload: { body: '', baseVersion: 2 },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({
      status: 'saved',
      deleted: true,
      version: 0,
      lastUpdate: 0,
    });

    const afterDelete = await app.inject({ method: 'GET', url: '/api/pads/team/notes' });
    expect(afterDelete.statusCode).toBe(200);
    expect(afterDelete.json()).toEqual({
      changed: true,
      body: '',
      version: 0,
      lastUpdate: 0,
    });

    await app.close();
  });

  it('rejects invalid paths (400), malformed payloads (400), and >512 KB payloads (413)', async () => {
    const clock = createFakeClock();
    const app = await buildApp({ padRepo: new InMemoryPadRepository(clock) });

    const reservedRes = await app.inject({ method: 'GET', url: '/api/pads/api/secret' });
    expect(reservedRes.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(reservedRes.json()).error.code).toBe('RESERVED_PREFIX');

    const badQueryRes = await app.inject({ method: 'GET', url: '/api/pads/valid?lastUpdate=-5' });
    expect(badQueryRes.statusCode).toBe(400);

    const badBodyRes = await app.inject({
      method: 'POST',
      url: '/api/pads/valid',
      payload: { body: 'hi', baseVersion: 0, extra: true },
    });
    expect(badBodyRes.statusCode).toBe(400);

    const hugeBodyRes = await app.inject({
      method: 'POST',
      url: '/api/pads/valid',
      payload: { body: 'a'.repeat(MAX_BODY_BYTES + 1), baseVersion: 0 },
    });
    expect(hugeBodyRes.statusCode).toBe(413);
    expect(ApiErrorResponseSchema.parse(hugeBodyRes.json()).error.code).toBe('PAYLOAD_TOO_LARGE');

    const invalidPostPathRes = await app.inject({
      method: 'POST',
      url: '/api/pads/api/secret',
      payload: { body: 'hi', baseVersion: 0 },
    });
    expect(invalidPostPathRes.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(invalidPostPathRes.json()).error.code).toBe(
      'RESERVED_PREFIX',
    );

    const malformedJsonRes = await app.inject({
      method: 'POST',
      url: '/api/pads/valid',
      headers: { 'content-type': 'application/json' },
      payload: '{bad-json',
    });
    expect(malformedJsonRes.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(malformedJsonRes.json()).error.code).toBe('BAD_REQUEST');

    const envelopeTooLargeRes = await app.inject({
      method: 'POST',
      url: '/api/pads/valid',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ body: 'ok', padding: 'p'.repeat(550_000), baseVersion: 0 }),
    });
    expect(envelopeTooLargeRes.statusCode).toBe(413);
    expect(ApiErrorResponseSchema.parse(envelopeTooLargeRes.json()).error.code).toBe(
      'PAYLOAD_TOO_LARGE',
    );

    await app.close();
  });

  it('returns safe 500 JSON without leaking internals when repository throws', async () => {
    const failingRepo: PadRepository = {
      getPad: () => Promise.reject(new Error('secret connection string leaked')),
      savePad: () => Promise.reject(new Error('secret db failure')),
      listSubpages: () => Promise.resolve([]),
      listSubtree: () => Promise.resolve([]),
    };
    const app = await buildApp({ padRepo: failingRepo });

    const res = await app.inject({ method: 'GET', url: '/api/pads/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error.',
      },
    });
    expect(res.body).not.toContain('secret connection string');

    await app.close();
  });

  it('serves built SPA fallback for non-reserved GET routes while returning 404 JSON for reserved prefixes', async () => {
    const distDir = mkdtempSync(join(tmpdir(), 'notebook-web-dist-'));
    tempDirs.push(distDir);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- writing test SPA fixture inside isolated mkdtempSync dir
    writeFileSync(join(distDir, 'index.html'), '<!doctype html><html><body>NoteBook</body></html>');

    const clock = createFakeClock();
    const app = await buildApp({
      padRepo: new InMemoryPadRepository(clock),
      webDistDir: distDir,
    });

    const spaRes = await app.inject({ method: 'GET', url: '/team/sprint-notes' });
    expect(spaRes.statusCode).toBe(200);
    expect(spaRes.headers['content-type']).toContain('text/html');
    expect(spaRes.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(spaRes.body).toContain('NoteBook');

    for (const reservedUrl of ['/api/missing', '/raw', '/export', '/ws/pad']) {
      const res = await app.inject({ method: 'GET', url: reservedUrl });
      expect(res.statusCode).toBe(404);
      expect(ApiErrorResponseSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
    }

    await app.close();
  });

  it('lists direct subpages via GET /api/subpages/* and rejects empty or reserved root queries', async () => {
    const clock = createFakeClock();
    const repo = new InMemoryPadRepository(clock);
    const app = await buildApp({ padRepo: repo });

    await repo.savePad('my_team/docs', 'my_team', 'docs body', 0);
    await repo.savePad('my_team/sprint_1', 'my_team', 'sprint body', 0);
    await repo.savePad('myxteam/other', 'myxteam', 'other body', 0);

    const listRes = await app.inject({ method: 'GET', url: '/api/subpages/My_Team/' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toEqual({
      subpages: ['my_team/docs', 'my_team/sprint_1'],
    });

    const emptyRootRes = await app.inject({ method: 'GET', url: '/api/subpages/' });
    expect(emptyRootRes.statusCode).toBe(400);

    const reservedRes = await app.inject({ method: 'GET', url: '/api/subpages/api/secret' });
    expect(reservedRes.statusCode).toBe(400);

    await app.close();
  });
});
