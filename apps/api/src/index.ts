import { resolve } from 'node:path';
import process from 'node:process';
import type { Clock } from '@notebook/shared';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { runMigrations } from './db/migrator.js';
import { createPool } from './db/pool.js';
import { PostgresPadRepository } from './db/postgres-pad-repository.js';

const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = createPool(config.databaseUrl);

  try {
    const migrationsDir = resolve(import.meta.dirname, '../migrations');
    await runMigrations(pool, migrationsDir);

    const padRepo = new PostgresPadRepository(pool, systemClock);
    const app = await buildApp({
      padRepo,
      webDistDir: config.webDistDir,
      logger: {
        level: config.logLevel,
        redact: ['req.body', 'req.headers.authorization'],
      },
    });

    const shutdown = async (): Promise<void> => {
      await app.close();
      await pool.end();
      process.exit(0);
    };

    process.on('SIGINT', () => {
      void shutdown();
    });
    process.on('SIGTERM', () => {
      void shutdown();
    });

    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    await pool.end();
    throw error;
  }
}

void main();
