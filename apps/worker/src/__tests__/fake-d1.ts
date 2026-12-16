import type { D1DatabaseLike, D1PreparedStatement, D1Result } from '../d1-types.js';

export interface StoredPad {
  path: string;
  parent_path: string;
  body: string;
  version: number;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface StoredAbuseReport {
  id: number;
  pad_path: string;
  reason: string;
  details: string;
  reporter_hash: string;
  status: string;
  created_at_ms: number;
}

export interface StoredRateLimit {
  bucket_key: string;
  count: number;
  reset_at_ms: number;
}

export class FakeD1Database implements D1DatabaseLike {
  readonly pads = new Map<string, StoredPad>();
  readonly abuseReports: StoredAbuseReport[] = [];
  readonly rateLimits = new Map<string, StoredRateLimit>();
  failAllQueries = false;
  private abuseSeq = 0;

  prepare(query: string): D1PreparedStatement {
    return this.makeStatement(query, []);
  }

  private makeStatement(
    query: string,
    params: readonly (string | number | null)[],
  ): D1PreparedStatement {
    const normalized = query.replace(/\s+/g, ' ').trim();
    const toPromise = <T>(fn: () => T): Promise<T> => {
      try {
        return Promise.resolve(fn());
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const executeFirst = <T>(): Promise<T | null> =>
      toPromise(() => {
        if (this.failAllQueries) {
          throw new Error('Simulated D1 outage');
        }

        if (normalized === 'SELECT 1 AS ok') {
          return { ok: 1 } as T;
        }

        if (normalized === 'SELECT path, body, version, updated_at_ms FROM pads WHERE path = ?') {
          const path = String(params.at(0) ?? '');
          const row = this.pads.get(path);
          return (row ?? null) as T | null;
        }

        if (normalized.startsWith('INSERT INTO pads')) {
          const [path, parentPath, body, version, createdAtMs, updatedAtMs] = params;
          const key = String(path);
          if (this.pads.has(key)) {
            return null;
          }
          const entry: StoredPad = {
            path: key,
            parent_path: String(parentPath ?? ''),
            body: String(body ?? ''),
            version: Number(version),
            created_at_ms: Number(createdAtMs),
            updated_at_ms: Number(updatedAtMs),
          };
          this.pads.set(key, entry);
          return { version: entry.version, updated_at_ms: entry.updated_at_ms } as T;
        }

        if (normalized.startsWith('UPDATE pads')) {
          const [body, nextVersion, nowMs, path, baseVersion] = params;
          const row = this.pads.get(String(path));
          if (row === undefined || row.version !== Number(baseVersion)) {
            return null;
          }
          row.body = String(body ?? '');
          row.version = Number(nextVersion);
          row.updated_at_ms = Number(nowMs);
          return { version: row.version, updated_at_ms: row.updated_at_ms } as T;
        }

        if (normalized === 'DELETE FROM pads WHERE path = ? AND version = ? RETURNING path') {
          const [path, baseVersion] = params;
          const key = String(path);
          const row = this.pads.get(key);
          if (row === undefined || row.version !== Number(baseVersion)) {
            return null;
          }
          this.pads.delete(key);
          return { path: key } as T;
        }

        if (normalized.startsWith('INSERT INTO abuse_reports')) {
          const [padPath, reason, details, reporterHash, createdAtMs] = params;
          this.abuseSeq += 1;
          const record: StoredAbuseReport = {
            id: this.abuseSeq,
            pad_path: String(padPath),
            reason: String(reason),
            details: String(details),
            reporter_hash: String(reporterHash),
            status: 'open',
            created_at_ms: Number(createdAtMs),
          };
          this.abuseReports.push(record);
          return { id: record.id, created_at_ms: record.created_at_ms } as T;
        }

        if (normalized.startsWith('INSERT INTO rate_limits')) {
          const [bucketKey, nextResetMs, nowMs] = params;
          const key = String(bucketKey);
          const current = this.rateLimits.get(key);
          const now = Number(nowMs);
          const reset = Number(nextResetMs);
          if (current === undefined || current.reset_at_ms <= now) {
            const updated: StoredRateLimit = { bucket_key: key, count: 1, reset_at_ms: reset };
            this.rateLimits.set(key, updated);
            return { count: updated.count, reset_at_ms: updated.reset_at_ms } as T;
          }
          current.count += 1;
          return { count: current.count, reset_at_ms: current.reset_at_ms } as T;
        }

        throw new Error(`Unsupported first query in FakeD1: ${normalized}`);
      });

    const executeAll = <T>(): Promise<D1Result<T>> =>
      toPromise(() => {
        if (this.failAllQueries) {
          throw new Error('Simulated D1 outage');
        }

        if (normalized === 'SELECT path FROM pads WHERE parent_path = ? ORDER BY path ASC') {
          const parent = String(params.at(0) ?? '');
          const rows = Array.from(this.pads.values())
            .filter((row) => row.parent_path === parent)
            .sort((a, b) => a.path.localeCompare(b.path))
            .map((row) => ({ path: row.path }) as T);
          return { results: rows, success: true, meta: { changes: 0 } };
        }

        if (
          normalized ===
          'SELECT path, body FROM pads WHERE path = ? OR (path >= ? AND path < ?) ORDER BY path ASC'
        ) {
          const root = String(params.at(0) ?? '');
          const lower = String(params.at(1) ?? '');
          const upper = String(params.at(2) ?? '');
          const rows = Array.from(this.pads.values())
            .filter((row) => row.path === root || (row.path >= lower && row.path < upper))
            .sort((a, b) => a.path.localeCompare(b.path))
            .map((row) => ({ path: row.path, body: row.body }) as T);
          return { results: rows, success: true, meta: { changes: 0 } };
        }

        throw new Error(`Unsupported all query in FakeD1: ${normalized}`);
      });

    const executeRun = (): Promise<D1Result<Record<string, unknown>>> =>
      toPromise(() => {
        if (this.failAllQueries) {
          throw new Error('Simulated D1 outage');
        }

        if (normalized.startsWith('DELETE FROM pads WHERE path IN')) {
          const cutoff = Number(params.at(0));
          const limit = Number(params.at(1));
          const targets = Array.from(this.pads.values())
            .filter((row) => row.updated_at_ms < cutoff)
            .sort((a, b) => a.updated_at_ms - b.updated_at_ms)
            .slice(0, limit);
          for (const item of targets) {
            this.pads.delete(item.path);
          }
          return { results: [], success: true, meta: { changes: targets.length } };
        }

        throw new Error(`Unsupported run query in FakeD1: ${normalized}`);
      });

    return {
      bind: (...nextParams) => this.makeStatement(query, nextParams),
      first: executeFirst,
      all: executeAll,
      run: executeRun,
    };
  }
}
