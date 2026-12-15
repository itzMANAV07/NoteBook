import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../App.js';

describe('NoteBook M1 Router & Editor Shell', () => {
  it('renders root landing jumper on /, validates bad inputs, and navigates to normalized pad path', () => {
    window.history.replaceState(null, '', '/');
    render(<App />);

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
    render(<App />);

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
      const { unmount } = render(<App />);

      expect(screen.getByRole('heading', { name: /invalid pad path/i })).toBeInTheDocument();
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

      const homeLink = screen.getByRole('link', { name: /go to home/i });
      expect(homeLink).toHaveAttribute('href', '/');
      fireEvent.click(homeLink);
      expect(window.location.pathname).toBe('/');
      unmount();
    }
  });

  it('supports skip link, collapsible sidebar, subpage validation, theme cycle, and popstate', () => {
    window.history.replaceState(null, '', '/project');
    render(<App />);

    const skipLink = screen.getByRole('link', { name: /skip to pad editor/i });
    expect(skipLink).toHaveAttribute('href', '#pad-editor');

    const sidebarToggle = screen.getByRole('button', { name: /subpages/i });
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
});
