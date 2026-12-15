import { useEffect, useState, type SubmitEvent } from 'react';
import { AbuseReportReasonSchema, normalizePath, type AbuseReportReason } from '@notebook/shared';
import {
  fetchSubpages,
  postAbuseReport,
  type AbuseReportSubmitter,
  type SubpageLoader,
} from '../sync/transport.js';

export interface SubpagesSidebarProps {
  readonly currentPath: string;
  readonly isOpen: boolean;
  readonly onNavigate: (pathname: string) => void;
  readonly loadSubpages?: SubpageLoader;
  readonly submitAbuseReport?: AbuseReportSubmitter;
}

export function SubpagesSidebar({
  currentPath,
  isOpen,
  onNavigate,
  loadSubpages,
  submitAbuseReport,
}: SubpagesSidebarProps) {
  const [subpageName, setSubpageName] = useState('');
  const [subpageError, setSubpageError] = useState<string | null>(null);
  const [subpages, setSubpages] = useState<readonly string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [reportReason, setReportReason] = useState<AbuseReportReason>('illegal_content');
  const [reportDetails, setReportDetails] = useState('');
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const loader = loadSubpages ?? fetchSubpages;
  const reporter = submitAbuseReport ?? postAbuseReport;

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadFailed(false);

    loader(currentPath, controller.signal)
      .then((items) => {
        if (cancelled || controller.signal.aborted) {
          return;
        }
        setSubpages(items);
        setIsLoading(false);
      })
      .catch(() => {
        if (cancelled || controller.signal.aborted) {
          return;
        }
        setLoadFailed(true);
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentPath, loader, refreshTick]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setRefreshTick((prev) => prev + 1);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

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

  async function handleAbuseSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setReportError(null);
    setReportStatus(null);
    setIsSubmittingReport(true);
    try {
      const receipt = await reporter({
        padPath: currentPath,
        reason: reportReason,
        details: reportDetails.trim(),
      });
      setReportDetails('');
      setReportStatus(`Abuse report received (ref #${receipt.id}).`);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : 'Could not submit report.');
    } finally {
      setIsSubmittingReport(false);
    }
  }

  const leafSlug = currentPath.slice(currentPath.lastIndexOf('/') + 1);

  return (
    <aside id="subpages-sidebar" className="sidebar" aria-label="Subpages" hidden={!isOpen}>
      <section>
        <div className="sidebar-header">
          <h2>Subpages</h2>
          <button
            type="button"
            className="btn btn-compact"
            aria-label="Refresh subpages"
            onClick={() => {
              setRefreshTick((prev) => prev + 1);
            }}
          >
            Refresh
          </button>
        </div>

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

        {loadFailed ? (
          <p className="sidebar-muted sidebar-note" role="status">
            Could not load subpages. Use Refresh to try again.
          </p>
        ) : isLoading ? (
          <p className="sidebar-muted sidebar-note">Loading subpages…</p>
        ) : subpages.length === 0 ? (
          <p className="sidebar-muted sidebar-note">No subpages yet.</p>
        ) : (
          <nav aria-label="Direct subpages">
            <ul className="subpages-list">
              {subpages.map((childPath) => {
                const label = childPath.startsWith(`${currentPath}/`)
                  ? childPath.slice(currentPath.length + 1)
                  : childPath;
                return (
                  <li key={childPath}>
                    <a
                      className="subpage-link"
                      href={`/${childPath}`}
                      onClick={(event) => {
                        if (
                          event.button === 0 &&
                          !event.metaKey &&
                          !event.ctrlKey &&
                          !event.shiftKey &&
                          !event.altKey
                        ) {
                          event.preventDefault();
                          onNavigate(`/${childPath}`);
                        }
                      }}
                    >
                      {label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </section>

      <section>
        <h2>Exports</h2>
        <div className="export-actions">
          <a
            className="btn export-link"
            href={`/raw/${currentPath}.txt`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Raw text (.txt)
          </a>
          <a
            className="btn export-link"
            href={`/export/${currentPath}.zip`}
            download={`${leafSlug}.zip`}
          >
            Download ZIP
          </a>
        </div>
      </section>

      <details className="abuse-details">
        <summary className="abuse-summary">Report abuse</summary>
        <form
          className="form-stack sidebar-note"
          onSubmit={(event) => {
            void handleAbuseSubmit(event);
          }}
        >
          <label htmlFor="abuse-reason-select">Reason</label>
          <select
            id="abuse-reason-select"
            className="text-input"
            value={reportReason}
            onChange={(event) => {
              const parsed = AbuseReportReasonSchema.safeParse(event.target.value);
              if (parsed.success) {
                setReportReason(parsed.data);
              }
            }}
          >
            <option value="illegal_content">Illegal content</option>
            <option value="malware_phishing">Malware or phishing</option>
            <option value="harassment_doxxing">Harassment or doxxing</option>
            <option value="copyright">Copyright infringement</option>
            <option value="spam">Spam</option>
            <option value="other">Other</option>
          </select>

          <label htmlFor="abuse-details-input">Details (optional)</label>
          <textarea
            id="abuse-details-input"
            className="text-input textarea-input"
            maxLength={1000}
            value={reportDetails}
            onChange={(event) => {
              setReportDetails(event.target.value);
            }}
            placeholder="Briefly describe the issue"
          />

          <button className="btn" type="submit" disabled={isSubmittingReport}>
            {isSubmittingReport ? 'Submitting…' : 'Submit report'}
          </button>

          {reportStatus !== null ? (
            <p className="sidebar-muted" role="status">
              {reportStatus}
            </p>
          ) : null}
          {reportError !== null ? (
            <p className="sidebar-muted" role="alert">
              {reportError}
            </p>
          ) : null}
        </form>
      </details>
    </aside>
  );
}
