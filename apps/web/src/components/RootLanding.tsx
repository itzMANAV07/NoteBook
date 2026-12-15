import { useState, type SubmitEvent } from 'react';
import { normalizePath } from '@notebook/shared';

export interface RootLandingProps {
  readonly onNavigate: (pathname: string) => void;
}

export function RootLanding({ onNavigate }: RootLandingProps) {
  const [rawPath, setRawPath] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = normalizePath(rawPath);
    if (!result.ok) {
      setErrorMessage(result.error.message);
      return;
    }
    setErrorMessage(null);
    onNavigate(`/${result.value.path}`);
  }

  return (
    <section className="card-view" aria-labelledby="root-heading">
      <h1 id="root-heading">NoteBook</h1>
      <p>
        Open or create any public pad immediately by visiting its URL path. No login, no signup, and
        privacy is by URL obscurity.
      </p>
      <form className="form-stack" onSubmit={handleSubmit}>
        <label htmlFor="root-pad-input">Pad path</label>
        <input
          id="root-pad-input"
          className="text-input"
          type="text"
          value={rawPath}
          onChange={(event) => {
            setRawPath(event.target.value);
          }}
          placeholder="e.g. team/sprint-notes"
        />
        <button className="btn btn-primary" type="submit">
          Open pad
        </button>
        {errorMessage !== null ? (
          <p className="sidebar-muted" role="alert">
            {errorMessage}
          </p>
        ) : null}
      </form>
      <p className="sidebar-muted" style={{ marginTop: '1rem' }}>
        Allowed characters: <code>a-z</code>, <code>0-9</code>, <code>-</code>, <code>_</code>, and{' '}
        <code>/</code> (max 10 folders deep, 255 characters).
      </p>
    </section>
  );
}
