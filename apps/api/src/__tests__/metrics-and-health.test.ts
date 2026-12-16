import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { MetricsRegistry } from '../services/metrics.js';

describe('MetricsRegistry, Prometheus /api/metrics, and /api/health readiness', () => {
  it('renders Prometheus counters cleanly and restricts /api/metrics when METRICS_TOKEN is set', async () => {
    const metrics = new MetricsRegistry();
    metrics.recordHttpRequest('GET', 200);
    metrics.recordPadSave();
    metrics.recordPadConflict();
    metrics.recordRateLimitBlock('zip');
    metrics.recordAbuseReport();
    metrics.recordCoalescedBuffered();
    metrics.recordCoalescedFlush(2);
    metrics.recordCoalescedFlushError();
    metrics.recordError();

    const text = metrics.renderPrometheus();
    expect(text).toContain('notebook_http_requests_total{method="GET",status_class="2xx"} 1');
    expect(text).toContain('notebook_pad_saves_total 1');
    expect(text).toContain('notebook_pad_conflicts_total 1');
    expect(text).toContain('notebook_rate_limit_blocks_total{bucket="zip"} 1');
    expect(text).toContain('notebook_abuse_reports_total 1');
    expect(text).toContain('notebook_coalesced_buffered_total 1');
    expect(text).toContain('notebook_coalesced_flushes_total 2');
    expect(text).toContain('notebook_coalesced_flush_errors_total 1');
    expect(text).toContain('notebook_errors_total 1');

    const app = await buildApp({
      padRepo: {
        getPad: () => Promise.resolve({ changed: true, body: '', version: 0, lastUpdate: 0 }),
        savePad: () =>
          Promise.resolve({ status: 'saved', deleted: false, version: 1, lastUpdate: 1 }),
        listSubpages: () => Promise.resolve([]),
        listSubtree: () => Promise.resolve([]),
      },
      metrics,
      metricsToken: 'secret-scrape-token',
      readinessCheck: vi
        .fn<() => Promise<boolean>>()
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false),
    });

    const denied = await app.inject({ method: 'GET', url: '/api/metrics' });
    expect(denied.statusCode).toBe(401);

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/metrics',
      headers: { authorization: 'Bearer secret-scrape-token' },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['content-type']).toContain('text/plain');
    expect(allowed.body).toContain('notebook_pad_saves_total 1');

    const healthy = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthy.statusCode).toBe(200);
    expect(healthy.json()).toEqual({ ok: true });

    const degraded = await app.inject({ method: 'GET', url: '/api/health' });
    expect(degraded.statusCode).toBe(503);
    expect(degraded.json()).toEqual({ ok: false });

    const configRes = await app.inject({ method: 'GET', url: '/api/config' });
    expect(configRes.statusCode).toBe(200);
    expect(configRes.headers['cache-control']).toBe('no-store');
    expect(configRes.json()).toEqual({
      gateMode: 'first-visit',
      gateDeeplink: 'ask',
      gateRelockMinutes: 0,
    });

    await app.close();
  });
});
