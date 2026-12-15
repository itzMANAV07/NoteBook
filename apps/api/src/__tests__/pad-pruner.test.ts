import { describe, expect, it, vi } from 'vitest';
import type { Clock, PadRetentionStore } from '@notebook/shared';
import { PadPruner } from '../services/pad-pruner.js';

function createClock(now = 1_700_000_000_000): Clock {
  return {
    nowMs: () => now,
    nowDate: () => new Date(now),
  };
}

describe('PadPruner', () => {
  it('deletes expired pads in bounded batches until fewer than batchSize rows remain', async () => {
    const pruneMock = vi
      .fn<PadRetentionStore['pruneExpiredPads']>()
      .mockResolvedValueOnce(500)
      .mockResolvedValueOnce(500)
      .mockResolvedValueOnce(127);

    const pruner = new PadPruner({ pruneExpiredPads: pruneMock }, createClock(1_700_000_000_000));
    const summary = await pruner.pruneOlderThanDays(90, { batchSize: 500, maxBatches: 10 });

    const expectedCutoff = 1_700_000_000_000 - 90 * 86_400_000;
    expect(pruneMock).toHaveBeenCalledTimes(3);
    expect(pruneMock).toHaveBeenNthCalledWith(1, expectedCutoff, 500);
    expect(summary).toEqual({
      totalDeleted: 1127,
      batchesRun: 3,
      cutoffEpochMs: expectedCutoff,
    });
  });

  it('skips pruning cleanly when ttlDays <= 0 and stops at maxBatches cap', async () => {
    const pruneMock = vi.fn<PadRetentionStore['pruneExpiredPads']>().mockResolvedValue(10);
    const pruner = new PadPruner({ pruneExpiredPads: pruneMock }, createClock(1_700_000_000_000));

    const disabled = await pruner.pruneOlderThanDays(0);
    expect(disabled.totalDeleted).toBe(0);
    expect(disabled.batchesRun).toBe(0);
    expect(pruneMock).not.toHaveBeenCalled();

    const capped = await pruner.pruneOlderThanDays(30, { batchSize: 10, maxBatches: 2 });
    expect(capped.totalDeleted).toBe(20);
    expect(capped.batchesRun).toBe(2);
    expect(pruneMock).toHaveBeenCalledTimes(2);
  });
});
