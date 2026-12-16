import { useEffect } from 'react';
import { CodeEntry } from './CodeEntry.js';
import { FakeNotFound } from './FakeNotFound.js';
import type { GateView } from './gate-state.js';
import './gate.css';

export interface GatePageProps {
  readonly view: GateView;
  readonly error: string | null;
  readonly onContinue: () => void;
  readonly onEscape: () => void;
  readonly onSubmitCode: (rawCode: string) => void;
}

export function GatePage({ view, error, onContinue, onEscape, onSubmitCode }: GatePageProps) {
  useEffect(() => {
    document.title = '404 Not Found';
  }, []);

  return (
    <main className="gate-screen" data-gate-view={view}>
      <div key={view} className="gate-fade">
        {view === 'notfound' ? (
          <FakeNotFound onContinue={onContinue} />
        ) : (
          <CodeEntry error={error} onSubmit={onSubmitCode} onEscape={onEscape} />
        )}
      </div>
    </main>
  );
}
