import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  classifyRoute,
  type Clock,
  type RuntimeGateConfig,
  type SyncConflictInfo,
  type SyncStatus,
  type SyncStrategy,
} from '@notebook/shared';
import { Breadcrumbs } from './components/Breadcrumbs.js';
import { InvalidPathView } from './components/InvalidPathView.js';
import { PadEditor } from './components/PadEditor.js';
import { RootLanding } from './components/RootLanding.js';
import { SaveStatusBadge } from './components/SaveStatusBadge.js';
import { StatusBanner } from './components/StatusBanner.js';
import { SubpagesSidebar } from './components/SubpagesSidebar.js';
import { GatePage } from './gate/GatePage.js';
import type { GateSessionStorage } from './gate/gate-state.js';
import { useGateState } from './gate/useGateState.js';
import './gate/gate.css';
import { PollingSync } from './sync/polling-sync.js';
import {
  FetchPadSyncTransport,
  type AbuseReportSubmitter,
  type SubpageLoader,
} from './sync/transport.js';

type ThemeMode = 'system' | 'light' | 'dark';

function nextThemeMode(current: ThemeMode): ThemeMode {
  switch (current) {
    case 'system':
      return 'light';
    case 'light':
      return 'dark';
    case 'dark':
      return 'system';
  }
}

function getThemeLabel(mode: ThemeMode): string {
  switch (mode) {
    case 'system':
      return 'Theme: Auto';
    case 'light':
      return 'Theme: Light';
    case 'dark':
      return 'Theme: Dark';
  }
}

export interface AppProps {
  readonly syncStrategy?: SyncStrategy;
  readonly loadSubpages?: SubpageLoader;
  readonly submitAbuseReport?: AbuseReportSubmitter;
  readonly initialGateConfig?: RuntimeGateConfig;
  readonly loadGateConfig?: () => Promise<RuntimeGateConfig>;
  readonly gateClock?: Clock;
  readonly gateStorage?: GateSessionStorage | null;
}

export function App({
  syncStrategy: injectedSync,
  loadSubpages,
  submitAbuseReport,
  initialGateConfig,
  loadGateConfig,
  gateClock,
  gateStorage,
}: AppProps = {}) {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [body, setBody] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('empty');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SyncConflictInfo | null>(null);

  const handleUnlockPath = useCallback((nextPath: string) => {
    setPathname(nextPath);
  }, []);

  const gate = useGateState({
    pathname,
    onUnlockPath: handleUnlockPath,
    ...(initialGateConfig !== undefined ? { initialGateConfig } : {}),
    ...(loadGateConfig !== undefined ? { loadGateConfig } : {}),
    ...(gateClock !== undefined ? { clock: gateClock } : {}),
    ...(gateStorage !== undefined ? { storage: gateStorage } : {}),
  });

  const route = useMemo(() => classifyRoute(pathname), [pathname]);
  const syncStrategy = useMemo(
    () => injectedSync ?? new PollingSync(new FetchPadSyncTransport()),
    [injectedSync],
  );

  useEffect(() => {
    function handlePopState() {
      setPathname(window.location.pathname);
    }
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    if (gate.status !== 'unlocked') {
      document.title = '404 Not Found';
      return;
    }
    document.title = 'NoteBook';
  }, [gate.status]);

  useEffect(() => {
    if (gate.status !== 'unlocked') {
      return;
    }
    if (route.kind === 'root' && route.needsCanonicalRedirect) {
      window.history.replaceState(null, '', '/');
      setPathname('/');
      return;
    }
    if (route.kind === 'pad' && route.needsCanonicalRedirect) {
      const canonical = `/${route.pad.path}`;
      window.history.replaceState(null, '', canonical);
      setPathname(canonical);
    }
  }, [gate.status, route]);

  useEffect(() => {
    if (themeMode === 'system') {
      delete document.documentElement.dataset['theme'];
    } else {
      document.documentElement.dataset['theme'] = themeMode;
    }
  }, [themeMode]);

  useEffect(() => {
    if (gate.status !== 'unlocked' || route.kind !== 'pad') {
      syncStrategy.stop();
      setBody('');
      setSyncStatus('empty');
      setStatusMessage(null);
      setConflict(null);
      return;
    }

    setBody('');
    setSyncStatus('empty');
    setStatusMessage(null);
    setConflict(null);

    syncStrategy.start(route.pad.path, (event) => {
      if (event.type === 'status') {
        setSyncStatus(event.status);
        setStatusMessage(event.message ?? null);
        if (event.status !== 'conflict') {
          setConflict(null);
        }
        return;
      }
      if (event.type === 'remote_update') {
        setBody(event.body);
        setConflict(null);
        return;
      }
      setConflict(event.conflict);
    });

    return () => {
      syncStrategy.stop();
    };
  }, [gate.status, route, syncStrategy]);

  const navigateTo = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState(null, '', nextPath);
      setPathname(nextPath);
    }
  }, []);

  function handleEditorChange(nextValue: string) {
    setBody(nextValue);
    syncStrategy.notifyLocalChange(nextValue);
  }

  function handleCopyDraft() {
    const clipboard = (navigator as { readonly clipboard?: Clipboard }).clipboard;
    if (clipboard !== undefined) {
      void clipboard.writeText(body).catch(() => undefined);
    }
  }

  if (gate.status === 'loading') {
    return <main className="gate-screen" aria-busy="true" />;
  }

  if (gate.status === 'locked') {
    return (
      <GatePage
        view={gate.view}
        error={gate.error}
        onContinue={gate.onContinue}
        onEscape={gate.onEscape}
        onSubmitCode={gate.onSubmitCode}
      />
    );
  }

  return (
    <div className="app-shell">
      {route.kind === 'pad' ? (
        <a className="skip-link" href="#pad-editor">
          Skip to pad editor
        </a>
      ) : null}

      <header className="app-header">
        <Breadcrumbs
          items={route.kind === 'pad' ? route.pad.breadcrumbs : []}
          onNavigate={navigateTo}
        />

        <div className="header-controls">
          {route.kind === 'pad' ? <SaveStatusBadge status={syncStatus} /> : null}

          <button
            type="button"
            className="btn"
            onClick={() => {
              setThemeMode(nextThemeMode);
            }}
          >
            {getThemeLabel(themeMode)}
          </button>

          {route.kind === 'pad' ? (
            <button
              type="button"
              className="btn"
              aria-expanded={isSidebarOpen}
              aria-controls="subpages-sidebar"
              onClick={() => {
                setIsSidebarOpen((prev) => !prev);
              }}
            >
              Subpages
            </button>
          ) : null}
        </div>
      </header>

      <div className="workspace">
        <main id="main-content" className="main-pane">
          {route.kind === 'root' ? <RootLanding onNavigate={navigateTo} /> : null}
          {route.kind === 'invalid' ? (
            <InvalidPathView error={route.error} onNavigate={navigateTo} />
          ) : null}
          {route.kind === 'pad' ? (
            <>
              <StatusBanner
                status={syncStatus}
                statusMessage={statusMessage}
                conflict={conflict}
                onKeepLocal={() => {
                  void syncStrategy.resolveConflict?.('keep_local');
                }}
                onAcceptServer={() => {
                  void syncStrategy.resolveConflict?.('accept_server');
                }}
                onCopyDraft={handleCopyDraft}
                onRetryNow={() => {
                  void syncStrategy.retryNow?.();
                }}
              />
              <PadEditor padPath={route.pad.path} value={body} onChange={handleEditorChange} />
            </>
          ) : null}
        </main>

        {route.kind === 'pad' ? (
          <SubpagesSidebar
            currentPath={route.pad.path}
            isOpen={isSidebarOpen}
            onNavigate={navigateTo}
            {...(loadSubpages !== undefined ? { loadSubpages } : {})}
            {...(submitAbuseReport !== undefined ? { submitAbuseReport } : {})}
          />
        ) : null}
      </div>
    </div>
  );
}
