import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { LocalShellSync } from '../sync/local-shell.js';
import { PollingSync, type VisibilitySource } from '../sync/polling-sync.js';
import { TransportTransientError, type PadSyncTransport } from '../sync/transport.js';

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
    render(<App syncStrategy={new LocalShellSync()} loadSubpages={emptySubpages} />);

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
      const { unmount } = render(<App syncStrategy={new LocalShellSync()} />);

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
    render(<App syncStrategy={new LocalShellSync()} loadSubpages={stubSubpages} />);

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
      <App syncStrategy={sync} loadSubpages={() => Promise.resolve([] as readonly string[])} />,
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
        <App syncStrategy={sync} loadSubpages={() => Promise.resolve([] as readonly string[])} />,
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
