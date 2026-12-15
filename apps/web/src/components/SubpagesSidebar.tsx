import { useState, type SubmitEvent } from 'react';
import { normalizePath } from '@notebook/shared';

export interface SubpagesSidebarProps {
  readonly currentPath: string;
  readonly isOpen: boolean;
  readonly onNavigate: (pathname: string) => void;
}

export function SubpagesSidebar({ currentPath, isOpen, onNavigate }: SubpagesSidebarProps) {
  const [subpageName, setSubpageName] = useState('');
  const [subpageError, setSubpageError] = useState<string | null>(null);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = `${currentPath}/${subpageName}`;
    const normalized = normalizePath(candidate);
    if (!normalized.ok) {
      setSubpageError(normalized.error.message);
      return;
    }
    setSubpageError(null);
    setSubpageName('');
    onNavigate(`/${normalized.value.path}`);
  }

  return (
    <aside id="subpages-sidebar" className="sidebar" aria-label="Subpages" hidden={!isOpen}>
      <section>
        <h2>Subpages</h2>
        <form className="form-stack" onSubmit={handleSubmit}>
          <label htmlFor="new-subpage-input">New subpage name</label>
          <input
            id="new-subpage-input"
            className="text-input"
            type="text"
            value={subpageName}
            onChange={(event) => {
              setSubpageName(event.target.value);
            }}
            placeholder="e.g. notes"
          />
          <button className="btn btn-primary" type="submit">
            Open subpage
          </button>
          {subpageError !== null ? (
            <p className="sidebar-muted" role="alert">
              {subpageError}
            </p>
          ) : null}
        </form>
        <p className="sidebar-muted" style={{ marginTop: '0.75rem' }}>
          Subpage listing loads from PostgreSQL in M4.
        </p>
      </section>

      <section>
        <h2>Exports (M4)</h2>
        <p className="sidebar-muted">
          Raw text (<code>/raw/{currentPath}.txt</code>) and ZIP tree (
          <code>/export/{currentPath}.zip</code>) arrive in M4.
        </p>
      </section>
    </aside>
  );
}
