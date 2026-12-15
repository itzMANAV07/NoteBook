import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { QueryResultRow } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../db/migrator.js';
import type { DbClient, DbPool, DbQueryResult } from '../db/pool.js';

describe('runMigrations', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('applies SQL migrations in order and skips already-applied versions', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notebook-migrations-'));
    dirs.push(dir);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- writing test migration fixture inside isolated mkdtempSync dir
    writeFileSync(join(dir, '001_init.sql'), 'CREATE TABLE demo (id INT);');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- writing test migration fixture inside isolated mkdtempSync dir
    writeFileSync(join(dir, '002_second.sql'), 'ALTER TABLE demo ADD COLUMN name TEXT;');
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- writing test non-sql fixture inside isolated mkdtempSync dir
    writeFileSync(join(dir, 'README.md'), 'ignored');

    const appliedSet = new Set<string>(['001_init.sql']);
    const executedSql: string[] = [];

    const client: DbClient = {
      query<R extends QueryResultRow = QueryResultRow>(
        sql: string,
        values?: readonly unknown[],
      ): Promise<DbQueryResult<R>> {
        executedSql.push(sql);
        if (sql.includes('INSERT INTO schema_migrations') && values !== undefined) {
          const ver = values.at(0);
          if (typeof ver === 'string') {
            appliedSet.add(ver);
          }
        }
        return Promise.resolve({ rows: [], rowCount: 0 });
      },
      release: vi.fn(),
    };

    const pool: DbPool = {
      query<R extends QueryResultRow = QueryResultRow>(
        sql: string,
        values?: readonly unknown[],
      ): Promise<DbQueryResult<R>> {
        if (sql.includes('SELECT version FROM schema_migrations') && values !== undefined) {
          const ver = values.at(0);
          if (typeof ver === 'string' && appliedSet.has(ver)) {
            return Promise.resolve({
              rows: [{ version: ver }],
              rowCount: 1,
            } as unknown as DbQueryResult<R>);
          }
        }
        return Promise.resolve({ rows: [], rowCount: 0 });
      },
      connect: vi.fn(() => Promise.resolve(client)),
      end: vi.fn(() => Promise.resolve()),
    };

    const applied = await runMigrations(pool, dir);
    expect(applied).toEqual(['002_second.sql']);
    expect(executedSql).toContain('ALTER TABLE demo ADD COLUMN name TEXT;');
    expect(await runMigrations(pool, dir)).toEqual([]);
  });
});
