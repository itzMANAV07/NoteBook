import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_RUNTIME_GATE_CONFIG, type Clock, type RuntimeGateConfig } from '@notebook/shared';

const BROWSER_SYSTEM_CLOCK: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};
import {
  GATE_SESSION_PASSED_VALUE,
  GATE_SESSION_STORAGE_KEY,
  createLoadingGateState,
  fetchRuntimeGateConfig,
  resolveInitialGateState,
  transitionOnCodeSubmit,
  transitionOnContinue,
  transitionOnEscape,
  transitionOnVisibilityChange,
  type GateEffect,
  type GateSessionStorage,
  type GateState,
  type GateStatus,
  type GateTransitionResult,
  type GateView,
} from './gate-state.js';

export interface UseGateStateOptions {
  readonly pathname: string;
  readonly onUnlockPath: (nextPath: string) => void;
  readonly initialGateConfig?: RuntimeGateConfig;
  readonly loadGateConfig?: () => Promise<RuntimeGateConfig>;
  readonly clock?: Clock;
  readonly storage?: GateSessionStorage | null;
}

export interface UseGateStateResult {
  readonly status: GateStatus;
  readonly view: GateView;
  readonly error: string | null;
  readonly config: RuntimeGateConfig;
  readonly onContinue: () => void;
  readonly onEscape: () => void;
  readonly onSubmitCode: (rawCode: string) => void;
}

function getBrowserSessionStorage(): GateSessionStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function safeWritePassed(storage: GateSessionStorage | null): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(GATE_SESSION_STORAGE_KEY, GATE_SESSION_PASSED_VALUE);
  } catch {
    // Ignore Web Storage failures in restricted browser modes.
  }
}

function safeClearPassed(storage: GateSessionStorage | null): void {
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(GATE_SESSION_STORAGE_KEY);
  } catch {
    // Ignore Web Storage failures in restricted browser modes.
  }
}

function applyGateEffect(
  effect: GateEffect,
  storage: GateSessionStorage | null,
  onUnlockPath: (nextPath: string) => void,
): void {
  switch (effect.type) {
    case 'none':
      return;
    case 'persist_passed':
      safeWritePassed(storage);
      return;
    case 'clear_passed':
      safeClearPassed(storage);
      return;
    case 'unlock_current':
      if (effect.persistPassed) {
        safeWritePassed(storage);
      }
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      return;
    case 'unlock_replace':
      if (effect.persistPassed) {
        safeWritePassed(storage);
      }
      window.history.replaceState(null, '', effect.targetPath);
      onUnlockPath(effect.targetPath);
      return;
  }
}

export function useGateState({
  pathname,
  onUnlockPath,
  initialGateConfig,
  loadGateConfig,
  clock: injectedClock,
  storage: injectedStorage,
}: UseGateStateOptions): UseGateStateResult {
  const storage = injectedStorage !== undefined ? injectedStorage : getBrowserSessionStorage();
  const clock = injectedClock ?? BROWSER_SYSTEM_CLOCK;
  const initialPathnameRef = useRef(pathname);

  const [config, setConfig] = useState<RuntimeGateConfig>(
    () => initialGateConfig ?? DEFAULT_RUNTIME_GATE_CONFIG,
  );
  const [gateState, setGateState] = useState<GateState>(() =>
    initialGateConfig !== undefined
      ? resolveInitialGateState(initialGateConfig, pathname, storage)
      : createLoadingGateState(),
  );
  const stateRef = useRef<GateState>(gateState);

  const commitTransition = useCallback(
    (runTransition: (current: GateState) => GateTransitionResult): void => {
      const next = runTransition(stateRef.current);
      stateRef.current = next.state;
      setGateState(next.state);
      applyGateEffect(next.effect, storage, onUnlockPath);
    },
    [storage, onUnlockPath],
  );

  useEffect(() => {
    if (initialGateConfig !== undefined) {
      return;
    }

    let cancelled = false;
    const loader = loadGateConfig ?? (() => fetchRuntimeGateConfig());

    void loader().then((loaded) => {
      if (cancelled) {
        return;
      }
      const nextInitial = resolveInitialGateState(loaded, initialPathnameRef.current, storage);
      stateRef.current = nextInitial;
      setConfig(loaded);
      setGateState(nextInitial);
    });

    return () => {
      cancelled = true;
    };
  }, [initialGateConfig, loadGateConfig, storage]);

  useEffect(() => {
    if (
      gateState.status !== 'unlocked' ||
      config.gateMode === 'off' ||
      config.gateRelockMinutes <= 0
    ) {
      return;
    }

    function handleVisibility(): void {
      commitTransition((prev) =>
        transitionOnVisibilityChange(
          prev,
          document.visibilityState === 'hidden',
          config,
          pathname,
          clock,
        ),
      );
    }

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [gateState.status, config, pathname, clock, commitTransition]);

  const onContinue = useCallback(() => {
    commitTransition((prev) => transitionOnContinue(prev, config, pathname));
  }, [config, pathname, commitTransition]);

  const onEscape = useCallback(() => {
    commitTransition((prev) => transitionOnEscape(prev));
  }, [commitTransition]);

  const onSubmitCode = useCallback(
    (rawCode: string) => {
      commitTransition((prev) => transitionOnCodeSubmit(prev, rawCode, config));
    },
    [config, commitTransition],
  );

  return {
    status: gateState.status,
    view: gateState.view,
    error: gateState.error,
    config,
    onContinue,
    onEscape,
    onSubmitCode,
  };
}
