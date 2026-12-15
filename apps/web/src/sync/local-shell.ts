import type { SyncEvent, SyncStrategy } from '@notebook/shared';

/**
 * M1 local-only SyncStrategy shell. Replaced by PollingSync in M3 and YjsSync in M7.
 */
export class LocalShellSync implements SyncStrategy {
  private listener: ((event: SyncEvent) => void) | null = null;

  start(_path: string, onEvent: (event: SyncEvent) => void): void {
    this.listener = onEvent;
    this.listener({ type: 'status', status: 'empty' });
  }

  notifyLocalChange(body: string): void {
    if (this.listener === null) {
      return;
    }
    this.listener({
      type: 'status',
      status: body === '' ? 'empty' : 'ready',
    });
  }

  flush(): Promise<void> {
    return Promise.resolve();
  }

  stop(): void {
    this.listener = null;
  }
}
