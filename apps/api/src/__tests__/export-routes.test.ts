import { afterEach, describe, expect, it } from 'vitest';
import {
  ApiErrorResponseSchema,
  type Clock,
  type PadReadResult,
  type PadRepository,
  type PadSaveResult,
} from '@notebook/shared';
import { strFromU8, unzipSync } from 'fflate';
import { buildApp } from '../app.js';

class MemoryExportTestRepository implements PadRepository {
  private readonly pads = new Map<
    string,
    { parentPath: string; body: string; version: number; lastUpdate: number }
  >();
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
    if (body === '') {
      this.pads.delete(path);
      return Promise.resolve({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
    }
    const existing = this.pads.get(path);
    if (existing !== undefined && existing.version !== baseVersion) {
      return Promise.resolve({
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: existing.lastUpdate,
      });
    }
    const nextVersion = existing === undefined ? 1 : existing.version + 1;
    const now = this.clock.nowMs();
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
        .filter(([, value]) => value.parentPath === parentPath)
        .map(([key]) => key)
        .sort((a, b) => a.localeCompare(b)),
    );
  }

  listSubtree(pathPrefix: string) {
    return Promise.resolve(
      Array.from(this.pads.entries())
        .filter(([key]) => key === pathPrefix || key.startsWith(`${pathPrefix}/`))
        .map(([path, value]) => ({ path, body: value.body }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    );
  }
}

describe('Raw & ZIP export routes (M4)', () => {
  afterEach(() => {
    // Cleanup handled per test via app.close()
  });

  it('serves GET /raw/{path}.txt with strict plain-text anti-XSS and anti-indexing headers', async () => {
    let now = 1_700_000_000_000;
    const repo = new MemoryExportTestRepository({
      nowMs: () => ++now,
      nowDate: () => new Date(now),
    });
    const app = await buildApp({ padRepo: repo });

    await repo.savePad('my_team/xss_note', 'my_team', '<script>alert(1)</script>', 0);

    const rawOk = await app.inject({ method: 'GET', url: '/raw/My_Team//XSS_Note/.txt' });
    expect(rawOk.statusCode).toBe(200);
    expect(rawOk.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(rawOk.headers['content-disposition']).toBe('inline; filename="xss_note.txt"');
    expect(rawOk.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(rawOk.headers['x-content-type-options']).toBe('nosniff');
    expect(rawOk.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(rawOk.headers['referrer-policy']).toBe('no-referrer');
    expect(rawOk.body).toBe('<script>alert(1)</script>');

    const rawEmpty = await app.inject({ method: 'GET', url: '/raw/never-created.txt' });
    expect(rawEmpty.statusCode).toBe(200);
    expect(rawEmpty.body).toBe('');

    const badExt = await app.inject({ method: 'GET', url: '/raw/my_team/xss_note.html' });
    expect(badExt.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(badExt.json()).error.code).toBe('INVALID_EXPORT_EXTENSION');

    const reserved = await app.inject({ method: 'GET', url: '/raw/api/secret.txt' });
    expect(reserved.statusCode).toBe(400);
    expect(ApiErrorResponseSchema.parse(reserved.json()).error.code).toBe('RESERVED_PREFIX');

    await app.close();
  });

  it('streams GET /export/{path}.zip cleanly with underscore isolation and Zip-Slip-safe entries', async () => {
    let now = 1_700_000_000_000;
    const repo = new MemoryExportTestRepository({
      nowMs: () => ++now,
      nowDate: () => new Date(now),
    });
    const app = await buildApp({ padRepo: repo });

    await repo.savePad('my_app', '', 'Parent body', 0);
    await repo.savePad('my_app/todo_list', 'my_app', 'Todo 1', 0);
    await repo.savePad('my_app/todo_list/deep', 'my_app/todo_list', 'Deep note', 0);
    await repo.savePad('myxapp/decoy', 'myxapp', 'Should stay excluded', 0);

    const zipRes = await app.inject({ method: 'GET', url: '/export/my_app.zip' });
    expect(zipRes.statusCode).toBe(200);
    expect(zipRes.headers['content-type']).toBe('application/zip');
    expect(zipRes.headers['content-disposition']).toBe('attachment; filename="my_app.zip"');
    expect(zipRes.headers['x-content-type-options']).toBe('nosniff');
    expect(zipRes.headers['x-robots-tag']).toBe('noindex, nofollow');

    const extracted = unzipSync(new Uint8Array(zipRes.rawPayload));
    expect(Object.keys(extracted).sort()).toEqual([
      'my_app.txt',
      'my_app/todo_list.txt',
      'my_app/todo_list/deep.txt',
    ]);
    expect(strFromU8(extracted['my_app.txt'] ?? new Uint8Array())).toBe('Parent body');
    expect(strFromU8(extracted['my_app/todo_list.txt'] ?? new Uint8Array())).toBe('Todo 1');
    expect(strFromU8(extracted['my_app/todo_list/deep.txt'] ?? new Uint8Array())).toBe('Deep note');

    const badZip = await app.inject({ method: 'GET', url: '/export/my_app.rar' });
    expect(badZip.statusCode).toBe(400);

    await app.close();
  });
});
