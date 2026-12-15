import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SubpagesSidebar } from '../components/SubpagesSidebar.js';
import type { AbuseReportSubmitter } from '../sync/transport.js';

describe('SubpagesSidebar', () => {
  it('loads and renders direct subpages cleanly as links, handles empty & refresh, and provides raw/ZIP exports', async () => {
    const loadSubpages = vi
      .fn<(path: string, signal?: AbortSignal) => Promise<readonly string[]>>()
      .mockResolvedValueOnce(['team_1/backend', 'team_1/sprint_1'])
      .mockResolvedValueOnce([]);
    const onNavigate = vi.fn();

    render(
      <SubpagesSidebar
        currentPath="team_1"
        isOpen={true}
        onNavigate={onNavigate}
        loadSubpages={loadSubpages}
      />,
    );

    expect(loadSubpages).toHaveBeenCalledWith('team_1', expect.any(AbortSignal));

    const backendLink = await screen.findByRole('link', { name: 'backend' });
    const sprintLink = screen.getByRole('link', { name: 'sprint_1' });
    expect(backendLink).toHaveAttribute('href', '/team_1/backend');
    expect(sprintLink).toHaveAttribute('href', '/team_1/sprint_1');

    // Left click performs SPA navigation
    fireEvent.click(backendLink);
    expect(onNavigate).toHaveBeenCalledWith('/team_1/backend');

    // Ctrl-click leaves browser default new-tab navigation intact
    onNavigate.mockClear();
    fireEvent.click(sprintLink, { ctrlKey: true });
    expect(onNavigate).not.toHaveBeenCalled();

    // Exports links match exact /raw/{path}.txt and /export/{path}.zip endpoints
    const rawLink = screen.getByRole('link', { name: /raw text/i });
    expect(rawLink).toHaveAttribute('href', '/raw/team_1.txt');
    expect(rawLink).toHaveAttribute('target', '_blank');

    const zipLink = screen.getByRole('link', { name: /download zip/i });
    expect(zipLink).toHaveAttribute('href', '/export/team_1.zip');
    expect(zipLink).toHaveAttribute('download', 'team_1.zip');

    // Clicking Refresh reloads direct children
    fireEvent.click(screen.getByRole('button', { name: /refresh subpages/i }));
    await screen.findByText(/no subpages yet/i);
    expect(loadSubpages).toHaveBeenCalledTimes(2);
  });

  it('displays non-intrusive status message when loading subpages fails cleanly and refreshes on visibility', async () => {
    const loadSubpages = vi
      .fn<(path: string, signal?: AbortSignal) => Promise<readonly string[]>>()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(['project/recovered']);

    render(
      <SubpagesSidebar
        currentPath="project"
        isOpen={true}
        onNavigate={vi.fn()}
        loadSubpages={loadSubpages}
      />,
    );

    const statusMsg = await screen.findByText(/could not load subpages/i);
    expect(statusMsg).toHaveAttribute('role', 'status');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(await screen.findByRole('link', { name: 'recovered' })).toBeInTheDocument();
  });

  it('submits abuse reports cleanly and renders validation/rate-limit alerts on rejection', async () => {
    const submitAbuseReport = vi
      .fn<AbuseReportSubmitter>()
      .mockResolvedValueOnce({
        id: '7',
        status: 'received' as const,
        createdAt: '2026-12-15T20:00:00.000Z',
      })
      .mockRejectedValueOnce(new Error('Too many requests — please wait a moment and retry.'));

    render(
      <SubpagesSidebar
        currentPath="team_1/notes"
        isOpen={true}
        onNavigate={vi.fn()}
        loadSubpages={() => Promise.resolve([])}
        submitAbuseReport={submitAbuseReport}
      />,
    );

    fireEvent.click(screen.getByText('Report abuse'));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'malware_phishing' } });
    fireEvent.change(screen.getByLabelText(/details/i), { target: { value: 'Phishing link' } });
    fireEvent.click(screen.getByRole('button', { name: /submit report/i }));

    expect(await screen.findByText(/Abuse report received \(ref #7\)/i)).toBeInTheDocument();
    expect(submitAbuseReport).toHaveBeenCalledWith({
      padPath: 'team_1/notes',
      reason: 'malware_phishing',
      details: 'Phishing link',
    });

    fireEvent.click(screen.getByRole('button', { name: /submit report/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Too many requests/i);
  });
});
