import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  buildApp,
  createPool,
  PostgresAbuseReportRepository,
  PostgresPadRepository,
  runMigrations,
} from '@notebook/api/lib';
import type { Clock, PadReadResult, PadRepository, PadSaveResult } from '@notebook/shared';

interface MemoryPad {
  readonly parentPath: string;
  readonly body: string;
  readonly version: number;
  readonly lastUpdate: number;
}

class EphemeralPadRepository implements PadRepository {
  private readonly pads = new Map<string, MemoryPad>();
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  getPad(path: string, lastUpdate?: number): Promise<PadReadResult> {
    const existing = this.pads.get(path);
    if (existing === undefined) {
      if (lastUpdate === 0) {
        return Promise.resolve({ changed: false, version: 0, lastUpdate: 0 });
      }
      return Promise.resolve({ changed: true, body: '', version: 0, lastUpdate: 0 });
    }
    if (lastUpdate !== undefined && lastUpdate !== 0 && lastUpdate >= existing.lastUpdate) {
      return Promise.resolve({
        changed: false,
        version: existing.version,
        lastUpdate: existing.lastUpdate,
      });
    }
    return Promise.resolve({
      changed: true,
      body: existing.body,
      version: existing.version,
      lastUpdate: existing.lastUpdate,
    });
  }

  savePad(
    path: string,
    parentPath: string,
    body: string,
    baseVersion: number,
  ): Promise<PadSaveResult> {
    const existing = this.pads.get(path);

    if (body === '') {
      if (existing === undefined) {
        return Promise.resolve({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
      }
      if (existing.version !== baseVersion) {
        return Promise.resolve({
          status: 'conflict',
          currentBody: existing.body,
          currentVersion: existing.version,
          lastUpdate: existing.lastUpdate,
        });
      }
      this.pads.delete(path);
      return Promise.resolve({ status: 'saved', deleted: true, version: 0, lastUpdate: 0 });
    }

    const now = this.clock.nowMs();
    if (existing === undefined) {
      if (baseVersion !== 0) {
        return Promise.resolve({
          status: 'conflict',
          currentBody: '',
          currentVersion: 0,
          lastUpdate: 0,
        });
      }
      this.pads.set(path, { parentPath, body, version: 1, lastUpdate: now });
      return Promise.resolve({ status: 'saved', deleted: false, version: 1, lastUpdate: now });
    }

    if (existing.version !== baseVersion) {
      return Promise.resolve({
        status: 'conflict',
        currentBody: existing.body,
        currentVersion: existing.version,
        lastUpdate: existing.lastUpdate,
      });
    }

    const nextVersion = existing.version + 1;
    this.pads.set(path, { parentPath, body, version: nextVersion, lastUpdate: now });
    return Promise.resolve({
      status: 'saved',
      deleted: false,
      version: nextVersion,
      lastUpdate: now,
    });
  }

  listSubpages(parentPath: string): Promise<readonly string[]> {
    const matches: string[] = [];
    for (const [path, pad] of this.pads.entries()) {
      if (pad.parentPath === parentPath) {
        matches.push(path);
      }
    }
    matches.sort((a, b) => a.localeCompare(b));
    return Promise.resolve(matches);
  }

  listSubtree(
    pathPrefix: string,
  ): Promise<readonly { readonly path: string; readonly body: string }[]> {
    const matches: { readonly path: string; readonly body: string }[] = [];
    for (const [path, pad] of this.pads.entries()) {
      if (path === pathPrefix || path.startsWith(`${pathPrefix}/`)) {
        matches.push({ path, body: pad.body });
      }
    }
    matches.sort((a, b) => a.path.localeCompare(b.path));
    return Promise.resolve(matches);
  }
}

export async function startE2EServer(): Promise<() => Promise<void>> {
  let lastMs = 0;
  const clock: Clock = {
    nowMs: () => {
      const now = Date.now();
      lastMs = now > lastMs ? now : lastMs + 1;
      return lastMs;
    },
    nowDate: () => new Date(),
  };

  const databaseUrl = process.env['DATABASE_URL'];
  const pool =
    databaseUrl !== undefined && databaseUrl.trim() !== '' ? createPool(databaseUrl) : null;

  let padRepo: PadRepository;
  if (pool !== null) {
    const migrationsDir = resolve(import.meta.dirname, '../apps/api/migrations');
    await runMigrations(pool, migrationsDir);
    padRepo = new PostgresPadRepository(pool, clock);
  } else {
    padRepo = new EphemeralPadRepository(clock);
  }

  const webDistDir = resolve(import.meta.dirname, '../apps/web/dist');
  const app = await buildApp({
    padRepo,
    webDistDir,
    ...(pool !== null ? { abuseRepo: new PostgresAbuseReportRepository(pool) } : {}),
  });

  await app.listen({ host: '127.0.0.1', port: 4174 });

  return async () => {
    app.server.closeAllConnections();
    await app.close();
    if (pool !== null) {
      await pool.end();
    }
  };
}

const cliEntryArg = process.argv[1];
if (cliEntryArg !== undefined && import.meta.url === pathToFileURL(resolve(cliEntryArg)).href) {
  let stopServer: (() => Promise<void>) | null = null;
  const handleSignal = (): void => {
    const stop = stopServer;
    stopServer = null;
    if (stop === null) {
      process.exit(0);
    }
    void stop().finally(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  void startE2EServer().then((stop) => {
    stopServer = stop;
  });
}
