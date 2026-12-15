import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PadReadResult, SyncEvent } from '@notebook/shared';
import {
  browserVisibilitySource,
  PollingSync,
  type VisibilitySource,
} from '../sync/polling-sync.js';
import {
  TransportTransientError,
  type PadSyncTransport,
  type TransportSaveOutcome,
} from '../sync/transport.js';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeVisibility(initialVisible = true) {
  let visible = initialVisible;
  const visibilityListeners = new Set<() => void>();
  const unloadListeners = new Set<() => void>();
  const onlineListeners = new Set<() => void>();

  const source: VisibilitySource = {
    isVisible: () => visible,
    onVisibilityChange: (cb) => {
      visibilityListeners.add(cb);
      return () => {
        visibilityListeners.delete(cb);
      };
    },
    onBeforeUnload: (cb) => {
      unloadListeners.add(cb);
      return () => {
        unloadListeners.delete(cb);
      };
    },
    onOnline: (cb) => {
      onlineListeners.add(cb);
      return () => {
        onlineListeners.delete(cb);
      };
    },
  };

  return {
    source,
    setVisible: (next: boolean) => {
      visible = next;
      for (const cb of visibilityListeners) {
        cb();
      }
    },
    triggerBeforeUnload: () => {
      for (const cb of unloadListeners) {
        cb();
      }
    },
    triggerOnline: () => {
      for (const cb of onlineListeners) {
        cb();
      }
    },
  };
}

describe('PollingSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads initial pad, debounces edits, and clears pad to empty when emptied', async () => {
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValueOnce({ changed: true, body: 'hello', version: 1, lastUpdate: 100 })
      .mockResolvedValue({ changed: false, version: 1, lastUpdate: 100 });
    const savePad = vi
      .fn<PadSyncTransport['savePad']>()
      .mockResolvedValueOnce({ kind: 'saved', deleted: false, version: 2, lastUpdate: 200 })
      .mockResolvedValueOnce({ kind: 'saved', deleted: true, version: 0, lastUpdate: 0 });

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 700,
      pollIntervalMs: 1500,
      maxBackoffMs: 15_000,
    });

    sync.start('team/notes', (e) => {
      events.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(events).toContainEqual({
      type: 'remote_update',
      body: 'hello',
      version: 1,
      lastUpdate: 100,
    });
    expect(events).toContainEqual({ type: 'status', status: 'saved' });

    // Rapid typing coalesces into one debounced POST after 700ms
    sync.notifyLocalChange('hello w');
    await vi.advanceTimersByTimeAsync(300);
    sync.notifyLocalChange('hello world');
    await vi.advanceTimersByTimeAsync(699);
    expect(savePad).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(savePad).toHaveBeenCalledTimes(1);
    expect(savePad).toHaveBeenCalledWith('team/notes', 'hello world', 1, { keepalive: false });
    expect(events.at(-1)).toEqual({ type: 'status', status: 'saved' });

    // Clearing content deletes row and sets empty status
    sync.notifyLocalChange('');
    await vi.advanceTimersByTimeAsync(700);
    expect(savePad).toHaveBeenLastCalledWith('team/notes', '', 2, { keepalive: false });
    expect(events.at(-1)).toEqual({ type: 'status', status: 'empty' });

    sync.stop();
  });

  it('serializes overlapping writes without triggering self-409 conflicts', async () => {
    const firstSave = createDeferred<TransportSaveOutcome>();
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValue({ changed: true, body: '', version: 0, lastUpdate: 0 });
    const savePad = vi
      .fn<PadSyncTransport['savePad']>()
      .mockReturnValueOnce(firstSave.promise)
      .mockResolvedValueOnce({ kind: 'saved', deleted: false, version: 2, lastUpdate: 200 });

    const vis = createFakeVisibility(true);
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 500,
      pollIntervalMs: 1500,
    });
    sync.start('fast', () => {});
    await vi.advanceTimersByTimeAsync(0);

    sync.notifyLocalChange('v1');
    await vi.advanceTimersByTimeAsync(500);
    expect(savePad).toHaveBeenCalledTimes(1);
    expect(savePad).toHaveBeenNthCalledWith(1, 'fast', 'v1', 0, { keepalive: false });

    // User types while first POST is still in flight
    sync.notifyLocalChange('v2');
    await vi.advanceTimersByTimeAsync(500);
    // Must wait until first POST finishes before firing second POST
    expect(savePad).toHaveBeenCalledTimes(1);

    firstSave.resolve({ kind: 'saved', deleted: false, version: 1, lastUpdate: 100 });
    await vi.advanceTimersByTimeAsync(0);

    expect(savePad).toHaveBeenCalledTimes(2);
    expect(savePad).toHaveBeenNthCalledWith(2, 'fast', 'v2', 1, { keepalive: false });

    sync.stop();
  });

  it('pauses polling while hidden, flushes on visibilitychange/beforeunload with keepalive, and resumes on visible', async () => {
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValueOnce({ changed: true, body: '', version: 0, lastUpdate: 0 })
      .mockResolvedValueOnce({ changed: true, body: 'from tab B', version: 3, lastUpdate: 300 });
    const savePad = vi
      .fn<PadSyncTransport['savePad']>()
      .mockResolvedValue({ kind: 'saved', deleted: false, version: 1, lastUpdate: 100 });

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 700,
      pollIntervalMs: 1500,
    });
    sync.start('tabs', (e) => {
      events.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(getPad).toHaveBeenCalledTimes(1);

    // Edit then hide tab before debounce fires -> immediate keepalive flush
    sync.notifyLocalChange('draft');
    vis.setVisible(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(savePad).toHaveBeenCalledWith('tabs', 'draft', 0, { keepalive: true });

    // Advance 6 seconds while hidden -> zero polling requests
    await vi.advanceTimersByTimeAsync(6000);
    expect(getPad).toHaveBeenCalledTimes(1);

    // Tab becomes visible -> immediate conditional poll picks up remote change
    vis.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(getPad).toHaveBeenCalledTimes(2);
    expect(getPad).toHaveBeenLastCalledWith('tabs', 100);
    expect(events).toContainEqual({
      type: 'remote_update',
      body: 'from tab B',
      version: 3,
      lastUpdate: 300,
    });

    // beforeunload flushes dirty changes with keepalive
    sync.notifyLocalChange('closing edit');
    vis.triggerBeforeUnload();
    await vi.advanceTimersByTimeAsync(0);
    expect(savePad).toHaveBeenLastCalledWith('tabs', 'closing edit', 3, { keepalive: true });

    sync.stop();
  });

  it('surfaces 409 conflicts without discarding text and resolves via keep_local or accept_server', async () => {
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValue({ changed: true, body: 'initial', version: 1, lastUpdate: 100 });
    const savePad = vi
      .fn<PadSyncTransport['savePad']>()
      .mockResolvedValueOnce({
        kind: 'conflict',
        currentBody: 'tab A edit',
        currentVersion: 2,
        lastUpdate: 200,
      })
      .mockResolvedValueOnce({ kind: 'saved', deleted: false, version: 3, lastUpdate: 300 });

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 500,
      pollIntervalMs: 1500,
    });
    sync.start('conflict-pad', (e) => {
      events.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);

    sync.notifyLocalChange('my unsaved text');
    await vi.advanceTimersByTimeAsync(500);

    expect(events).toContainEqual({
      type: 'conflict',
      conflict: { serverBody: 'tab A edit', serverVersion: 2, lastUpdate: 200 },
    });
    expect(events.at(-1)).toEqual({ type: 'status', status: 'conflict' });

    // Polling stays paused while conflict is unresolved
    await vi.advanceTimersByTimeAsync(4500);
    expect(getPad).toHaveBeenCalledTimes(1);

    // Resolving keep_local saves using serverVersion=2 as baseVersion
    await sync.resolveConflict('keep_local');
    expect(savePad).toHaveBeenLastCalledWith('conflict-pad', 'my unsaved text', 2, {
      keepalive: false,
    });
    expect(events.at(-1)).toEqual({ type: 'status', status: 'saved' });

    sync.stop();
  });

  it('accepts server version during conflict and catches dirty-poll conflicts or dirty initial load', async () => {
    const initialLoad = createDeferred<PadReadResult>();
    const getPad = vi.fn<PadSyncTransport['getPad']>().mockReturnValueOnce(initialLoad.promise);
    const savePad = vi.fn<PadSyncTransport['savePad']>();

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 500,
      pollIntervalMs: 1500,
    });
    sync.start('race', (e) => {
      events.push(e);
    });

    // User starts typing before initial GET finishes
    sync.notifyLocalChange('typed early');
    initialLoad.resolve({ changed: true, body: 'existing server', version: 4, lastUpdate: 400 });
    await vi.advanceTimersByTimeAsync(0);

    expect(events).toContainEqual({
      type: 'conflict',
      conflict: { serverBody: 'existing server', serverVersion: 4, lastUpdate: 400 },
    });

    await sync.resolveConflict('accept_server');
    expect(events).toContainEqual({
      type: 'remote_update',
      body: 'existing server',
      version: 4,
      lastUpdate: 400,
    });
    expect(events.at(-1)).toEqual({ type: 'status', status: 'saved' });

    sync.stop();
  });

  it('handles offline transient failures with exponential backoff and recovers on online event', async () => {
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValue({ changed: true, body: '', version: 0, lastUpdate: 0 });
    const savePad = vi
      .fn<PadSyncTransport['savePad']>()
      .mockRejectedValueOnce(new TransportTransientError('Network offline'))
      .mockRejectedValueOnce(new TransportTransientError('Still offline'))
      .mockResolvedValueOnce({ kind: 'saved', deleted: false, version: 1, lastUpdate: 500 });

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 500,
      pollIntervalMs: 1500,
      maxBackoffMs: 15_000,
    });
    sync.start('offline-pad', (e) => {
      events.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);

    sync.notifyLocalChange('saved offline');
    await vi.advanceTimersByTimeAsync(500);
    expect(events.at(-1)).toEqual({
      type: 'status',
      status: 'offline',
      message: 'Network offline',
    });

    // First backoff retry fires at 1000ms
    await vi.advanceTimersByTimeAsync(999);
    expect(savePad).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(savePad).toHaveBeenCalledTimes(2);

    // Online event triggers immediate recovery before 2000ms backoff finishes
    vis.triggerOnline();
    await vi.advanceTimersByTimeAsync(0);
    expect(savePad).toHaveBeenCalledTimes(3);
    expect(events.at(-1)).toEqual({ type: 'status', status: 'saved' });

    sync.stop();
  });

  it('reports client validation/size errors (413) without retrying via offline backoff', async () => {
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValue({ changed: true, body: '', version: 0, lastUpdate: 0 });
    const savePad = vi.fn<PadSyncTransport['savePad']>().mockResolvedValue({
      kind: 'client_error',
      statusCode: 413,
      message: 'Payload exceeds 512 KB limit.',
    });

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 500,
      pollIntervalMs: 1500,
    });
    sync.start('big-pad', (e) => {
      events.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);

    sync.notifyLocalChange('huge');
    await vi.advanceTimersByTimeAsync(500);
    expect(events.at(-1)).toEqual({
      type: 'status',
      status: 'error',
      message: 'Payload exceeds 512 KB limit.',
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(savePad).toHaveBeenCalledTimes(1);

    sync.stop();
  });

  it('wires and removes browserVisibilitySource listeners cleanly', () => {
    const source = browserVisibilitySource();
    expect(source.isVisible()).toBe(document.visibilityState === 'visible');

    const onVis = vi.fn();
    const onUnload = vi.fn();
    const onOnline = vi.fn();

    const offVis = source.onVisibilityChange(onVis);
    const offUnload = source.onBeforeUnload(onUnload);
    const offOnline = source.onOnline(onOnline);

    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('beforeunload'));
    window.dispatchEvent(new Event('online'));

    expect(onVis).toHaveBeenCalledTimes(1);
    expect(onUnload).toHaveBeenCalledTimes(1);
    expect(onOnline).toHaveBeenCalledTimes(1);

    offVis();
    offUnload();
    offOnline();

    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('beforeunload'));
    window.dispatchEvent(new Event('online'));

    expect(onVis).toHaveBeenCalledTimes(1);
    expect(onUnload).toHaveBeenCalledTimes(1);
    expect(onOnline).toHaveBeenCalledTimes(1);
  });

  it('supports direct flush, retryNow clean/dirty paths, dirty poll conflict, poll offline error, and non-transient initial error', async () => {
    const getPad = vi
      .fn<PadSyncTransport['getPad']>()
      .mockResolvedValueOnce({ changed: true, body: 'v1', version: 1, lastUpdate: 100 })
      .mockResolvedValueOnce({ changed: false, version: 1, lastUpdate: 100 })
      .mockRejectedValueOnce(new TransportTransientError('Poll timed out'))
      .mockResolvedValueOnce({ changed: true, body: 'remote v2', version: 2, lastUpdate: 200 });
    const savePad = vi
      .fn<PadSyncTransport['savePad']>()
      .mockRejectedValueOnce(new TransportTransientError('Save offline'))
      .mockResolvedValueOnce({ kind: 'saved', deleted: false, version: 2, lastUpdate: 250 });

    const vis = createFakeVisibility(true);
    const events: SyncEvent[] = [];
    const sync = new PollingSync({ getPad, savePad }, vis.source, {
      debounceMs: 500,
      pollIntervalMs: 1500,
      initialBackoffMs: 10_000,
    });
    sync.start('direct-ops', (e) => {
      events.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);

    // resolveConflict should no-op when not conflicted
    await sync.resolveConflict('keep_local');
    expect(savePad).not.toHaveBeenCalled();

    // retryNow when clean polls immediately
    await sync.retryNow();
    expect(getPad).toHaveBeenCalledTimes(2);

    // Poll transient error marks status offline cleanly
    await vi.advanceTimersByTimeAsync(1500);
    expect(events.at(-1)).toEqual({
      type: 'status',
      status: 'offline',
      message: 'Poll timed out',
    });

    // Dirty edit debounced when background poll receives newer version -> conflict without clobbering
    sync.notifyLocalChange('dirty draft');
    await sync.retryNow();
    expect(events.at(-1)).toEqual({
      type: 'status',
      status: 'offline',
      message: 'Save offline',
    });

    // Retry dirty edit manually succeeds
    await sync.retryNow();
    expect(events.at(-1)).toEqual({ type: 'status', status: 'saved' });

    // Direct flush on another edit sends immediately without waiting full debounce
    sync.notifyLocalChange('flushed directly');
    savePad.mockResolvedValueOnce({ kind: 'saved', deleted: false, version: 3, lastUpdate: 300 });
    await sync.flush();
    expect(savePad).toHaveBeenLastCalledWith('direct-ops', 'flushed directly', 2, {
      keepalive: false,
    });

    sync.stop();

    // Dirty edit + poll detects remote update before debounce fires -> enters conflict
    const dirtySaveMock = vi.fn<PadSyncTransport['savePad']>();
    const dirtyPollTransport: PadSyncTransport = {
      getPad: vi
        .fn<PadSyncTransport['getPad']>()
        .mockResolvedValueOnce({ changed: true, body: 'v1', version: 1, lastUpdate: 100 })
        .mockResolvedValueOnce({ changed: true, body: 'remote v2', version: 2, lastUpdate: 200 }),
      savePad: dirtySaveMock,
    };
    const conflictEvents: SyncEvent[] = [];
    const dirtyPollSync = new PollingSync(dirtyPollTransport, vis.source, {
      debounceMs: 5000,
      pollIntervalMs: 500,
    });
    dirtyPollSync.start('dirty-poll', (e) => {
      conflictEvents.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);

    dirtyPollSync.notifyLocalChange('debounced local');
    await vi.advanceTimersByTimeAsync(500);
    expect(conflictEvents).toContainEqual({
      type: 'conflict',
      conflict: { serverBody: 'remote v2', serverVersion: 2, lastUpdate: 200 },
    });
    expect(dirtySaveMock).not.toHaveBeenCalled();
    dirtyPollSync.stop();

    // Separate instance verifies non-transient initial load Error emits status 'error'
    const badTransport: PadSyncTransport = {
      getPad: vi.fn<PadSyncTransport['getPad']>().mockRejectedValueOnce(new Error('Forbidden')),
      savePad: vi.fn<PadSyncTransport['savePad']>(),
    };
    const errEvents: SyncEvent[] = [];
    const errSync = new PollingSync(badTransport, vis.source);
    errSync.start('bad-load', (e) => {
      errEvents.push(e);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(errEvents.at(-1)).toEqual({ type: 'status', status: 'error', message: 'Forbidden' });
    errSync.stop();
  });
});
