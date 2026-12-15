import type { Clock, PadRetentionStore } from '@notebook/shared';

const MS_PER_DAY = 86_400_000;

export interface PadPruneOptions {
  readonly batchSize?: number;
  readonly maxBatches?: number;
}

export interface PadPruneSummary {
  readonly totalDeleted: number;
  readonly batchesRun: number;
  readonly cutoffEpochMs: number;
}

export class PadPruner {
  private readonly store: PadRetentionStore;
  private readonly clock: Clock;

  constructor(store: PadRetentionStore, clock: Clock) {
    this.store = store;
    this.clock = clock;
  }

  async pruneOlderThanDays(
    ttlDays: number,
    options: PadPruneOptions = {},
  ): Promise<PadPruneSummary> {
    const now = this.clock.nowMs();
    if (ttlDays <= 0) {
      return { totalDeleted: 0, batchesRun: 0, cutoffEpochMs: now };
    }

    const batchSize = options.batchSize ?? 500;
    const maxBatches = options.maxBatches ?? 100;
    const cutoffEpochMs = now - ttlDays * MS_PER_DAY;

    let totalDeleted = 0;
    let batchesRun = 0;

    while (batchesRun < maxBatches) {
      const deleted = await this.store.pruneExpiredPads(cutoffEpochMs, batchSize);
      batchesRun += 1;
      totalDeleted += deleted;
      if (deleted < batchSize) {
        break;
      }
    }

    return { totalDeleted, batchesRun, cutoffEpochMs };
  }
}
