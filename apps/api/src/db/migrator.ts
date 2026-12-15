import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withTransaction, type DbPool } from './pool.js';

const MIGRATION_FILENAME_PATTERN = /^\d+_[a-z0-9_]+\.sql$/;

export async function runMigrations(
  pool: DbPool,
  migrationsDir: string,
): Promise<readonly string[]> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- migrationsDir is fixed application migrations path
  const files = readdirSync(migrationsDir)
    .filter((name) => MIGRATION_FILENAME_PATTERN.test(name))
    .sort((a, b) => a.localeCompare(b));

  const applied: string[] = [];

  for (const filename of files) {
    const existing = await pool.query<{ version: string }>(
      'SELECT version FROM schema_migrations WHERE version = $1',
      [filename],
    );
    if (existing.rows.length > 0) {
      continue;
    }

    // eslint-disable-next-line security/detect-non-literal-fs-filename -- filename is strictly matched against MIGRATION_FILENAME_PATTERN inside fixed migrationsDir
    const sql = readFileSync(join(migrationsDir, filename), 'utf8');
    await withTransaction(pool, async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [filename]);
    });
    applied.push(filename);
  }

  return applied;
}
