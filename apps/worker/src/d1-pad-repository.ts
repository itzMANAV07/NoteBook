import type {
  Clock,
  PadReadResult,
  PadRepository,
  PadRetentionStore,
  PadSaveResult,
  PadSubtreeEntry,
} from '@notebook/shared';
import type { D1DatabaseLike } from './d1-types.js';

interface PadRow {
  readonly path: string;
  readonly body: string;
  readonly version: number;
  readonly updated_at_ms: number;
}

function toEpochMs(raw: number): number {
  if (!Number.isSafeInteger(raw) || raw < 0) {
    throw new Error(`Invalid updated_at_ms value from D1: ${String(raw)}`);
  }
  return raw;
}

async function readCurrentRow(db: D1DatabaseLike, path: string): Promise<PadRow | null> {
  return db
    .prepare('SELECT path, body, version, updated_at_ms FROM pads WHERE path = ?')
    .bind(path)
    .first<PadRow>();
}

export class D1PadRepository implements PadRepository, PadRetentionStore {
  private readonly db: D1DatabaseLike;
  private readonly clock: Clock;

  constructor(db: D1DatabaseLike, clock: Clock) {
    this.db = db;
    this.clock = clock;
  }

  async getPad(path: string, lastUpdate?: number): Promise<PadReadResult> {
    const row = await readCurrentRow(this.db, path);
    if (row === null) {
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
    if (body === '') {
      return this.deleteOnEmpty(path, baseVersion);
    }

    const nowMs = this.clock.nowMs();
    const nextVersion =
      targetVersion !== undefined && Number.isInteger(targetVersion) && targetVersion >= 1
        ? targetVersion
        : baseVersion + 1;

    if (baseVersion === 0) {
      const created = await this.db
        .prepare(
          `INSERT INTO pads (path, parent_path, body, version, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (path) DO NOTHING
           RETURNING version, updated_at_ms`,
        )
        .bind(path, parentPath, body, nextVersion, nowMs, nowMs)
        .first<{ readonly version: number; readonly updated_at_ms: number }>();

      if (created !== null) {
        return {
          status: 'saved',
          deleted: false,
          version: created.version,
          lastUpdate: toEpochMs(created.updated_at_ms),
        };
      }

      const existing = await readCurrentRow(this.db, path);
      if (existing === null) {
        throw new Error(`Invariant violation: conflict on insert for ${path} but row not found.`);
      }

      return {
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: toEpochMs(existing.updated_at_ms),
      };
    }

    const saved = await this.db
      .prepare(
        `UPDATE pads
         SET body = ?,
             version = ?,
             updated_at_ms = ?
         WHERE path = ? AND version = ?
         RETURNING version, updated_at_ms`,
      )
      .bind(body, nextVersion, nowMs, path, baseVersion)
      .first<{ readonly version: number; readonly updated_at_ms: number }>();

    if (saved !== null) {
      return {
        status: 'saved',
        deleted: false,
        version: saved.version,
        lastUpdate: toEpochMs(saved.updated_at_ms),
      };
    }

    const existing = await readCurrentRow(this.db, path);
    if (existing === null) {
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
  }

  async listSubpages(parentPath: string): Promise<readonly string[]> {
    const result = await this.db
      .prepare('SELECT path FROM pads WHERE parent_path = ? ORDER BY path ASC')
      .bind(parentPath)
      .all<{ readonly path: string }>();
    return result.results.map((row) => row.path);
  }

  async listSubtree(pathPrefix: string): Promise<readonly PadSubtreeEntry[]> {
    // ASCII '/' is 0x2F and '0' is 0x30, so [prefix/, prefix0) matches exact child paths
    // without interpreting SQLite LIKE wildcards ('_' or '%').
    const lowerBound = `${pathPrefix}/`;
    const upperBound = `${pathPrefix}0`;
    const result = await this.db
      .prepare(
        `SELECT path, body
         FROM pads
         WHERE path = ? OR (path >= ? AND path < ?)
         ORDER BY path ASC`,
      )
      .bind(pathPrefix, lowerBound, upperBound)
      .all<PadSubtreeEntry>();
    return result.results;
  }

  async pruneExpiredPads(cutoffEpochMs: number, batchSize: number): Promise<number> {
    const result = await this.db
      .prepare(
        `DELETE FROM pads
         WHERE path IN (
           SELECT path
           FROM pads
           WHERE updated_at_ms < ?
           ORDER BY updated_at_ms ASC
           LIMIT ?
         )`,
      )
      .bind(cutoffEpochMs, batchSize)
      .run();
    return result.meta.changes;
  }

  private async deleteOnEmpty(path: string, baseVersion: number): Promise<PadSaveResult> {
    if (baseVersion === 0) {
      const existing = await readCurrentRow(this.db, path);
      if (existing === null) {
        return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
      }
      return {
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: toEpochMs(existing.updated_at_ms),
      };
    }

    const deleted = await this.db
      .prepare('DELETE FROM pads WHERE path = ? AND version = ? RETURNING path')
      .bind(path, baseVersion)
      .first<{ readonly path: string }>();

    if (deleted !== null) {
      return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
    }

    const existing = await readCurrentRow(this.db, path);
    if (existing === null) {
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
