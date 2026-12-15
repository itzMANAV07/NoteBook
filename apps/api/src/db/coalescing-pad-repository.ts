import type {
  BufferedPadWrite,
  Clock,
  PadReadResult,
  PadRepository,
  PadSaveResult,
  PadSubtreeEntry,
  WriteBufferStore,
} from '@notebook/shared';

export interface CoalescingPadRepositoryOptions {
  readonly flushIntervalMs?: number;
  readonly onBuffered?: (() => void) | undefined;
  readonly onFlushed?: ((count: number) => void) | undefined;
  readonly onFlushError?: ((error: unknown) => void) | undefined;
}

export class CoalescingPadRepository implements PadRepository {
  private readonly inner: PadRepository;
  private readonly buffer: WriteBufferStore;
  private readonly clock: Clock;
  private readonly onBuffered: (() => void) | undefined;
  private readonly onFlushed: ((count: number) => void) | undefined;
  private readonly onFlushError: ((error: unknown) => void) | undefined;
  private readonly pathLocks = new Map<string, Promise<unknown>>();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private flushInFlight: Promise<void> | null = null;

  constructor(
    inner: PadRepository,
    buffer: WriteBufferStore,
    clock: Clock,
    options: CoalescingPadRepositoryOptions = {},
  ) {
    this.inner = inner;
    this.buffer = buffer;
    this.clock = clock;
    this.onBuffered = options.onBuffered;
    this.onFlushed = options.onFlushed;
    this.onFlushError = options.onFlushError;

    const intervalMs = options.flushIntervalMs ?? 4_000;
    if (intervalMs > 0) {
      this.flushTimer = setInterval(() => {
        void this.flushAll().catch((error: unknown) => {
          this.onFlushError?.(error);
        });
      }, intervalMs);
      this.flushTimer.unref();
    }
  }

  async getPad(path: string, lastUpdate?: number): Promise<PadReadResult> {
    const buffered = await this.buffer.get(path);
    if (buffered !== undefined) {
      if (buffered.deleted) {
        if (lastUpdate === 0) {
          return { changed: false, version: 0, lastUpdate: 0 };
        }
        return { changed: true, body: '', version: 0, lastUpdate: 0 };
      }
      if (lastUpdate !== undefined && lastUpdate !== 0 && lastUpdate >= buffered.lastUpdate) {
        return {
          changed: false,
          version: buffered.version,
          lastUpdate: buffered.lastUpdate,
        };
      }
      return {
        changed: true,
        body: buffered.body,
        version: buffered.version,
        lastUpdate: buffered.lastUpdate,
      };
    }

    return this.inner.getPad(path, lastUpdate);
  }

  savePad(
    path: string,
    parentPath: string,
    body: string,
    baseVersion: number,
  ): Promise<PadSaveResult> {
    return this.withPathLock(path, async () => {
      const existingBuffer = await this.buffer.get(path);
      const currentState = await this.resolveCurrentState(path, existingBuffer);

      if (baseVersion !== currentState.version) {
        return {
          status: 'conflict',
          currentBody: currentState.body,
          currentVersion: currentState.version,
          lastUpdate: currentState.lastUpdate,
        };
      }

      if (body === '' && currentState.version === 0) {
        return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
      }

      const flushBaseVersion =
        existingBuffer !== undefined ? existingBuffer.flushBaseVersion : currentState.version;

      if (body === '') {
        await this.buffer.set({
          path,
          parentPath,
          body: '',
          flushBaseVersion,
          version: 0,
          lastUpdate: 0,
          deleted: true,
        });
        this.onBuffered?.();
        return { status: 'saved', deleted: true, version: 0, lastUpdate: 0 };
      }

      const nextVersion = currentState.version + 1;
      const nowMs = this.clock.nowMs();
      await this.buffer.set({
        path,
        parentPath,
        body,
        flushBaseVersion,
        version: nextVersion,
        lastUpdate: nowMs,
        deleted: false,
      });
      this.onBuffered?.();

      return {
        status: 'saved',
        deleted: false,
        version: nextVersion,
        lastUpdate: nowMs,
      };
    });
  }

  async listSubpages(parentPath: string): Promise<readonly string[]> {
    const [dbSubpages, buffered] = await Promise.all([
      this.inner.listSubpages(parentPath),
      this.buffer.getAll(),
    ]);

    const merged = new Set(dbSubpages);
    for (const entry of buffered) {
      if (entry.deleted) {
        merged.delete(entry.path);
      } else if (entry.parentPath === parentPath) {
        merged.add(entry.path);
      }
    }

    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }

  async listSubtree(pathPrefix: string): Promise<readonly PadSubtreeEntry[]> {
    const [dbEntries, buffered] = await Promise.all([
      this.inner.listSubtree(pathPrefix),
      this.buffer.getAll(),
    ]);

    const merged = new Map<string, string>();
    for (const item of dbEntries) {
      merged.set(item.path, item.body);
    }

    const prefixWithSlash = `${pathPrefix}/`;
    for (const entry of buffered) {
      if (entry.path === pathPrefix || entry.path.startsWith(prefixWithSlash)) {
        if (entry.deleted) {
          merged.delete(entry.path);
        } else {
          merged.set(entry.path, entry.body);
        }
      }
    }

    return Array.from(merged.entries())
      .map(([path, body]) => ({ path, body }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async flushAll(): Promise<void> {
    if (this.flushInFlight !== null) {
      await this.flushInFlight;
      return;
    }

    const run = (async () => {
      const entries = await this.buffer.getAll();
      let flushedCount = 0;

      for (const entry of entries) {
        await this.withPathLock(entry.path, async () => {
          const latest = await this.buffer.get(entry.path);
          if (latest === undefined) {
            return;
          }

          if (latest.deleted && latest.flushBaseVersion === 0) {
            await this.buffer.deleteIfVersion(entry.path, latest.version, latest.lastUpdate);
            return;
          }

          const targetVersion = latest.deleted ? undefined : latest.version;
          await this.inner.savePad(
            latest.path,
            latest.parentPath,
            latest.body,
            latest.flushBaseVersion,
            targetVersion,
          );
          await this.buffer.deleteIfVersion(entry.path, latest.version, latest.lastUpdate);
          flushedCount += 1;
        });
      }

      if (flushedCount > 0) {
        this.onFlushed?.(flushedCount);
      }
    })().finally(() => {
      this.flushInFlight = null;
    });

    this.flushInFlight = run;
    await run;
  }

  async close(): Promise<void> {
    if (this.flushTimer !== null) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flushAll();
  }

  private async resolveCurrentState(
    path: string,
    buffered: BufferedPadWrite | undefined,
  ): Promise<{ readonly body: string; readonly version: number; readonly lastUpdate: number }> {
    if (buffered !== undefined) {
      return {
        body: buffered.deleted ? '' : buffered.body,
        version: buffered.version,
        lastUpdate: buffered.lastUpdate,
      };
    }

    const fromInner = await this.inner.getPad(path);
    return fromInner.changed
      ? { body: fromInner.body, version: fromInner.version, lastUpdate: fromInner.lastUpdate }
      : { body: '', version: fromInner.version, lastUpdate: fromInner.lastUpdate };
  }

  private async withPathLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.pathLocks.get(path) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(fn);
    this.pathLocks.set(path, next);
    try {
      return await next;
    } finally {
      if (this.pathLocks.get(path) === next) {
        this.pathLocks.delete(path);
      }
    }
  }
}
