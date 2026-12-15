import type {
  ConflictResolution,
  SyncConflictInfo,
  SyncEvent,
  SyncStrategy,
} from '@notebook/shared';
import { TransportTransientError, type PadSyncTransport } from './transport.js';

export interface VisibilitySource {
  isVisible(): boolean;
  onVisibilityChange(cb: () => void): () => void;
  onBeforeUnload(cb: () => void): () => void;
  onOnline(cb: () => void): () => void;
}

export function browserVisibilitySource(): VisibilitySource {
  return {
    isVisible: () => document.visibilityState === 'visible',
    onVisibilityChange: (cb) => {
      document.addEventListener('visibilitychange', cb);
      return () => {
        document.removeEventListener('visibilitychange', cb);
      };
    },
    onBeforeUnload: (cb) => {
      window.addEventListener('beforeunload', cb);
      return () => {
        window.removeEventListener('beforeunload', cb);
      };
    },
    onOnline: (cb) => {
      window.addEventListener('online', cb);
      return () => {
        window.removeEventListener('online', cb);
      };
    },
  };
}

export interface PollingSyncOptions {
  readonly debounceMs?: number;
  readonly pollIntervalMs?: number;
  readonly initialBackoffMs?: number;
  readonly maxBackoffMs?: number;
}

export class PollingSync implements SyncStrategy {
  private readonly transport: PadSyncTransport;
  private readonly visibility: VisibilitySource;
  private readonly debounceMs: number;
  private readonly pollIntervalMs: number;
  private readonly initialBackoffMs: number;
  private readonly maxBackoffMs: number;

  private activePath: string | null = null;
  private listener: ((event: SyncEvent) => void) | null = null;
  private unsubscribers: (() => void)[] = [];

  private currentBody = '';
  private currentVersion = 0;
  private lastUpdate = 0;
  private hasInitialLoad = false;
  private dirty = false;
  private editSeq = 0;

  private conflict: SyncConflictInfo | null = null;
  private inFlightSave: Promise<void> | null = null;
  private inFlightPoll = false;

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private currentBackoffMs: number;

  constructor(
    transport: PadSyncTransport,
    visibility: VisibilitySource = browserVisibilitySource(),
    options?: PollingSyncOptions,
  ) {
    this.transport = transport;
    this.visibility = visibility;
    this.debounceMs = options?.debounceMs ?? 700;
    this.pollIntervalMs = options?.pollIntervalMs ?? 1500;
    this.initialBackoffMs = options?.initialBackoffMs ?? 1000;
    this.maxBackoffMs = options?.maxBackoffMs ?? 15_000;
    this.currentBackoffMs = this.initialBackoffMs;
  }

  start(path: string, onEvent: (event: SyncEvent) => void): void {
    this.stop();
    this.activePath = path;
    this.listener = onEvent;
    this.currentBody = '';
    this.currentVersion = 0;
    this.lastUpdate = 0;
    this.hasInitialLoad = false;
    this.dirty = false;
    this.editSeq = 0;
    this.conflict = null;
    this.currentBackoffMs = this.initialBackoffMs;

    this.unsubscribers = [
      this.visibility.onVisibilityChange(() => {
        if (this.visibility.isVisible()) {
          this.startPolling();
          void this.pollNow();
        } else {
          this.stopPolling();
          if (this.dirty && this.conflict === null) {
            void this.flushInternal(true);
          }
        }
      }),
      this.visibility.onBeforeUnload(() => {
        if (this.dirty && this.conflict === null) {
          void this.flushInternal(true);
        }
      }),
      this.visibility.onOnline(() => {
        this.clearRetryTimer();
        this.currentBackoffMs = this.initialBackoffMs;
        if (this.dirty && this.conflict === null) {
          void this.flushInternal(false);
        } else {
          void this.pollNow();
        }
      }),
    ];

    void this.loadInitial();
    if (this.visibility.isVisible()) {
      this.startPolling();
    }
  }

  notifyLocalChange(body: string): void {
    this.currentBody = body;
    this.dirty = true;
    this.editSeq += 1;

    if (this.conflict !== null) {
      return;
    }

    this.emit({ type: 'status', status: 'saving' });
    this.clearDebounceTimer();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushInternal(false);
    }, this.debounceMs);
  }

  async flush(): Promise<void> {
    this.clearDebounceTimer();
    await this.flushInternal(false);
  }

  async resolveConflict(resolution: ConflictResolution): Promise<void> {
    if (this.conflict === null || this.activePath === null) {
      return;
    }

    const activeConflict = this.conflict;
    if (resolution === 'accept_server') {
      this.conflict = null;
      this.dirty = false;
      this.currentBody = activeConflict.serverBody;
      this.currentVersion = activeConflict.serverVersion;
      this.lastUpdate = activeConflict.lastUpdate;
      this.emit({
        type: 'remote_update',
        body: activeConflict.serverBody,
        version: activeConflict.serverVersion,
        lastUpdate: activeConflict.lastUpdate,
      });
      this.emit({
        type: 'status',
        status: activeConflict.serverBody === '' ? 'empty' : 'saved',
      });
      return;
    }

    this.conflict = null;
    this.currentVersion = activeConflict.serverVersion;
    this.dirty = true;
    await this.flushInternal(false);
  }

  async retryNow(): Promise<void> {
    this.clearRetryTimer();
    this.currentBackoffMs = this.initialBackoffMs;
    if (this.dirty && this.conflict === null) {
      await this.flushInternal(false);
    } else {
      await this.pollNow();
    }
  }

  stop(): void {
    this.clearDebounceTimer();
    this.stopPolling();
    this.clearRetryTimer();
    for (const unsub of this.unsubscribers.splice(0)) {
      unsub();
    }
    this.activePath = null;
    this.listener = null;
  }

  private isSaveInFlight(): boolean {
    return this.inFlightSave !== null;
  }

  private emit(event: SyncEvent): void {
    this.listener?.(event);
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => {
      void this.pollNow();
    }, this.pollIntervalMs);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async loadInitial(): Promise<void> {
    const targetPath = this.activePath;
    if (targetPath === null) {
      return;
    }

    try {
      const read = await this.transport.getPad(targetPath);
      if (this.activePath !== targetPath) {
        return;
      }

      this.hasInitialLoad = true;
      this.currentBackoffMs = this.initialBackoffMs;

      if (!read.changed) {
        this.emit({ type: 'status', status: this.currentBody === '' ? 'empty' : 'saved' });
        return;
      }

      if (this.dirty) {
        if (read.version > 0) {
          this.enterConflict({
            serverBody: read.body,
            serverVersion: read.version,
            lastUpdate: read.lastUpdate,
          });
        }
        return;
      }

      this.currentBody = read.body;
      this.currentVersion = read.version;
      this.lastUpdate = read.lastUpdate;
      this.emit({
        type: 'remote_update',
        body: read.body,
        version: read.version,
        lastUpdate: read.lastUpdate,
      });
      this.emit({ type: 'status', status: read.body === '' ? 'empty' : 'saved' });
    } catch (error) {
      if (this.activePath !== targetPath) {
        return;
      }
      this.handleFailure(error, () => {
        void this.loadInitial();
      });
    }
  }

  private async pollNow(): Promise<void> {
    const targetPath = this.activePath;
    if (
      targetPath === null ||
      !this.hasInitialLoad ||
      !this.visibility.isVisible() ||
      this.conflict !== null ||
      this.inFlightSave !== null ||
      this.inFlightPoll ||
      this.retryTimer !== null
    ) {
      return;
    }

    this.inFlightPoll = true;
    try {
      const read = await this.transport.getPad(targetPath, this.lastUpdate);
      if (this.activePath !== targetPath || !read.changed) {
        return;
      }

      if (this.dirty || this.isSaveInFlight()) {
        if (read.version !== this.currentVersion) {
          this.enterConflict({
            serverBody: read.body,
            serverVersion: read.version,
            lastUpdate: read.lastUpdate,
          });
        }
        return;
      }

      this.currentBody = read.body;
      this.currentVersion = read.version;
      this.lastUpdate = read.lastUpdate;
      this.emit({
        type: 'remote_update',
        body: read.body,
        version: read.version,
        lastUpdate: read.lastUpdate,
      });
      this.emit({ type: 'status', status: read.body === '' ? 'empty' : 'saved' });
    } catch (error) {
      if (this.activePath === targetPath && error instanceof TransportTransientError) {
        this.emit({ type: 'status', status: 'offline', message: error.message });
      }
    } finally {
      this.inFlightPoll = false;
    }
  }

  private async flushInternal(keepalive: boolean): Promise<void> {
    if (this.inFlightSave !== null) {
      await this.inFlightSave;
      return;
    }

    if (!this.dirty || this.activePath === null || this.conflict !== null) {
      return;
    }

    const runSave = async (): Promise<void> => {
      while (this.dirty && this.activePath !== null && this.conflict === null) {
        const targetPath = this.activePath;
        const bodyToSave = this.currentBody;
        const seqAtStart = this.editSeq;
        const versionToSend = this.currentVersion;

        this.emit({ type: 'status', status: 'saving' });

        try {
          const outcome = await this.transport.savePad(targetPath, bodyToSave, versionToSend, {
            keepalive,
          });
          if (this.activePath !== targetPath) {
            return;
          }

          if (outcome.kind === 'saved') {
            this.currentBackoffMs = this.initialBackoffMs;
            this.currentVersion = outcome.version;
            this.lastUpdate = outcome.lastUpdate;

            if (this.editSeq === seqAtStart) {
              this.dirty = false;
              this.emit({ type: 'status', status: outcome.deleted ? 'empty' : 'saved' });
              return;
            }
            // User edited again while save was in flight: loop once more using new version.
            continue;
          }

          if (outcome.kind === 'conflict') {
            this.enterConflict({
              serverBody: outcome.currentBody,
              serverVersion: outcome.currentVersion,
              lastUpdate: outcome.lastUpdate,
            });
            return;
          }

          this.emit({ type: 'status', status: 'error', message: outcome.message });
          return;
        } catch (error) {
          if (this.activePath !== targetPath) {
            return;
          }
          this.handleFailure(error, () => {
            void this.flushInternal(false);
          });
          return;
        }
      }
    };

    const promise = runSave().finally(() => {
      if (this.inFlightSave === promise) {
        this.inFlightSave = null;
      }
    });
    this.inFlightSave = promise;
    await promise;
  }

  private enterConflict(info: SyncConflictInfo): void {
    this.clearDebounceTimer();
    this.conflict = info;
    this.emit({ type: 'conflict', conflict: info });
    this.emit({ type: 'status', status: 'conflict' });
  }

  private handleFailure(error: unknown, retryAction: () => void): void {
    if (error instanceof TransportTransientError) {
      this.emit({ type: 'status', status: 'offline', message: error.message });
      this.clearRetryTimer();
      const delay = this.currentBackoffMs;
      this.currentBackoffMs = Math.min(this.currentBackoffMs * 2, this.maxBackoffMs);
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        retryAction();
      }, delay);
      return;
    }

    const message = error instanceof Error ? error.message : 'Sync failed.';
    this.emit({ type: 'status', status: 'error', message });
  }
}
