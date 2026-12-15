import { resolve } from 'node:path';
import process from 'node:process';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '@notebook/shared';
import { runMigrations } from '../db/migrator.js';
import { createPool } from '../db/pool.js';
import { PostgresAbuseReportRepository } from '../db/postgres-abuse-report-repository.js';
import { PostgresPadRepository } from '../db/postgres-pad-repository.js';
import type { Pool } from 'pg';

function requireDatabaseUrl(): string {
  const url = process.env['DATABASE_URL'];
  if (url === undefined || url.trim() === '') {
    throw new Error(
      'DATABASE_URL environment variable is required to run real PostgreSQL integration tests.',
    );
  }
  return url;
}

describe('PostgresPadRepository (real PostgreSQL integration)', () => {
  let pool: Pool | undefined;
  let currentMs = 1_700_000_000_000;
  const clock: Clock = {
    nowMs: () => {
      currentMs += 1000;
      return currentMs;
    },
    nowDate: () => new Date(currentMs),
  };

  beforeAll(async () => {
    const db = createPool(requireDatabaseUrl());
    pool = db;
    const migrationsDir = resolve(import.meta.dirname, '../../migrations');
    await runMigrations(db, migrationsDir);
    // Run a second time to verify idempotency.
    await runMigrations(db, migrationsDir);
  });

  beforeEach(async () => {
    if (pool !== undefined) {
      await pool.query('TRUNCATE TABLE pads');
    }
  });

  afterAll(async () => {
    if (pool !== undefined) {
      await pool.end();
    }
  });

  it('creates pads table with path PK, parent_path index, and text_pattern_ops index', async () => {
    if (pool === undefined) {
      throw new Error('Pool not initialized');
    }
    const result = await pool.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef
       FROM pg_indexes
       WHERE tablename = 'pads'
       ORDER BY indexname`,
    );

    const names = result.rows.map((row) => row.indexname);
    expect(names).toContain('pads_pkey');
    expect(names).toContain('idx_pads_parent_path');
    expect(names).toContain('idx_pads_path_pattern');

    const patternIdx = result.rows.find((row) => row.indexname === 'idx_pads_path_pattern');
    expect(patternIdx?.indexdef).toContain('text_pattern_ops');
  });

  it('handles lazy provisioning, conditional polling, monotonic versions, 409 conflicts, and delete on empty', async () => {
    if (pool === undefined) {
      throw new Error('Pool not initialized');
    }
    const repo = new PostgresPadRepository(pool, clock);

    // 1. Absent pad returns empty state without inserting a DB row
    const initial = await repo.getPad('team/notes');
    expect(initial).toEqual({ changed: true, body: '', version: 0, lastUpdate: 0 });
    const countAfterRead = await pool.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM pads',
    );
    expect(countAfterRead.rows.at(0)?.count).toBe('0');

    // 2. Conditional poll at lastUpdate=0 omits body
    expect(await repo.getPad('team/notes', 0)).toEqual({
      changed: false,
      version: 0,
      lastUpdate: 0,
    });

    // 3. Lazy creation at baseVersion=0 -> version=1
    const v1 = await repo.savePad('team/notes', 'team', 'initial text', 0);
    expect(v1.status).toBe('saved');
    if (v1.status !== 'saved') {
      throw new Error('Expected v1 saved');
    }
    expect(v1.version).toBe(1);
    expect(v1.deleted).toBe(false);

    // 4. Conditional polling omits body when unchanged and returns body when stale
    expect(await repo.getPad('team/notes', v1.lastUpdate)).toEqual({
      changed: false,
      version: 1,
      lastUpdate: v1.lastUpdate,
    });
    expect(await repo.getPad('team/notes', v1.lastUpdate - 1)).toEqual({
      changed: true,
      body: 'initial text',
      version: 1,
      lastUpdate: v1.lastUpdate,
    });

    // 5. Concurrent insert collision (baseVersion=0 when row exists) returns 409 conflict
    const insertCollision = await repo.savePad('team/notes', 'team', 'collision', 0);
    expect(insertCollision).toEqual({
      status: 'conflict',
      currentBody: 'initial text',
      currentVersion: 1,
      lastUpdate: v1.lastUpdate,
    });

    // 6. Strictly increasing version on valid baseVersion
    const v2 = await repo.savePad('team/notes', 'team', 'updated text', 1);
    expect(v2.status).toBe('saved');
    if (v2.status !== 'saved') {
      throw new Error('Expected v2 saved');
    }
    expect(v2.version).toBe(2);

    // 7. Stale baseVersion=1 returns 409 with currentBody and currentVersion
    const staleWrite = await repo.savePad('team/notes', 'team', 'stale overwrite', 1);
    expect(staleWrite).toEqual({
      status: 'conflict',
      currentBody: 'updated text',
      currentVersion: 2,
      lastUpdate: v2.lastUpdate,
    });

    // 8. Saving empty content deletes the DB row
    const deleted = await repo.savePad('team/notes', 'team', '', 2);
    expect(deleted).toEqual({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
    const countAfterDelete = await pool.query<{ count: string }>(
      'SELECT COUNT(*) AS count FROM pads',
    );
    expect(countAfterDelete.rows.at(0)?.count).toBe('0');

    // 9. Saving with stale version after another user deleted row returns 409 conflict
    const deletedConflict = await repo.savePad('team/notes', 'team', 'resurrect', 2);
    expect(deletedConflict).toEqual({
      status: 'conflict',
      currentBody: '',
      currentVersion: 0,
      lastUpdate: 0,
    });
  });

  it('lists direct subpages and subtree safely including underscores', async () => {
    if (pool === undefined) {
      throw new Error('Pool not initialized');
    }
    const repo = new PostgresPadRepository(pool, clock);
    await repo.savePad('my_app', '', 'root', 0);
    await repo.savePad('my_app/todo', 'my_app', 'todo', 0);
    await repo.savePad('my_app/todo/item1', 'my_app/todo', 'item1', 0);
    await repo.savePad('myxapp/other', 'myxapp', 'other', 0);
    await repo.savePad('my_app_sibling/other', 'my_app_sibling', 'sibling decoy', 0);

    expect(await repo.listSubpages('my_app')).toEqual(['my_app/todo']);
    expect(await repo.listSubtree('my_app')).toEqual([
      { path: 'my_app', body: 'root' },
      { path: 'my_app/todo', body: 'todo' },
      { path: 'my_app/todo/item1', body: 'item1' },
    ]);
  });

  it('supports abuse report persistence and bounded TTL pad pruning in PostgreSQL', async () => {
    if (pool === undefined) {
      throw new Error('Pool not initialized');
    }
    await pool.query('TRUNCATE TABLE abuse_reports RESTART IDENTITY');

    const repo = new PostgresPadRepository(pool, clock);
    const first = await repo.savePad('old_pad', '', 'stale', 0);
    if (first.status !== 'saved') {
      throw new Error('Expected old_pad saved');
    }
    const fresh = await repo.savePad('fresh_pad', '', 'keep', 0);
    if (fresh.status !== 'saved') {
      throw new Error('Expected fresh_pad saved');
    }

    const deleted = await repo.pruneExpiredPads(fresh.lastUpdate, 100);
    expect(deleted).toBe(1);
    expect((await repo.getPad('old_pad')).version).toBe(0);
    expect((await repo.getPad('fresh_pad')).version).toBe(1);

    const abuseRepo = new PostgresAbuseReportRepository(pool);
    const receipt = await abuseRepo.createReport({
      padPath: 'fresh_pad',
      reason: 'spam',
      details: 'automated spam test',
      reporterHash: '0'.repeat(64),
    });
    expect(receipt.id).toBe('1');

    // Explicit targetVersion preservation for coalesced M6 multi-write flushes
    const coalescedInsert = await repo.savePad('coalesce_pg', '', 'v4_batch', 0, 4);
    expect(coalescedInsert.status).toBe('saved');
    if (coalescedInsert.status === 'saved') {
      expect(coalescedInsert.version).toBe(4);
    }
    const coalescedUpdate = await repo.savePad('coalesce_pg', '', 'v9_batch', 4, 9);
    expect(coalescedUpdate.status).toBe('saved');
    if (coalescedUpdate.status === 'saved') {
      expect(coalescedUpdate.version).toBe(9);
    }
  });
});
