import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StatusBanner } from '../components/StatusBanner.js';

describe('StatusBanner', () => {
  it('renders nothing for normal saving/saved/empty/ready states', () => {
    for (const status of ['empty', 'ready', 'saving', 'saved'] as const) {
      const { container } = render(
        <StatusBanner
          status={status}
          statusMessage={null}
          conflict={null}
          onKeepLocal={vi.fn()}
          onAcceptServer={vi.fn()}
          onCopyDraft={vi.fn()}
          onRetryNow={vi.fn()}
        />,
      );
      expect(container).toBeEmptyDOMElement();
    }
  });

  it('renders non-destructive conflict controls and escapes server body strictly as plain text', () => {
    const onKeepLocal = vi.fn();
    const onAcceptServer = vi.fn();
    const onCopyDraft = vi.fn();

    render(
      <StatusBanner
        status="conflict"
        statusMessage={null}
        conflict={{
          serverBody: '<script>alert("xss")</script>',
          serverVersion: 4,
          lastUpdate: 1700000000000,
        }}
        onKeepLocal={onKeepLocal}
        onAcceptServer={onAcceptServer}
        onCopyDraft={onCopyDraft}
        onRetryNow={vi.fn()}
      />,
    );

    const region = screen.getByRole('region', { name: /sync conflict/i });
    expect(region).toHaveTextContent(/v4/i);
    expect(region).toHaveTextContent('<script>alert("xss")</script>');

    fireEvent.click(screen.getByRole('button', { name: /keep mine/i }));
    expect(onKeepLocal).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /use server version/i }));
    expect(onAcceptServer).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /copy my draft/i }));
    expect(onCopyDraft).toHaveBeenCalledTimes(1);
  });

  it('renders offline and error recovery banners with retry trigger', () => {
    const onRetryNow = vi.fn();
    const { rerender } = render(
      <StatusBanner
        status="offline"
        statusMessage="Connection lost"
        conflict={null}
        onKeepLocal={vi.fn()}
        onAcceptServer={vi.fn()}
        onCopyDraft={vi.fn()}
        onRetryNow={onRetryNow}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/offline/i);
    fireEvent.click(screen.getByRole('button', { name: /retry now/i }));
    expect(onRetryNow).toHaveBeenCalledTimes(1);

    rerender(
      <StatusBanner
        status="error"
        statusMessage="Payload exceeds 512 KB limit."
        conflict={null}
        onKeepLocal={vi.fn()}
        onAcceptServer={vi.fn()}
        onCopyDraft={vi.fn()}
        onRetryNow={onRetryNow}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/512 KB/i);
  });

  it('uses fallback messages when statusMessage is null and shows placeholder for empty server conflict', () => {
    const { rerender } = render(
      <StatusBanner
        status="conflict"
        statusMessage={null}
        conflict={{
          serverBody: '',
          serverVersion: 2,
          lastUpdate: 1700000000100,
        }}
        onKeepLocal={vi.fn()}
        onAcceptServer={vi.fn()}
        onCopyDraft={vi.fn()}
        onRetryNow={vi.fn()}
      />,
    );

    expect(screen.getByText('(Empty on server)')).toBeInTheDocument();

    rerender(
      <StatusBanner
        status="offline"
        statusMessage={null}
        conflict={null}
        onKeepLocal={vi.fn()}
        onAcceptServer={vi.fn()}
        onCopyDraft={vi.fn()}
        onRetryNow={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Unable to reach server\./i);

    rerender(
      <StatusBanner
        status="error"
        statusMessage={null}
        conflict={null}
        onKeepLocal={vi.fn()}
        onAcceptServer={vi.fn()}
        onCopyDraft={vi.fn()}
        onRetryNow={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Could not save changes\./i);
  });
});
