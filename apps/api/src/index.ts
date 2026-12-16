import { resolve } from 'node:path';
import process from 'node:process';
import { Redis } from 'ioredis';
import type { Clock, PadRepository } from '@notebook/shared';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { CoalescingPadRepository } from './db/coalescing-pad-repository.js';
import { runMigrations } from './db/migrator.js';
import { createPool } from './db/pool.js';
import { PostgresAbuseReportRepository } from './db/postgres-abuse-report-repository.js';
import { PostgresPadRepository } from './db/postgres-pad-repository.js';
import { RedisWriteBufferStore } from './db/redis-write-buffer-store.js';
import { InMemoryRateLimitStore } from './rate-limit/in-memory-rate-limit-store.js';
import { RedisRateLimitStore } from './rate-limit/redis-rate-limit-store.js';
import { MetricsRegistry } from './services/metrics.js';
import { RateLimiter } from './services/rate-limiter.js';

const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = createPool(config.databaseUrl);
  const redis = config.redisUrl !== undefined ? new Redis(config.redisUrl) : null;
  const metrics = new MetricsRegistry();
  let coalescer: CoalescingPadRepository | null = null;

  try {
    const migrationsDir = resolve(import.meta.dirname, '../migrations');
    await runMigrations(pool, migrationsDir);

    const pgPadRepo = new PostgresPadRepository(pool, systemClock);
    let activePadRepo: PadRepository = pgPadRepo;
    if (redis !== null && config.coalesceEnabled) {
      coalescer = new CoalescingPadRepository(
        pgPadRepo,
        new RedisWriteBufferStore(redis),
        systemClock,
        {
          flushIntervalMs: config.coalesceFlushMs,
          onBuffered: () => {
            metrics.recordCoalescedBuffered();
          },
          onFlushed: (count) => {
            metrics.recordCoalescedFlush(count);
          },
          onFlushError: () => {
            metrics.recordCoalescedFlushError();
          },
        },
      );
      activePadRepo = coalescer;
    }

    const abuseRepo = new PostgresAbuseReportRepository(pool);
    const rateLimitStore =
      redis !== null
        ? new RedisRateLimitStore(redis, systemClock)
        : new InMemoryRateLimitStore(systemClock);
    const rateLimiter = new RateLimiter(rateLimitStore, {}, systemClock);

    const app = await buildApp({
      padRepo: activePadRepo,
      abuseRepo,
      rateLimiter,
      metrics,
      metricsToken: config.metricsToken,
      readinessCheck: async () => {
        await pool.query('SELECT 1');
        if (redis !== null) {
          await redis.ping();
        }
        return true;
      },
      abuseIpSalt: config.abuseIpSalt,
      trustProxy: config.trustProxy,
      enableHsts: config.nodeEnv === 'production',
      gateConfig: {
        gateMode: config.gateMode,
        gateDeeplink: config.gateDeeplink,
        gateRelockMinutes: config.gateRelockMinutes,
      },
      webDistDir: config.webDistDir,
      logger: {
        level: config.logLevel,
        redact: ['req.body', 'req.headers.authorization', 'req.headers.cookie', 'res.body'],
      },
    });

    const shutdown = async (): Promise<void> => {
      await app.close();
      if (coalescer !== null) {
        await coalescer.close();
      }
      await pool.end();
      if (redis !== null) {
        await redis.quit();
      }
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
    if (coalescer !== null) {
      await coalescer.close().catch(() => undefined);
    }
    await pool.end();
    if (redis !== null) {
      await redis.quit();
    }
    throw error;
  }
}

void main();
