import type { PathNormalizationError } from '@notebook/shared';

export interface InvalidPathViewProps {
  readonly error: PathNormalizationError;
  readonly onNavigate: (pathname: string) => void;
}

export function InvalidPathView({ error, onNavigate }: InvalidPathViewProps) {
  return (
    <section className="card-view" aria-labelledby="invalid-path-heading">
      <h1 id="invalid-path-heading">Invalid pad path</h1>
      <p>{error.message}</p>
      <p className="sidebar-muted">
        Allowed characters: <code>a-z</code>, <code>0-9</code>, <code>-</code>, <code>_</code>, and{' '}
        <code>/</code> (max depth 10, max length 255). Reserved prefixes (<code>api</code>,{' '}
        <code>ws</code>, <code>raw</code>, <code>export</code>, <code>assets</code>,{' '}
        <code>robots.txt</code>, <code>favicon.ico</code>) cannot be used as pads.
      </p>
      <a
        href="/"
        className="inline-link"
        onClick={(event) => {
          event.preventDefault();
          onNavigate('/');
        }}
      >
        Go to home
      </a>
    </section>
  );
}
