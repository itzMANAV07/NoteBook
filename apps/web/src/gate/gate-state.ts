import {
  DEFAULT_RUNTIME_GATE_CONFIG,
  classifyRoute,
  normalizePath,
  type Clock,
  type GateDeeplink,
  type GateMode,
  type RuntimeGateConfig,
} from '@notebook/shared';

export const GATE_SESSION_STORAGE_KEY = 'passed';
export const GATE_SESSION_PASSED_VALUE = '1';
export const GATE_INVALID_CODE_MESSAGE = 'Invalid code';

export type GateView = 'notfound' | 'entry';
export type GateStatus = 'loading' | 'locked' | 'unlocked';

export interface GateSessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface GateState {
  readonly status: GateStatus;
  readonly view: GateView;
  readonly error: string | null;
  readonly hiddenAtMs: number | null;
}

export type GateEffect =
  | { readonly type: 'none' }
  | { readonly type: 'persist_passed' }
  | { readonly type: 'clear_passed' }
  | {
      readonly type: 'unlock_replace';
      readonly targetPath: string;
      readonly persistPassed: boolean;
    }
  | {
      readonly type: 'unlock_current';
      readonly persistPassed: boolean;
    };

export interface GateTransitionResult {
  readonly state: GateState;
  readonly effect: GateEffect;
}

const VALID_MODES: ReadonlySet<string> = new Set<GateMode>([
  'first-visit',
  'strict',
  'root-only',
  'off',
]);

const VALID_DEEPLINKS: ReadonlySet<string> = new Set<GateDeeplink>(['ask', 'pass']);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates runtime gate config fetched from `/api/config`, failing closed to
 * `DEFAULT_RUNTIME_GATE_CONFIG` (`first-visit`, `ask`, `0`) on malformed input.
 */
export function parseClientGateConfig(raw: unknown): RuntimeGateConfig {
  if (!isRecord(raw)) {
    return DEFAULT_RUNTIME_GATE_CONFIG;
  }

  const rawMode = raw['gateMode'];
  const rawDeeplink = raw['gateDeeplink'];
  const rawRelock = raw['gateRelockMinutes'];

  if (
    typeof rawMode !== 'string' ||
    !VALID_MODES.has(rawMode) ||
    typeof rawDeeplink !== 'string' ||
    !VALID_DEEPLINKS.has(rawDeeplink) ||
    typeof rawRelock !== 'number' ||
    !Number.isInteger(rawRelock) ||
    rawRelock < 0 ||
    rawRelock > 1440
  ) {
    return DEFAULT_RUNTIME_GATE_CONFIG;
  }

  return {
    gateMode: rawMode as GateMode,
    gateDeeplink: rawDeeplink as GateDeeplink,
    gateRelockMinutes: rawRelock,
  };
}

export async function fetchRuntimeGateConfig(
  fetchImpl: typeof fetch = fetch,
): Promise<RuntimeGateConfig> {
  try {
    const response = await fetchImpl('/api/config', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return DEFAULT_RUNTIME_GATE_CONFIG;
    }
    const payload: unknown = await response.json();
    return parseClientGateConfig(payload);
  } catch {
    return DEFAULT_RUNTIME_GATE_CONFIG;
  }
}

export function createLoadingGateState(): GateState {
  return {
    status: 'loading',
    view: 'notfound',
    error: null,
    hiddenAtMs: null,
  };
}

export function isRootPathname(pathname: string): boolean {
  return classifyRoute(pathname).kind === 'root';
}

export function hasPassedSession(storage: GateSessionStorage | null): boolean {
  if (storage === null) {
    return false;
  }
  try {
    return storage.getItem(GATE_SESSION_STORAGE_KEY) === GATE_SESSION_PASSED_VALUE;
  } catch {
    return false;
  }
}

export function shouldBypassGateInitially(
  config: RuntimeGateConfig,
  pathname: string,
  storage: GateSessionStorage | null,
): boolean {
  switch (config.gateMode) {
    case 'off':
      return true;
    case 'root-only':
      return !isRootPathname(pathname) || hasPassedSession(storage);
    case 'first-visit':
      return hasPassedSession(storage);
    case 'strict':
      return false;
  }
}

export function resolveInitialGateState(
  config: RuntimeGateConfig,
  pathname: string,
  storage: GateSessionStorage | null,
): GateState {
  return {
    status: shouldBypassGateInitially(config, pathname, storage) ? 'unlocked' : 'locked',
    view: 'notfound',
    error: null,
    hiddenAtMs: null,
  };
}

function shouldPersistPassed(config: RuntimeGateConfig): boolean {
  return config.gateMode === 'first-visit' || config.gateMode === 'root-only';
}

export function transitionOnContinue(
  state: GateState,
  config: RuntimeGateConfig,
  pathname: string,
): GateTransitionResult {
  if (state.status !== 'locked' || state.view !== 'notfound') {
    return { state, effect: { type: 'none' } };
  }

  if (config.gateDeeplink === 'pass' && !isRootPathname(pathname)) {
    return {
      state: {
        status: 'unlocked',
        view: 'notfound',
        error: null,
        hiddenAtMs: null,
      },
      effect: {
        type: 'unlock_current',
        persistPassed: shouldPersistPassed(config),
      },
    };
  }

  return {
    state: {
      status: 'locked',
      view: 'entry',
      error: null,
      hiddenAtMs: state.hiddenAtMs,
    },
    effect: { type: 'none' },
  };
}

export function transitionOnEscape(state: GateState): GateTransitionResult {
  if (state.status !== 'locked' || state.view !== 'entry') {
    return { state, effect: { type: 'none' } };
  }

  return {
    state: {
      status: 'locked',
      view: 'notfound',
      error: null,
      hiddenAtMs: state.hiddenAtMs,
    },
    effect: { type: 'none' },
  };
}

export function transitionOnCodeSubmit(
  state: GateState,
  rawCode: string,
  config: RuntimeGateConfig,
): GateTransitionResult {
  if (state.status !== 'locked' || state.view !== 'entry') {
    return { state, effect: { type: 'none' } };
  }

  const trimmed = rawCode.trim();
  if (trimmed === '') {
    return { state, effect: { type: 'none' } };
  }

  const normalized = normalizePath(trimmed);
  if (!normalized.ok) {
    return {
      state: {
        ...state,
        error: GATE_INVALID_CODE_MESSAGE,
      },
      effect: { type: 'none' },
    };
  }

  return {
    state: {
      status: 'unlocked',
      view: 'notfound',
      error: null,
      hiddenAtMs: null,
    },
    effect: {
      type: 'unlock_replace',
      targetPath: `/${normalized.value.path}`,
      persistPassed: shouldPersistPassed(config),
    },
  };
}

export function transitionOnVisibilityChange(
  state: GateState,
  isHidden: boolean,
  config: RuntimeGateConfig,
  pathname: string,
  clock: Clock,
): GateTransitionResult {
  if (state.status !== 'unlocked' || config.gateMode === 'off' || config.gateRelockMinutes <= 0) {
    return { state, effect: { type: 'none' } };
  }

  if (isHidden) {
    return {
      state: {
        ...state,
        hiddenAtMs: clock.nowMs(),
      },
      effect: { type: 'none' },
    };
  }

  if (state.hiddenAtMs === null) {
    return { state, effect: { type: 'none' } };
  }

  const shouldGateHere = config.gateMode !== 'root-only' || isRootPathname(pathname);
  const elapsedMs = clock.nowMs() - state.hiddenAtMs;
  const thresholdMs = config.gateRelockMinutes * 60_000;

  if (shouldGateHere && elapsedMs > thresholdMs) {
    return {
      state: {
        status: 'locked',
        view: 'notfound',
        error: null,
        hiddenAtMs: null,
      },
      effect: config.gateMode === 'strict' ? { type: 'none' } : { type: 'clear_passed' },
    };
  }

  return {
    state: {
      ...state,
      hiddenAtMs: null,
    },
    effect: { type: 'none' },
  };
}
