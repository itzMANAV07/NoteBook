import { useCallback, useEffect, useMemo, useState } from 'react';
import { classifyRoute, type SyncStatus } from '@notebook/shared';
import { Breadcrumbs } from './components/Breadcrumbs.js';
import { InvalidPathView } from './components/InvalidPathView.js';
import { PadEditor } from './components/PadEditor.js';
import { RootLanding } from './components/RootLanding.js';
import { SaveStatusBadge } from './components/SaveStatusBadge.js';
import { SubpagesSidebar } from './components/SubpagesSidebar.js';
import { LocalShellSync } from './sync/local-shell.js';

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

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [body, setBody] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('empty');

  const route = useMemo(() => classifyRoute(pathname), [pathname]);
  const syncStrategy = useMemo(() => new LocalShellSync(), []);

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
  }, [route]);

  useEffect(() => {
    if (themeMode === 'system') {
      delete document.documentElement.dataset['theme'];
    } else {
      document.documentElement.dataset['theme'] = themeMode;
    }
  }, [themeMode]);

  useEffect(() => {
    if (route.kind !== 'pad') {
      syncStrategy.stop();
      setBody('');
      setSyncStatus('empty');
      return;
    }

    setBody('');
    syncStrategy.start(route.pad.path, (event) => {
      if (event.type === 'status') {
        setSyncStatus(event.status);
      }
    });

    return () => {
      syncStrategy.stop();
    };
  }, [route, syncStrategy]);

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
            <PadEditor padPath={route.pad.path} value={body} onChange={handleEditorChange} />
          ) : null}
        </main>

        {route.kind === 'pad' ? (
          <SubpagesSidebar
            currentPath={route.pad.path}
            isOpen={isSidebarOpen}
            onNavigate={navigateTo}
          />
        ) : null}
      </div>
    </div>
  );
}
