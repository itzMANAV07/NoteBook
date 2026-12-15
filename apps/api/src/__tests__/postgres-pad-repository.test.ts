import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '@notebook/shared';
import type { QueryResultRow } from 'pg';
import type { DbClient, DbPool, DbQueryResult } from '../db/pool.js';
import { PostgresPadRepository, escapeLikePrefix } from '../db/postgres-pad-repository.js';

function createFakeClock(ms = 1_700_000_000_123): Clock {
  return {
    nowMs: () => ms,
    nowDate: () => new Date(ms),
  };
}

function createFakePool(handler: (sql: string, values?: readonly unknown[]) => DbQueryResult): {
  readonly pool: DbPool;
  readonly calls: { sql: string; values: readonly unknown[] | undefined }[];
} {
  const calls: { sql: string; values: readonly unknown[] | undefined }[] = [];
  const client: DbClient = {
    query<R extends QueryResultRow = QueryResultRow>(
      sql: string,
      values?: readonly unknown[],
    ): Promise<DbQueryResult<R>> {
      calls.push({ sql, values });
      return Promise.resolve(handler(sql, values) as DbQueryResult<R>);
    },
    release: vi.fn(),
  };

  const pool: DbPool = {
    query<R extends QueryResultRow = QueryResultRow>(
      sql: string,
      values?: readonly unknown[],
    ): Promise<DbQueryResult<R>> {
      calls.push({ sql, values });
      return Promise.resolve(handler(sql, values) as DbQueryResult<R>);
    },
    connect: vi.fn(() => Promise.resolve(client)),
    end: vi.fn(() => Promise.resolve()),
  };

  return { pool, calls };
}

describe('escapeLikePrefix', () => {
  it('escapes backslashes, percent signs, and underscores literally', () => {
    expect(escapeLikePrefix('my_pad/100%\\sub')).toBe('my\\_pad/100\\%\\\\sub');
  });
});

describe('PostgresPadRepository unit behavior', () => {
  it('reads absent pads lazily and converts BIGINT string timestamps on existing rows', async () => {
    const { pool: emptyPool } = createFakePool(() => ({ rows: [], rowCount: 0 }));
    const emptyRepo = new PostgresPadRepository(emptyPool, createFakeClock());
    expect(await emptyRepo.getPad('missing')).toEqual({
      changed: true,
      body: '',
      version: 0,
      lastUpdate: 0,
    });
    expect(await emptyRepo.getPad('missing', 0)).toEqual({
      changed: false,
      version: 0,
      lastUpdate: 0,
    });

    const { pool: hitPool } = createFakePool(() => ({
      rows: [{ path: 'note', body: 'hello', version: 4, updated_at_ms: '1700000000123' }],
      rowCount: 1,
    }));
    const hitRepo = new PostgresPadRepository(hitPool, createFakeClock());
    expect(await hitRepo.getPad('note', 1700000000123)).toEqual({
      changed: false,
      version: 4,
      lastUpdate: 1700000000123,
    });
    expect(await hitRepo.getPad('note', 1700000000000)).toEqual({
      changed: true,
      body: 'hello',
      version: 4,
      lastUpdate: 1700000000123,
    });
  });

  it('uses parameterized queries and transactions for insert, update, delete, conflict, and subtree', async () => {
    const { pool: insertPool, calls: insertCalls } = createFakePool((sql) => {
      if (sql.includes('INSERT INTO pads')) {
        return { rows: [{ version: 1, updated_at_ms: '1700000000123' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const insertRepo = new PostgresPadRepository(insertPool, createFakeClock());
    expect(await insertRepo.savePad('a/b', 'a', 'content', 0)).toEqual({
      status: 'saved',
      deleted: false,
      version: 1,
      lastUpdate: 1700000000123,
    });
    expect(insertCalls.some((c) => c.sql === 'BEGIN')).toBe(true);
    expect(insertCalls.some((c) => c.sql === 'COMMIT')).toBe(true);

    const { pool: conflictPool } = createFakePool((sql) => {
      if (sql.includes('UPDATE pads')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT path, body, version, updated_at_ms')) {
        return {
          rows: [{ path: 'a/b', body: 'remote', version: 2, updated_at_ms: '1700000000999' }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const conflictRepo = new PostgresPadRepository(conflictPool, createFakeClock());
    expect(await conflictRepo.savePad('a/b', 'a', 'mine', 1)).toEqual({
      status: 'conflict',
      currentBody: 'remote',
      currentVersion: 2,
      lastUpdate: 1700000000999,
    });

    const { pool: subtreePool, calls: subtreeCalls } = createFakePool(() => ({
      rows: [{ path: 'my_app/sub', body: 'hi' }],
      rowCount: 1,
    }));
    const subtreeRepo = new PostgresPadRepository(subtreePool, createFakeClock());
    await subtreeRepo.listSubtree('my_app');
    const subtreeQuery = subtreeCalls.find((c) => c.sql.includes('LIKE $2 ESCAPE'));
    expect(subtreeQuery?.values).toEqual(['my_app', 'my\\_app/%']);
  });

  it('handles insert collision, deleted-row update conflict, deleteOnEmpty branches, listSubpages, and invalid timestamps', async () => {
    const { pool: collisionPool } = createFakePool((sql) => {
      if (sql.includes('INSERT INTO pads')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT path, body, version, updated_at_ms')) {
        return {
          rows: [{ path: 'dup', body: 'existing', version: 1, updated_at_ms: '1700000000123' }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const collisionRepo = new PostgresPadRepository(collisionPool, createFakeClock());
    expect(await collisionRepo.savePad('dup', '', 'new', 0)).toEqual({
      status: 'conflict',
      currentBody: 'existing',
      currentVersion: 1,
      lastUpdate: 1700000000123,
    });

    const { pool: deletedUpdatePool } = createFakePool((sql) => {
      if (sql.includes('UPDATE pads')) {
        return {
          rows: [{ version: 3, updated_at_ms: 1700000000200 }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const okUpdateRepo = new PostgresPadRepository(deletedUpdatePool, createFakeClock());
    expect(await okUpdateRepo.savePad('a', '', 'updated', 2)).toEqual({
      status: 'saved',
      deleted: false,
      version: 3,
      lastUpdate: 1700000000200,
    });

    const { pool: missingOnUpdatePool } = createFakePool(() => ({ rows: [], rowCount: 0 }));
    const missingOnUpdateRepo = new PostgresPadRepository(missingOnUpdatePool, createFakeClock());
    expect(await missingOnUpdateRepo.savePad('gone', '', 'edit', 2)).toEqual({
      status: 'conflict',
      currentBody: '',
      currentVersion: 0,
      lastUpdate: 0,
    });

    expect(await missingOnUpdateRepo.savePad('empty', '', '', 0)).toEqual({
      status: 'saved',
      deleted: true,
      version: 0,
      lastUpdate: 0,
    });
    expect(await collisionRepo.savePad('dup', '', '', 0)).toEqual({
      status: 'conflict',
      currentBody: 'existing',
      currentVersion: 1,
      lastUpdate: 1700000000123,
    });

    const { pool: deleteOkPool } = createFakePool((sql) => {
      if (sql.includes('DELETE FROM pads')) {
        return { rows: [{ path: 'del' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const deleteOkRepo = new PostgresPadRepository(deleteOkPool, createFakeClock());
    expect(await deleteOkRepo.savePad('del', '', '', 2)).toEqual({
      status: 'saved',
      deleted: true,
      version: 0,
      lastUpdate: 0,
    });
    expect(await collisionRepo.savePad('dup', '', '', 2)).toEqual({
      status: 'conflict',
      currentBody: 'existing',
      currentVersion: 1,
      lastUpdate: 1700000000123,
    });
    expect(await missingOnUpdateRepo.savePad('already_gone', '', '', 2)).toEqual({
      status: 'saved',
      deleted: true,
      version: 0,
      lastUpdate: 0,
    });

    const { pool: subpagePool } = createFakePool(() => ({
      rows: [{ path: 'team/a' }, { path: 'team/b' }],
      rowCount: 2,
    }));
    const subpageRepo = new PostgresPadRepository(subpagePool, createFakeClock());
    expect(await subpageRepo.listSubpages('team')).toEqual(['team/a', 'team/b']);

    const { pool: subtreePool, calls: subtreeCalls } = createFakePool(() => ({
      rows: [
        { path: 'my_app', body: 'root' },
        { path: 'my_app/sub_1', body: 'child' },
      ],
      rowCount: 2,
    }));
    const subtreeRepo = new PostgresPadRepository(subtreePool, createFakeClock());
    expect(await subtreeRepo.listSubtree('my_app')).toEqual([
      { path: 'my_app', body: 'root' },
      { path: 'my_app/sub_1', body: 'child' },
    ]);
    expect(subtreeCalls.at(0)?.sql).toContain("ESCAPE '\\'");
    expect(subtreeCalls.at(0)?.values).toEqual(['my_app', 'my\\_app/%']);

    const { pool: prunePool, calls: pruneCalls } = createFakePool(() => ({
      rows: [],
      rowCount: 3,
    }));
    const pruneRepo = new PostgresPadRepository(prunePool, createFakeClock());
    expect(await pruneRepo.pruneExpiredPads(1_600_000_000_000, 500)).toBe(3);
    expect(pruneCalls.at(0)?.sql).toContain('DELETE FROM pads');
    expect(pruneCalls.at(0)?.values).toEqual([1_600_000_000_000, 500]);

    const { pool: coalescePool, calls: coalesceCalls } = createFakePool((sql) => {
      if (sql.includes('UPDATE pads')) {
        return { rows: [{ version: 6, updated_at_ms: '1700000000123' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const coalesceRepo = new PostgresPadRepository(coalescePool, createFakeClock());
    expect(await coalesceRepo.savePad('a/b', 'a', 'coalesced', 2, 6)).toEqual({
      status: 'saved',
      deleted: false,
      version: 6,
      lastUpdate: 1700000000123,
    });
    const updateCall = coalesceCalls.find((c) => c.sql.includes('UPDATE pads'));
    expect(updateCall?.values).toEqual(['a/b', 'coalesced', 2, 1_700_000_000_123, 6]);

    const { pool: badTsPool } = createFakePool(() => ({
      rows: [{ path: 'bad', body: 'hi', version: 1, updated_at_ms: '-5' }],
      rowCount: 1,
    }));
    const badTsRepo = new PostgresPadRepository(badTsPool, createFakeClock());
    await expect(badTsRepo.getPad('bad')).rejects.toThrow(/Invalid updated_at_ms/i);
  });

  it('rolls back transactions and releases client if query throws', async () => {
    const clientQuerySpy = vi.fn((sql: string) => {
      if (sql.includes('INSERT')) {
        return Promise.reject(new Error('DB write error'));
      }
      return Promise.resolve({ rows: [], rowCount: 0 });
    });
    const releaseSpy = vi.fn();
    const client: DbClient = {
      query<R extends QueryResultRow = QueryResultRow>(sql: string): Promise<DbQueryResult<R>> {
        return clientQuerySpy(sql);
      },
      release: releaseSpy,
    };
    const pool: DbPool = {
      query<R extends QueryResultRow = QueryResultRow>(): Promise<DbQueryResult<R>> {
        return Promise.resolve({ rows: [], rowCount: 0 });
      },
      connect: vi.fn(() => Promise.resolve(client)),
      end: vi.fn(() => Promise.resolve()),
    };

    const repo = new PostgresPadRepository(pool, createFakeClock());
    await expect(repo.savePad('x', '', 'data', 0)).rejects.toThrow('DB write error');
    expect(clientQuerySpy).toHaveBeenCalledWith('ROLLBACK');
    expect(releaseSpy).toHaveBeenCalledTimes(1);
  });
});
