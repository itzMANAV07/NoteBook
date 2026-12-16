import { useEffect, useRef, useState, type SyntheticEvent } from 'react';

export interface CodeEntryProps {
  readonly error: string | null;
  readonly onSubmit: (rawCode: string) => void;
  readonly onEscape: () => void;
}

export function CodeEntry({ error, onSubmit, onEscape }: CodeEntryProps) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onEscape();
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, [onEscape]);

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    onSubmit(value);
  }

  return (
    <form className="gate-entry-form" onSubmit={handleSubmit}>
      <div className="gate-entry-row">
        <label htmlFor="gate-code-input" className="gate-sr-only">
          Pad code
        </label>
        <input
          id="gate-code-input"
          ref={inputRef}
          className="gate-input"
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
          aria-invalid={error !== null}
          aria-describedby="gate-code-error"
        />
        <button type="submit" className="gate-open">
          open
        </button>
      </div>

      <p id="gate-code-error" className="gate-error" role="status" aria-live="polite">
        {error ?? ''}
      </p>
    </form>
  );
}
