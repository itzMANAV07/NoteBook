import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GatePage } from '../gate/GatePage.js';

describe('GatePage', () => {
  beforeEach(() => {
    document.title = 'Initial Title';
  });

  it('renders fake 404 screen, sets title to 404 Not Found, and invokes onContinue', () => {
    const onContinue = vi.fn<() => void>();

    render(
      <GatePage
        view="notfound"
        error={null}
        onContinue={onContinue}
        onEscape={() => undefined}
        onSubmitCode={() => undefined}
      />,
    );

    expect(document.title).toBe('404 Not Found');
    expect(screen.getByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    expect(screen.getByText('This page could not be found.')).toBeInTheDocument();

    const continueButton = screen.getByRole('button', { name: 'continue' });
    expect(continueButton).toHaveClass('gate-continue');
    fireEvent.click(continueButton);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('renders auto-focused code entry with visually-hidden Pad code label, Escape, and aria-live error', () => {
    const onEscape = vi.fn<() => void>();
    const onSubmitCode = vi.fn<(rawCode: string) => void>();

    const { rerender } = render(
      <GatePage
        view="entry"
        error={null}
        onContinue={() => undefined}
        onEscape={onEscape}
        onSubmitCode={onSubmitCode}
      />,
    );

    expect(document.title).toBe('404 Not Found');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();

    const input = screen.getByLabelText('Pad code');
    expect(input).toHaveFocus();
    expect(input).toHaveClass('gate-input');

    const form = input.closest('form');
    if (form === null) {
      throw new Error('Expected entry form element');
    }

    fireEvent.change(input, { target: { value: 'my-pad' } });
    fireEvent.submit(form);
    expect(onSubmitCode).toHaveBeenCalledWith('my-pad');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);

    rerender(
      <GatePage
        view="entry"
        error="Invalid code"
        onContinue={() => undefined}
        onEscape={onEscape}
        onSubmitCode={onSubmitCode}
      />,
    );

    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toHaveAttribute('aria-live', 'polite');
    expect(statusRegion).toHaveTextContent('Invalid code');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});
