import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SyncStatus } from '@notebook/shared';
import { SaveStatusBadge } from '../components/SaveStatusBadge.js';

describe('SaveStatusBadge', () => {
  it('renders accessible non-color text labels for every SyncStatus state', () => {
    const cases: readonly { readonly status: SyncStatus; readonly expectedText: RegExp }[] = [
      { status: 'empty', expectedText: /empty pad/i },
      { status: 'ready', expectedText: /local shell/i },
      { status: 'saving', expectedText: /saving/i },
      { status: 'saved', expectedText: /saved/i },
      { status: 'conflict', expectedText: /conflict/i },
      { status: 'error', expectedText: /save error/i },
      { status: 'offline', expectedText: /offline/i },
    ];

    for (const testCase of cases) {
      const { unmount } = render(<SaveStatusBadge status={testCase.status} />);
      const badge = screen.getByRole('status');
      expect(badge).toHaveAttribute('aria-live', 'polite');
      expect(badge).toHaveAttribute('data-status', testCase.status);
      expect(badge).toHaveTextContent(testCase.expectedText);
      unmount();
    }
  });
});
