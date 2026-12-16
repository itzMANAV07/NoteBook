import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Clock, RuntimeGateConfig } from '@notebook/shared';
import { App } from '../App.js';
import { LocalShellSync } from '../sync/local-shell.js';
import { PollingSync, type VisibilitySource } from '../sync/polling-sync.js';
import { TransportTransientError, type PadSyncTransport } from '../sync/transport.js';

const GATE_OFF: RuntimeGateConfig = {
  gateMode: 'off',
  gateDeeplink: 'ask',
  gateRelockMinutes: 0,
};

const GATE_FIRST_VISIT: RuntimeGateConfig = {
  gateMode: 'first-visit',
  gateDeeplink: 'ask',
  gateRelockMinutes: 0,
};

const alwaysVisible: VisibilitySource = {
  isVisible: () => true,
  onVisibilityChange: () => () => {},
  onBeforeUnload: () => () => {},
  onOnline: () => () => {},
};

describe('NoteBook M1/M3 Router, Sync & Editor Shell', () => {
  it('renders root landing jumper on /, validates bad inputs, and navigates to normalized pad path', () => {
    window.history.replaceState(null, '', '/');
    const emptySubpages = () => Promise.resolve([] as readonly string[]);
    render(
      <App
        syncStrategy={new LocalShellSync()}
        loadSubpages={emptySubpages}
        initialGateConfig={GATE_OFF}
      />,
    );

    expect(window.location.pathname).toBe('/');
    expect(screen.getByRole('heading', { name: /notebook/i })).toBeInTheDocument();

    const input = screen.getByLabelText(/pad path/i);
    const form = input.closest('form');
    if (form === null) {
      throw new Error('Expected root form element');
    }

    fireEvent.change(input, { target: { value: 'api/forbidden' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toHaveTextContent(/reserved/i);

    fireEvent.change(input, { target: { value: 'Team//Sprint_1/' } });
    fireEvent.submit(form);

    expect(window.location.pathname).toBe('/team/sprint_1');
    expect(screen.getByLabelText('Pad editor for team/sprint_1')).toBeInTheDocument();
  });

  it('canonicalizes catch-all routes, handles breadcrumb clicks, and renders text safely', () => {
    window.history.replaceState(null, '', '/My_Team//Backend-Notes///Todo/');
    render(
      <App
        syncStrategy={new LocalShellSync()}
        loadSubpages={() => Promise.resolve([] as readonly string[])}
        initialGateConfig={GATE_OFF}
      />,
    );

    expect(window.location.pathname).toBe('/my_team/backend-notes/todo');

    const nav = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(nav).toHaveTextContent('my_team');
    expect(nav).toHaveTextContent('backend-notes');
    expect(nav).toHaveTextContent('todo');

    const currentCrumb = screen.getByText('todo');
    expect(currentCrumb).toHaveAttribute('aria-current', 'page');

    const editor = screen.getByLabelText('Pad editor for my_team/backend-notes/todo');
    expect(editor).toHaveValue('');
    expect(screen.getByRole('status')).toHaveTextContent(/empty pad/i);

    fireEvent.change(editor, { target: { value: '<script>alert(1)</script>' } });
    expect(editor).toHaveValue('<script>alert(1)</script>');
    expect(screen.getByRole('status')).toHaveTextContent(/local shell/i);

    fireEvent.change(editor, { target: { value: '' } });
    expect(screen.getByRole('status')).toHaveTextContent(/empty pad/i);

    fireEvent.click(screen.getByRole('link', { name: 'my_team' }));
    expect(window.location.pathname).toBe('/my_team');

    fireEvent.click(screen.getByRole('link', { name: 'NoteBook' }));
    expect(window.location.pathname).toBe('/');
  });

  it('renders InvalidPathView for reserved/illegal paths and supports returning home', () => {
    for (const badPath of ['/api/pads', '/robots.txt', '/bad path!', '/a/b/c/d/e/f/g/h/i/j/k']) {
      window.history.replaceState(null, '', badPath);
      const { unmount } = render(
        <App syncStrategy={new LocalShellSync()} initialGateConfig={GATE_OFF} />,
      );

      expect(screen.getByRole('heading', { name: /invalid pad path/i })).toBeInTheDocument();
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

      const homeLink = screen.getByRole('link', { name: /go to home/i });
      expect(homeLink).toHaveAttribute('href', '/');
      fireEvent.click(homeLink);
      expect(window.location.pathname).toBe('/');
      unmount();
    }
  });

  it('supports skip link, collapsible sidebar, subpage validation, theme cycle, and popstate', async () => {
    window.history.replaceState(null, '', '/project');
    const stubSubpages = vi
      .fn<() => Promise<readonly string[]>>()
      .mockResolvedValue(['project/docs']);
    render(
      <App
        syncStrategy={new LocalShellSync()}
        loadSubpages={stubSubpages}
        initialGateConfig={GATE_OFF}
      />,
    );

    expect(await screen.findByRole('link', { name: 'docs' })).toHaveAttribute(
      'href',
      '/project/docs',
    );

    const skipLink = screen.getByRole('link', { name: /skip to pad editor/i });
    expect(skipLink).toHaveAttribute('href', '#pad-editor');

    const sidebarToggle = screen.getByRole('button', { name: /^subpages$/i });
    expect(sidebarToggle).toHaveAttribute('aria-controls', 'subpages-sidebar');
    const initialExpanded = sidebarToggle.getAttribute('aria-expanded') === 'true';

    fireEvent.click(sidebarToggle);
    expect(sidebarToggle).toHaveAttribute('aria-expanded', String(!initialExpanded));

    if (initialExpanded) {
      fireEvent.click(sidebarToggle);
    }

    const subpageInput = screen.getByLabelText(/new subpage name/i);
    const subpageForm = subpageInput.closest('form');
    if (subpageForm === null) {
      throw new Error('Expected subpage form element');
    }

    fireEvent.change(subpageInput, { target: { value: 'invalid subpage!' } });
    fireEvent.submit(subpageForm);
    expect(screen.getByRole('alert')).toHaveTextContent(/may only contain/i);

    fireEvent.change(subpageInput, { target: { value: 'Design_Doc' } });
    fireEvent.submit(subpageForm);
    expect(window.location.pathname).toBe('/project/design_doc');

    const themeToggle = screen.getByRole('button', { name: /theme/i });
    fireEvent.click(themeToggle);
    expect(document.documentElement.dataset['theme']).toBe('light');
    fireEvent.click(themeToggle);
    expect(document.documentElement.dataset['theme']).toBe('dark');
    fireEvent.click(themeToggle);
    expect(document.documentElement.dataset['theme']).toBeUndefined();

    window.history.replaceState(null, '', '/popped-pad');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(screen.getByLabelText('Pad editor for popped-pad')).toBeInTheDocument();
  });

  it('integrates PollingSync conflict preservation and Keep mine recovery inside App', async () => {
    const transport: PadSyncTransport = {
      getPad: vi.fn<PadSyncTransport['getPad']>().mockResolvedValue({
        changed: true,
        body: 'v1 text',
        version: 1,
        lastUpdate: 100,
      }),
      savePad: vi
        .fn<PadSyncTransport['savePad']>()
        .mockResolvedValueOnce({
          kind: 'conflict',
          currentBody: 'server v2',
          currentVersion: 2,
          lastUpdate: 200,
        })
        .mockResolvedValueOnce({
          kind: 'saved',
          deleted: false,
          version: 3,
          lastUpdate: 300,
        }),
    };

    const sync = new PollingSync(transport, alwaysVisible, {
      debounceMs: 10,
      pollIntervalMs: 60_000,
    });
    window.history.replaceState(null, '', '/sync-ui');
    render(
      <App
        syncStrategy={sync}
        loadSubpages={() => Promise.resolve([] as readonly string[])}
        initialGateConfig={GATE_OFF}
      />,
    );

    const editor = await screen.findByLabelText('Pad editor for sync-ui');
    await vi.waitFor(() => {
      expect(editor).toHaveValue('v1 text');
    });

    fireEvent.change(editor, { target: { value: 'local conflict draft' } });
    const conflictRegion = await screen.findByRole('region', { name: /sync conflict/i });
    expect(conflictRegion).toHaveTextContent(/server v2/i);
    expect(editor).toHaveValue('local conflict draft');

    fireEvent.click(screen.getByRole('button', { name: /copy my draft/i }));
    expect(screen.getByRole('button', { name: /draft copied/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /keep mine/i }));
    await vi.waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/saved/i);
    });
    expect(editor).toHaveValue('local conflict draft');
  });

  it('supports clipboard copy, Use server version, and manual Retry now in App', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    try {
      const transport: PadSyncTransport = {
        getPad: vi.fn<PadSyncTransport['getPad']>().mockResolvedValue({
          changed: true,
          body: 'server initial',
          version: 1,
          lastUpdate: 100,
        }),
        savePad: vi
          .fn<PadSyncTransport['savePad']>()
          .mockResolvedValueOnce({
            kind: 'conflict',
            currentBody: 'remote newer',
            currentVersion: 2,
            lastUpdate: 200,
          })
          .mockRejectedValueOnce(new TransportTransientError('Network offline'))
          .mockResolvedValueOnce({
            kind: 'saved',
            deleted: false,
            version: 3,
            lastUpdate: 300,
          }),
      };

      const sync = new PollingSync(transport, alwaysVisible, {
        debounceMs: 10,
        pollIntervalMs: 60_000,
        initialBackoffMs: 60_000,
      });
      window.history.replaceState(null, '', '/retry-ui');
      render(
        <App
          syncStrategy={sync}
          loadSubpages={() => Promise.resolve([] as readonly string[])}
          initialGateConfig={GATE_OFF}
        />,
      );

      const editor = await screen.findByLabelText('Pad editor for retry-ui');
      await vi.waitFor(() => {
        expect(editor).toHaveValue('server initial');
      });

      fireEvent.change(editor, { target: { value: 'my conflict text' } });
      await screen.findByRole('region', { name: /sync conflict/i });

      fireEvent.click(screen.getByRole('button', { name: /copy my draft/i }));
      expect(writeText).toHaveBeenCalledWith('my conflict text');

      fireEvent.click(screen.getByRole('button', { name: /use server version/i }));
      await vi.waitFor(() => {
        expect(editor).toHaveValue('remote newer');
      });
      expect(screen.queryByRole('region', { name: /sync conflict/i })).not.toBeInTheDocument();

      fireEvent.change(editor, { target: { value: 'queued while offline' } });
      await screen.findByRole('alert');
      expect(screen.getByRole('alert')).toHaveTextContent(/offline/i);

      fireEvent.click(screen.getByRole('button', { name: /retry now/i }));
      await vi.waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/saved/i);
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      if (originalDescriptor !== undefined) {
        Object.defineProperty(navigator, 'clipboard', originalDescriptor);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
    }
  });
});

describe('Disguise Gate Integration in App', () => {
  it('blocks pad loading and sync on direct deep links until unlocked', async () => {
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/secret-pad');

    const getPad = vi.fn<PadSyncTransport['getPad']>().mockResolvedValue({
      changed: true,
      body: 'loaded after gate',
      version: 1,
      lastUpdate: 100,
    });
    const savePad = vi.fn<PadSyncTransport['savePad']>();
    const loadSubpages = vi
      .fn<() => Promise<readonly string[]>>()
      .mockResolvedValue([] as readonly string[]);
    const sync = new PollingSync({ getPad, savePad }, alwaysVisible, {
      debounceMs: 10,
      pollIntervalMs: 60_000,
    });

    render(
      <App syncStrategy={sync} loadSubpages={loadSubpages} initialGateConfig={GATE_FIRST_VISIT} />,
    );

    expect(document.title).toBe('404 Not Found');
    expect(screen.getByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    expect(screen.getByText('This page could not be found.')).toBeInTheDocument();
    expect(getPad).not.toHaveBeenCalled();
    expect(loadSubpages).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/pad editor/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'continue' }));
    const codeInput = screen.getByLabelText('Pad code');
    expect(codeInput).toHaveFocus();

    const form = codeInput.closest('form');
    if (form === null) {
      throw new Error('Expected entry form element');
    }
    fireEvent.change(codeInput, { target: { value: 'my-pad' } });
    fireEvent.submit(form);

    expect(window.location.pathname).toBe('/my-pad');
    expect(window.sessionStorage.getItem('passed')).toBe('1');
    expect(Object.keys(window.sessionStorage)).toEqual(['passed']);
    expect(document.title).toBe('NoteBook');

    const editor = await screen.findByLabelText('Pad editor for my-pad');
    await vi.waitFor(() => {
      expect(editor).toHaveValue('loaded after gate');
    });
    expect(getPad).toHaveBeenCalledWith('my-pad');
    expect(loadSubpages).toHaveBeenCalledWith('my-pad', expect.any(AbortSignal));
  });

  it('relocks via visibilitychange timer and stops sync cleanly without keeping pad text', async () => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem('passed', '1');
    window.history.replaceState(null, '', '/relock-pad');

    let nowMs = 1_000_000;
    const clock: Clock = {
      nowMs: () => nowMs,
      nowDate: () => new Date(nowMs),
    };

    const getPad = vi.fn<PadSyncTransport['getPad']>().mockResolvedValue({
      changed: true,
      body: 'private note',
      version: 1,
      lastUpdate: 100,
    });
    const sync = new PollingSync(
      { getPad, savePad: vi.fn<PadSyncTransport['savePad']>() },
      alwaysVisible,
      { debounceMs: 10, pollIntervalMs: 60_000 },
    );
    const stopSpy = vi.spyOn(sync, 'stop');

    render(
      <App
        syncStrategy={sync}
        loadSubpages={() => Promise.resolve([] as readonly string[])}
        gateClock={clock}
        initialGateConfig={{
          gateMode: 'first-visit',
          gateDeeplink: 'ask',
          gateRelockMinutes: 2,
        }}
      />,
    );

    const editor = await screen.findByLabelText('Pad editor for relock-pad');
    await vi.waitFor(() => {
      expect(editor).toHaveValue('private note');
    });

    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));

      nowMs += 2 * 60_000 + 1;
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(await screen.findByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
      expect(document.title).toBe('404 Not Found');
      expect(window.sessionStorage.getItem('passed')).toBeNull();
      expect(screen.queryByLabelText(/pad editor/i)).not.toBeInTheDocument();
      expect(stopSpy).toHaveBeenCalled();
    } finally {
      if (visibilityDescriptor !== undefined) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    }
  });

  it('waits for async runtime config before touching pad APIs', async () => {
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/wait-check');

    const getPad = vi.fn<PadSyncTransport['getPad']>().mockResolvedValue({
      changed: true,
      body: '',
      version: 0,
      lastUpdate: 0,
    });
    const sync = new PollingSync(
      { getPad, savePad: vi.fn<PadSyncTransport['savePad']>() },
      alwaysVisible,
      { debounceMs: 10, pollIntervalMs: 60_000 },
    );

    render(
      <App
        syncStrategy={sync}
        loadSubpages={() => Promise.resolve([] as readonly string[])}
        loadGateConfig={() => Promise.resolve(GATE_FIRST_VISIT)}
      />,
    );

    expect(getPad).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    expect(getPad).not.toHaveBeenCalled();
  });
});
