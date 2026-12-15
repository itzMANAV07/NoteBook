import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Clock, PadReadResult, PadRepository, PadSaveResult } from '@notebook/shared';
import { buildApp } from '../app.js';
import { InMemoryRateLimitStore } from '../rate-limit/in-memory-rate-limit-store.js';
import { RateLimiter } from '../services/rate-limiter.js';

function createTestRepo(): PadRepository {
  const store = new Map<string, string>();
  return {
    getPad(path: string): Promise<PadReadResult> {
      return Promise.resolve({
        changed: true,
        body: store.get(path) ?? '',
        version: store.has(path) ? 1 : 0,
        lastUpdate: store.has(path) ? 100 : 0,
      });
    },
    savePad(path: string, _parent: string, body: string): Promise<PadSaveResult> {
      store.set(path, body);
      return Promise.resolve({ status: 'saved', deleted: false, version: 1, lastUpdate: 100 });
    },
    listSubpages: () => Promise.resolve([]),
    listSubtree: () =>
      Promise.resolve(Array.from(store.entries()).map(([path, body]) => ({ path, body }))),
  };
}

describe('OWASP Security Hardening Suite (M5 / Gate G2)', () => {
  it('serves /robots.txt, strict no-inline CSP, noindex, nosniff, Referrer-Policy, and conditional HSTS', async () => {
    const app = await buildApp({ padRepo: createTestRepo(), enableHsts: true });

    const robotsRes = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(robotsRes.statusCode).toBe(200);
    expect(robotsRes.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(robotsRes.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(robotsRes.body).toContain('User-agent: *');
    expect(robotsRes.body).toContain('Disallow: /');

    const padRes = await app.inject({ method: 'GET', url: '/api/pads/sec_check' });
    expect(padRes.statusCode).toBe(200);
    expect(padRes.headers['x-content-type-options']).toBe('nosniff');
    expect(padRes.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(padRes.headers['referrer-policy']).toBe('no-referrer');
    expect(padRes.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(padRes.headers['strict-transport-security']).toContain('max-age=31536000');
    const defaultCsp = String(padRes.headers['content-security-policy']);
    expect(defaultCsp).toContain("default-src 'self'");
    expect(defaultCsp).toContain("script-src 'self'");
    expect(defaultCsp).toContain("style-src 'self'");
    expect(defaultCsp).not.toContain('unsafe-inline');

    const rawRes = await app.inject({ method: 'GET', url: '/raw/sec_check.txt' });
    expect(rawRes.statusCode).toBe(200);
    expect(rawRes.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(rawRes.headers['x-content-type-options']).toBe('nosniff');
    expect(rawRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");

    await app.close();
  });

  it('enforces strict 429 rate limits on POST saves and GET /export/*.zip and honors trustProxy carefully', async () => {
    const clock: Clock = { nowMs: () => 1_700_000_000_000, nowDate: () => new Date() };
    const rateLimiter = new RateLimiter(
      new InMemoryRateLimitStore(clock),
      {
        write: { limit: 2, windowMs: 60_000 },
        zip: { limit: 1, windowMs: 60_000 },
      },
      clock,
    );

    const app = await buildApp({
      padRepo: createTestRepo(),
      rateLimiter,
      trustProxy: true,
    });

    const p1 = await app.inject({
      method: 'POST',
      url: '/api/pads/rate_test',
      headers: { 'x-forwarded-for': '198.51.100.77' },
      payload: { body: 'first', baseVersion: 0 },
    });
    expect(p1.statusCode).toBe(200);
    expect(p1.headers['x-ratelimit-limit']).toBe('2');
    expect(p1.headers['x-ratelimit-remaining']).toBe('1');

    const p2 = await app.inject({
      method: 'POST',
      url: '/api/pads/rate_test',
      headers: { 'x-forwarded-for': '198.51.100.77' },
      payload: { body: 'second', baseVersion: 0 },
    });
    expect(p2.statusCode).toBe(200);

    const p3 = await app.inject({
      method: 'POST',
      url: '/api/pads/rate_test',
      headers: { 'x-forwarded-for': '198.51.100.77' },
      payload: { body: 'third blocked', baseVersion: 0 },
    });
    expect(p3.statusCode).toBe(429);
    expect(p3.headers['retry-after']).toBeDefined();

    // Separate forwarded client IP has an independent bucket
    const pOther = await app.inject({
      method: 'POST',
      url: '/api/pads/rate_test',
      headers: { 'x-forwarded-for': '203.0.113.55' },
      payload: { body: 'other client', baseVersion: 0 },
    });
    expect(pOther.statusCode).toBe(200);

    // ZIP endpoint strictly limited
    const z1 = await app.inject({
      method: 'GET',
      url: '/export/rate_test.zip',
      headers: { 'x-forwarded-for': '198.51.100.77' },
    });
    expect(z1.statusCode).toBe(200);

    const z2 = await app.inject({
      method: 'GET',
      url: '/export/rate_test.zip',
      headers: { 'x-forwarded-for': '198.51.100.77' },
    });
    expect(z2.statusCode).toBe(429);

    await app.close();
  });

  it('ships reverse proxy config enforcing 512 KB (528k) body cap and edge security', () => {
    const nginxPath = resolve(import.meta.dirname, '../../../../deploy/nginx/notebook.conf');
    const nginxConf = readFileSync(nginxPath, 'utf8');
    expect(nginxConf).toContain('client_max_body_size 528k;');
    expect(nginxConf).toContain('Strict-Transport-Security');
    expect(nginxConf).toContain('limit_req_zone');
  });
});
