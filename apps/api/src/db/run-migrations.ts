import { resolve } from 'node:path';
import process from 'node:process';
import { loadConfig } from '../config.js';
import { runMigrations } from './migrator.js';
import { createPool } from './pool.js';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = createPool(config.databaseUrl);
  try {
    const migrationsDir = resolve(import.meta.dirname, '../../migrations');
    const applied = await runMigrations(pool, migrationsDir);
    process.stdout.write(
      `Applied migrations: ${applied.length === 0 ? 'none' : applied.join(', ')}\n`,
    );
  } finally {
    await pool.end();
  }
}

void main();
