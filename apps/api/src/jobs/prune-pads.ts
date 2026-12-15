import process from 'node:process';
import type { Clock } from '@notebook/shared';
import { loadConfig } from '../config.js';
import { createPool } from '../db/pool.js';
import { PostgresPadRepository } from '../db/postgres-pad-repository.js';
import { PadPruner } from '../services/pad-pruner.js';

const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};

async function run(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = createPool(config.databaseUrl);
  try {
    const repo = new PostgresPadRepository(pool, systemClock);
    const pruner = new PadPruner(repo, systemClock);
    const summary = await pruner.pruneOlderThanDays(config.padTtlDays);
    console.log(
      JSON.stringify({
        event: 'pad_ttl_prune_complete',
        ttlDays: config.padTtlDays,
        totalDeleted: summary.totalDeleted,
        batchesRun: summary.batchesRun,
        cutoffEpochMs: summary.cutoffEpochMs,
      }),
    );
  } finally {
    await pool.end();
  }
}

void run();
