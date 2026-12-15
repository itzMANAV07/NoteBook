import type { SyncStatus } from '@notebook/shared';

interface StatusPresentation {
  readonly icon: string;
  readonly label: string;
}

function getStatusPresentation(status: SyncStatus): StatusPresentation {
  switch (status) {
    case 'empty':
      return { icon: '○', label: 'Empty pad' };
    case 'ready':
      return { icon: '●', label: 'Local shell' };
    case 'saving':
      return { icon: '↻', label: 'Saving...' };
    case 'saved':
      return { icon: '✓', label: 'Saved' };
    case 'conflict':
      return { icon: '!', label: 'Conflict' };
    case 'error':
      return { icon: '✕', label: 'Save error' };
    case 'offline':
      return { icon: '⚠', label: 'Offline — retrying' };
  }
}

export interface SaveStatusBadgeProps {
  readonly status: SyncStatus;
}

export function SaveStatusBadge({ status }: SaveStatusBadgeProps) {
  const { icon, label } = getStatusPresentation(status);
  return (
    <div className="status-badge" role="status" aria-live="polite" data-status={status}>
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </div>
  );
}
