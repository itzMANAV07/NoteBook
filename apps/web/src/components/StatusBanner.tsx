import { useState } from 'react';
import type { SyncConflictInfo, SyncStatus } from '@notebook/shared';

export interface StatusBannerProps {
  readonly status: SyncStatus;
  readonly statusMessage: string | null;
  readonly conflict: SyncConflictInfo | null;
  readonly onKeepLocal: () => void;
  readonly onAcceptServer: () => void;
  readonly onCopyDraft: () => void;
  readonly onRetryNow: () => void;
}

export function StatusBanner({
  status,
  statusMessage,
  conflict,
  onKeepLocal,
  onAcceptServer,
  onCopyDraft,
  onRetryNow,
}: StatusBannerProps) {
  const [copied, setCopied] = useState(false);

  if (conflict !== null) {
    return (
      <section className="status-banner" data-variant="conflict" aria-label="Sync conflict">
        <div className="banner-copy">
          <strong>Sync conflict (server v{conflict.serverVersion}):</strong> Another session updated
          this pad. Your unsaved draft below has been preserved.
        </div>
        <div className="banner-actions">
          <button type="button" className="btn btn-primary" onClick={onKeepLocal}>
            Keep mine
          </button>
          <button type="button" className="btn" onClick={onAcceptServer}>
            Use server version
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onCopyDraft();
              setCopied(true);
            }}
          >
            {copied ? 'Draft copied' : 'Copy my draft'}
          </button>
        </div>
        <details className="conflict-details">
          <summary>View server text</summary>
          <pre className="conflict-preview">
            {conflict.serverBody === '' ? '(Empty on server)' : conflict.serverBody}
          </pre>
        </details>
      </section>
    );
  }

  if (status === 'offline') {
    return (
      <div className="status-banner" data-variant="offline" role="alert">
        <div className="banner-copy">
          <strong>Offline:</strong> {statusMessage ?? 'Unable to reach server.'} Your edits remain
          preserved and will retry automatically.
        </div>
        <div className="banner-actions">
          <button type="button" className="btn" onClick={onRetryNow}>
            Retry now
          </button>
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="status-banner" data-variant="error" role="alert">
        <div className="banner-copy">
          <strong>Save error:</strong> {statusMessage ?? 'Could not save changes.'} Your text is
          preserved below.
        </div>
        <div className="banner-actions">
          <button type="button" className="btn" onClick={onRetryNow}>
            Retry now
          </button>
        </div>
      </div>
    );
  }

  return null;
}
