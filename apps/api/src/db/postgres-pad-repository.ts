import type {
  Clock,
  PadReadResult,
  PadRepository,
  PadRetentionStore,
  PadSaveResult,
} from '@notebook/shared';
import { withTransaction, type DbClient, type DbPool } from './pool.js';

interface PadRow {
  readonly path: string;
  readonly body: string;
  readonly version: number;
  readonly updated_at_ms: string | number;
}

export function escapeLikePrefix(prefix: string): string {
  return prefix.replace(/[\\%_]/g, '\\$&');
}

function toEpochMs(raw: string | number): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid updated_at_ms value from PostgreSQL: ${String(raw)}`);
  }
  return parsed;
}

async function readCurrentRow(client: DbClient, path: string): Promise<PadRow | undefined> {
  const current = await client.query<PadRow>(
    'SELECT path, body, version, updated_at_ms FROM pads WHERE path = $1',
    [path],
  );
  return current.rows.at(0);
}

export class PostgresPadRepository implements PadRepository, PadRetentionStore {
  private readonly pool: DbPool;
  private readonly clock: Clock;

  constructor(pool: DbPool, clock: Clock) {
    this.pool = pool;
    this.clock = clock;
  }

  async getPad(path: string, lastUpdate?: number): Promise<PadReadResult> {
    const result = await this.pool.query<PadRow>(
      'SELECT path, body, version, updated_at_ms FROM pads WHERE path = $1',
      [path],
    );
    const row = result.rows.at(0);

    if (row === undefined) {
      if (lastUpdate === 0) {
        return { changed: false, version: 0, lastUpdate: 0 };
      }
      return { changed: true, body: '', version: 0, lastUpdate: 0 };
    }

    const updatedAtMs = toEpochMs(row.updated_at_ms);
    if (lastUpdate !== undefined && lastUpdate !== 0 && lastUpdate >= updatedAtMs) {
      return { changed: false, version: row.version, lastUpdate: updatedAtMs };
    }

    return {
      changed: true,
      body: row.body,
      version: row.version,
      lastUpdate: updatedAtMs,
    };
  }

  async savePad(
    path: string,
    parentPath: string,
    body: string,
    baseVersion: number,
    targetVersion?: number,
  ): Promise<PadSaveResult> {
    return withTransaction(this.pool, async (client) => {
      if (body === '') {
        return this.deleteOnEmpty(client, path, baseVersion);
      }

      const nowMs = this.clock.nowMs();
      const nextVersion =
        targetVersion !== undefined && Number.isInteger(targetVersion) && targetVersion >= 1
          ? targetVersion
          : baseVersion + 1;

      if (baseVersion === 0) {
        const inserted = await client.query<{ version: number; updated_at_ms: string | number }>(
          `INSERT INTO pads (path, parent_path, body, version, created_at, updated_at, updated_at_ms)
           VALUES ($1, $2, $3, $5, to_timestamp($4 / 1000.0), to_timestamp($4 / 1000.0), $4)
           ON CONFLICT (path) DO NOTHING
           RETURNING version, updated_at_ms`,
          [path, parentPath, body, nowMs, nextVersion],
        );

        const created = inserted.rows.at(0);
        if (created !== undefined) {
          return {
            status: 'saved',
            deleted: false,
            version: created.version,
            lastUpdate: toEpochMs(created.updated_at_ms),
          };
        }

        const existing = await readCurrentRow(client, path);
        if (existing === undefined) {
          throw new Error(`Invariant violation: conflict on insert for ${path} but row not found.`);
        }
        return {
          status: 'conflict',
          currentBody: existing.body,
          currentVersion: existing.version,
          lastUpdate: toEpochMs(existing.updated_at_ms),
        };
      }

      const updated = await client.query<{ version: number; updated_at_ms: string | number }>(
        `UPDATE pads
         SET body = $2,
             version = $5,
             updated_at = to_timestamp($4 / 1000.0),
             updated_at_ms = $4
         WHERE path = $1 AND version = $3
         RETURNING version, updated_at_ms`,
        [path, body, baseVersion, nowMs, nextVersion],
      );

      const saved = updated.rows.at(0);
      if (saved !== undefined) {
        return {
          status: 'saved',
          deleted: false,
          version: saved.version,
          lastUpdate: toEpochMs(saved.updated_at_ms),
        };
      }

      const existing = await readCurrentRow(client, path);
      if (existing === undefined) {
        return {
          status: 'conflict',
          currentBody: '',
          currentVersion: 0,
          lastUpdate: 0,
        };
      }

      return {
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: toEpochMs(existing.updated_at_ms),
      };
    });
  }

  async listSubpages(parentPath: string): Promise<readonly string[]> {
    const result = await this.pool.query<{ path: string }>(
      'SELECT path FROM pads WHERE parent_path = $1 ORDER BY path ASC',
      [parentPath],
    );
    return result.rows.map((row) => row.path);
  }

  async listSubtree(
    pathPrefix: string,
  ): Promise<readonly { readonly path: string; readonly body: string }[]> {
    const escapedPrefix = `${escapeLikePrefix(`${pathPrefix}/`)}%`;
    const result = await this.pool.query<{ path: string; body: string }>(
      `SELECT path, body
       FROM pads
       WHERE path = $1 OR path LIKE $2 ESCAPE '\\'
       ORDER BY path ASC`,
      [pathPrefix, escapedPrefix],
    );
    return result.rows;
  }

  async pruneExpiredPads(cutoffEpochMs: number, batchSize: number): Promise<number> {
    const result = await this.pool.query(
      `DELETE FROM pads
       WHERE path IN (
         SELECT path
         FROM pads
         WHERE updated_at_ms < $1
         ORDER BY updated_at_ms ASC
         LIMIT $2
       )`,
      [cutoffEpochMs, batchSize],
    );
    return result.rowCount ?? 0;
  }

  private async deleteOnEmpty(
    client: DbClient,
    path: string,
    baseVersion: number,
  ): Promise<PadSaveResult> {
    if (baseVersion === 0) {
      const existing = await readCurrentRow(client, path);
      if (existing === undefined) {
        return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
      }
      return {
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: toEpochMs(existing.updated_at_ms),
      };
    }

    const deleted = await client.query<{ path: string }>(
      'DELETE FROM pads WHERE path = $1 AND version = $2 RETURNING path',
      [path, baseVersion],
    );

    if (deleted.rows.length > 0) {
      return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
    }

    const existing = await readCurrentRow(client, path);
    if (existing === undefined) {
      return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
    }

    return {
      status: 'conflict',
      currentBody: existing.body,
      currentVersion: existing.version,
      lastUpdate: toEpochMs(existing.updated_at_ms),
    };
  }
}
