import { describe, expect, it, vi } from 'vitest';
import type { Clock, RuntimeGateConfig } from '@notebook/shared';
import {
  GATE_INVALID_CODE_MESSAGE,
  GATE_SESSION_PASSED_VALUE,
  GATE_SESSION_STORAGE_KEY,
  createLoadingGateState,
  fetchRuntimeGateConfig,
  parseClientGateConfig,
  resolveInitialGateState,
  transitionOnCodeSubmit,
  transitionOnContinue,
  transitionOnEscape,
  transitionOnVisibilityChange,
  type GateSessionStorage,
} from '../gate/gate-state.js';

function createMemoryStorage(initial: Readonly<Record<string, string>> = {}): GateSessionStorage & {
  dump(): Record<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(store.entries());
    },
  };
}

class MutableClock implements Clock {
  private currentMs: number;

  constructor(initialMs = 1_000_000) {
    this.currentMs = initialMs;
  }

  nowMs(): number {
    return this.currentMs;
  }

  nowDate(): Date {
    return new Date(this.currentMs);
  }

  advanceMs(deltaMs: number): void {
    this.currentMs += deltaMs;
  }
}

const DEFAULT_CONFIG: RuntimeGateConfig = {
  gateMode: 'first-visit',
  gateDeeplink: 'ask',
  gateRelockMinutes: 0,
};

describe('parseClientGateConfig', () => {
  it('returns valid config objects intact and fails closed on invalid input', () => {
    expect(
      parseClientGateConfig({
        gateMode: 'strict',
        gateDeeplink: 'pass',
        gateRelockMinutes: 15,
      }),
    ).toEqual({
      gateMode: 'strict',
      gateDeeplink: 'pass',
      gateRelockMinutes: 15,
    });

    expect(parseClientGateConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parseClientGateConfig({ gateMode: 'bogus' })).toEqual(DEFAULT_CONFIG);
    expect(
      parseClientGateConfig({
        gateMode: 'off',
        gateDeeplink: 'ask',
        gateRelockMinutes: -5,
      }),
    ).toEqual(DEFAULT_CONFIG);
  });
});

describe('resolveInitialGateState', () => {
  it('locks every fresh route in first-visit unless passed=1 is stored', () => {
    const emptyStorage = createMemoryStorage();
    expect(resolveInitialGateState(DEFAULT_CONFIG, '/', emptyStorage).status).toBe('locked');
    expect(resolveInitialGateState(DEFAULT_CONFIG, '/xyz', emptyStorage).status).toBe('locked');

    const passedStorage = createMemoryStorage({
      [GATE_SESSION_STORAGE_KEY]: GATE_SESSION_PASSED_VALUE,
    });
    expect(resolveInitialGateState(DEFAULT_CONFIG, '/', passedStorage).status).toBe('unlocked');
    expect(resolveInitialGateState(DEFAULT_CONFIG, '/xyz', passedStorage).status).toBe('unlocked');
  });

  it('ignores sessionStorage in strict mode so reloads always re-lock', () => {
    const passedStorage = createMemoryStorage({
      [GATE_SESSION_STORAGE_KEY]: GATE_SESSION_PASSED_VALUE,
    });
    const strictConfig: RuntimeGateConfig = { ...DEFAULT_CONFIG, gateMode: 'strict' };

    expect(resolveInitialGateState(strictConfig, '/', passedStorage).status).toBe('locked');
    expect(resolveInitialGateState(strictConfig, '/xyz', passedStorage).status).toBe('locked');
  });

  it('gates only root in root-only mode and bypasses everywhere in off mode', () => {
    const emptyStorage = createMemoryStorage();
    const rootOnlyConfig: RuntimeGateConfig = { ...DEFAULT_CONFIG, gateMode: 'root-only' };
    const offConfig: RuntimeGateConfig = { ...DEFAULT_CONFIG, gateMode: 'off' };

    expect(resolveInitialGateState(rootOnlyConfig, '/', emptyStorage).status).toBe('locked');
    expect(resolveInitialGateState(rootOnlyConfig, '///', emptyStorage).status).toBe('locked');
    expect(resolveInitialGateState(rootOnlyConfig, '/xyz', emptyStorage).status).toBe('unlocked');
    expect(resolveInitialGateState(offConfig, '/', emptyStorage).status).toBe('unlocked');
    expect(resolveInitialGateState(offConfig, '/xyz', emptyStorage).status).toBe('unlocked');
  });
});

describe('gate state machine transitions', () => {
  it('transitions notfound -> entry on continue and back on Escape', () => {
    const locked = resolveInitialGateState(DEFAULT_CONFIG, '/', createMemoryStorage());
    expect(locked.view).toBe('notfound');

    const opened = transitionOnContinue(locked, DEFAULT_CONFIG, '/');
    expect(opened.state.status).toBe('locked');
    expect(opened.state.view).toBe('entry');
    expect(opened.effect).toEqual({ type: 'none' });

    const backed = transitionOnEscape(opened.state);
    expect(backed.state.status).toBe('locked');
    expect(backed.state.view).toBe('notfound');
    expect(backed.state.error).toBeNull();
  });

  it('keeps direct links in entry under GATE_DEEPLINK=ask and unlocks under pass', () => {
    const locked = resolveInitialGateState(DEFAULT_CONFIG, '/xyz', createMemoryStorage());

    const askStep = transitionOnContinue(locked, DEFAULT_CONFIG, '/xyz');
    expect(askStep.state.status).toBe('locked');
    expect(askStep.state.view).toBe('entry');

    const passConfig: RuntimeGateConfig = { ...DEFAULT_CONFIG, gateDeeplink: 'pass' };
    const passStep = transitionOnContinue(locked, passConfig, '/xyz');
    expect(passStep.state.status).toBe('unlocked');
    expect(passStep.effect).toEqual({ type: 'unlock_current', persistPassed: true });

    const passOnRoot = transitionOnContinue(locked, passConfig, '/');
    expect(passOnRoot.state.status).toBe('locked');
    expect(passOnRoot.state.view).toBe('entry');
  });

  it('ignores empty submits without error or navigation', () => {
    const entry = transitionOnContinue(
      resolveInitialGateState(DEFAULT_CONFIG, '/', createMemoryStorage()),
      DEFAULT_CONFIG,
      '/',
    ).state;

    const resultBlank = transitionOnCodeSubmit(entry, '', DEFAULT_CONFIG);
    expect(resultBlank.state).toEqual(entry);
    expect(resultBlank.effect).toEqual({ type: 'none' });

    const resultSpaces = transitionOnCodeSubmit(entry, '   \t ', DEFAULT_CONFIG);
    expect(resultSpaces.state).toEqual(entry);
    expect(resultSpaces.effect).toEqual({ type: 'none' });
  });

  it('rejects invalid and reserved codes using shared PathNormalizer', () => {
    const entry = transitionOnContinue(
      resolveInitialGateState(DEFAULT_CONFIG, '/', createMemoryStorage()),
      DEFAULT_CONFIG,
      '/',
    ).state;

    for (const invalidCode of [
      'api',
      'API/health',
      'ws',
      'raw/foo',
      'export',
      'assets/main.js',
      'bad space',
      '../secret',
      '%E0%A4%A',
    ]) {
      const rejected = transitionOnCodeSubmit(entry, invalidCode, DEFAULT_CONFIG);
      expect(rejected.state.status).toBe('locked');
      expect(rejected.state.view).toBe('entry');
      expect(rejected.state.error).toBe(GATE_INVALID_CODE_MESSAGE);
      expect(rejected.effect).toEqual({ type: 'none' });
    }
  });

  it('normalizes valid codes and selects replace navigation + storage policy by mode', () => {
    const entry = transitionOnContinue(
      resolveInitialGateState(DEFAULT_CONFIG, '/', createMemoryStorage()),
      DEFAULT_CONFIG,
      '/',
    ).state;

    const firstVisitSuccess = transitionOnCodeSubmit(entry, ' /My_Team//Todo/ ', DEFAULT_CONFIG);
    expect(firstVisitSuccess.state.status).toBe('unlocked');
    expect(firstVisitSuccess.effect).toEqual({
      type: 'unlock_replace',
      targetPath: '/my_team/todo',
      persistPassed: true,
    });

    const strictConfig: RuntimeGateConfig = { ...DEFAULT_CONFIG, gateMode: 'strict' };
    const strictSuccess = transitionOnCodeSubmit(entry, 'my-pad', strictConfig);
    expect(strictSuccess.state.status).toBe('unlocked');
    expect(strictSuccess.effect).toEqual({
      type: 'unlock_replace',
      targetPath: '/my-pad',
      persistPassed: false,
    });
  });

  it('relocks unlocked tabs via Page Visibility timer using an injectable clock', () => {
    const clock = new MutableClock(10_000);
    const relockConfig: RuntimeGateConfig = {
      gateMode: 'first-visit',
      gateDeeplink: 'ask',
      gateRelockMinutes: 5,
    };
    const unlocked = resolveInitialGateState(
      relockConfig,
      '/my-pad',
      createMemoryStorage({ [GATE_SESSION_STORAGE_KEY]: GATE_SESSION_PASSED_VALUE }),
    );
    expect(unlocked.status).toBe('unlocked');

    const hiddenStep = transitionOnVisibilityChange(unlocked, true, relockConfig, '/my-pad', clock);
    expect(hiddenStep.state.hiddenAtMs).toBe(10_000);
    expect(hiddenStep.state.status).toBe('unlocked');

    // Exactly at 5 minutes (300_000 ms) is not "longer than" 5 minutes.
    clock.advanceMs(5 * 60_000);
    const underLimit = transitionOnVisibilityChange(
      hiddenStep.state,
      false,
      relockConfig,
      '/my-pad',
      clock,
    );
    expect(underLimit.state.status).toBe('unlocked');
    expect(underLimit.state.hiddenAtMs).toBeNull();
    expect(underLimit.effect).toEqual({ type: 'none' });

    // Hide again and return strictly after 5 minutes (300_001 ms).
    const hiddenAgain = transitionOnVisibilityChange(
      underLimit.state,
      true,
      relockConfig,
      '/my-pad',
      clock,
    );
    clock.advanceMs(5 * 60_000 + 1);
    const relocked = transitionOnVisibilityChange(
      hiddenAgain.state,
      false,
      relockConfig,
      '/my-pad',
      clock,
    );
    expect(relocked.state.status).toBe('locked');
    expect(relocked.state.view).toBe('notfound');
    expect(relocked.effect).toEqual({ type: 'clear_passed' });
  });

  it('initializes loading state cleanly', () => {
    expect(createLoadingGateState()).toEqual({
      status: 'loading',
      view: 'notfound',
      error: null,
      hiddenAtMs: null,
    });
  });

  it('fetches runtime gate config and fails closed on non-OK or network error', async () => {
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          gateMode: 'strict',
          gateDeeplink: 'pass',
          gateRelockMinutes: 10,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(fetchRuntimeGateConfig(okFetch)).resolves.toEqual({
      gateMode: 'strict',
      gateDeeplink: 'pass',
      gateRelockMinutes: 10,
    });

    const errFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('oops', { status: 500 }));
    await expect(fetchRuntimeGateConfig(errFetch)).resolves.toEqual(DEFAULT_CONFIG);

    const netErrFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    await expect(fetchRuntimeGateConfig(netErrFetch)).resolves.toEqual(DEFAULT_CONFIG);
  });
});
