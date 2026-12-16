import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, type Clock } from '@notebook/shared';
import type { WorkerEnv } from '../d1-types.js';
import { toSafeDownloadFilename, toSafeZipEntryName } from '../export.js';
import { handleWorkerRequest } from '../worker.js';
import { FakeD1Database } from './fake-d1.js';

function createTestEnv(): { db: FakeD1Database; env: WorkerEnv; clock: Clock } {
  const db = new FakeD1Database();
  let now = 20_000;
  const clock: Clock = {
    nowMs: () => {
      now += 10;
      return now;
    },
    nowDate: () => new Date(now),
  };

  const env: WorkerEnv = {
    DB: db,
    ABUSE_IP_SALT: 'test-salt',
    ASSETS: {
      fetch: (input) => {
        const reqUrl = typeof input === 'string' ? input : input.url;
        const { pathname } = new URL(reqUrl);
        if (pathname.startsWith('/assets/')) {
          return Promise.resolve(
            new Response('console.log("asset");', {
              status: 200,
              headers: {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'public, max-age=31536000, immutable',
              },
            }),
          );
        }
        return Promise.resolve(
          new Response('<!doctype html><html lang="en"><body>SPA</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
        );
      },
    },
  };

  return { db, env, clock };
}

describe('Cloudflare Worker handleWorkerRequest', () => {
  it('serves health, readiness 503, robots.txt, and SPA assets with strict security headers', async () => {
    const { db, env, clock } = createTestEnv();

    const healthOk = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/health'),
      env,
      clock,
    );
    expect(healthOk.status).toBe(200);
    expect(await healthOk.json()).toEqual({ ok: true });
    expect(healthOk.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthOk.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(healthOk.headers.get('referrer-policy')).toBe('no-referrer');
    expect(healthOk.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(healthOk.headers.get('content-security-policy')).not.toContain('unsafe-inline');

    const robots = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/robots.txt'),
      env,
      clock,
    );
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain('Disallow: /');

    const spa = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/team/notes'),
      env,
      clock,
    );
    expect(spa.status).toBe(200);
    expect(spa.headers.get('content-type')).toContain('text/html');
    expect(spa.headers.get('cache-control')).toBe('no-cache');
    expect(spa.headers.get('content-security-policy')).toContain("script-src 'self'");

    const defaultCfgRes = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/config'),
      env,
      clock,
    );
    expect(defaultCfgRes.status).toBe(200);
    expect(defaultCfgRes.headers.get('cache-control')).toBe('no-store');
    expect(await defaultCfgRes.json()).toEqual({
      gateMode: 'first-visit',
      gateDeeplink: 'ask',
      gateRelockMinutes: 0,
    });

    const customCfgRes = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/config'),
      {
        ...env,
        GATE_MODE: 'off',
        GATE_DEEPLINK: 'pass',
        GATE_RELOCK_MINUTES: '10',
      },
      clock,
    );
    expect(customCfgRes.status).toBe(200);
    expect(await customCfgRes.json()).toEqual({
      gateMode: 'off',
      gateDeeplink: 'pass',
      gateRelockMinutes: 10,
    });

    const hashedAsset = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/assets/index-abc.js'),
      env,
      clock,
    );
    expect(hashedAsset.status).toBe(200);
    expect(hashedAsset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');

    const missingApi = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/unknown'),
      env,
      clock,
    );
    expect(missingApi.status).toBe(404);

    db.failAllQueries = true;
    const healthDown = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/health'),
      env,
      clock,
    );
    expect(healthDown.status).toBe(503);
    expect(await healthDown.json()).toEqual({ ok: false });
  });

  it('handles pad CRUD, 409 conflict, subpages, raw .txt sandbox CSP, and Zip-Slip-safe ZIP export', async () => {
    const { env, clock } = createTestEnv();

    const saveRoot = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/Team//Docs/', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
        body: JSON.stringify({ body: 'Root <script>alert(1)</script>', baseVersion: 0 }),
      }),
      env,
      clock,
    );
    expect(saveRoot.status).toBe(200);
    expect(await saveRoot.json()).toMatchObject({ status: 'saved', version: 1, deleted: false });

    const saveChild = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/team/docs/child', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
        body: JSON.stringify({ body: 'Child content', baseVersion: 0 }),
      }),
      env,
      clock,
    );
    expect(saveChild.status).toBe(200);

    const saveOther = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/team/docs_other', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
        body: JSON.stringify({ body: 'Should not leak', baseVersion: 0 }),
      }),
      env,
      clock,
    );
    expect(saveOther.status).toBe(200);

    const conflict = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/team/docs', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
        body: JSON.stringify({ body: 'Stale write', baseVersion: 0 }),
      }),
      env,
      clock,
    );
    expect(conflict.status).toBe(409);

    const readPad = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/team/docs'),
      env,
      clock,
    );
    expect(readPad.status).toBe(200);
    expect(await readPad.json()).toMatchObject({
      changed: true,
      body: 'Root <script>alert(1)</script>',
      version: 1,
    });

    const subpages = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/subpages/team/docs'),
      env,
      clock,
    );
    expect(subpages.status).toBe(200);
    expect(await subpages.json()).toEqual({ subpages: ['team/docs/child'] });

    const rawRes = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/raw/team/docs.txt'),
      env,
      clock,
    );
    expect(rawRes.status).toBe(200);
    expect(rawRes.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(rawRes.headers.get('content-security-policy')).toContain('sandbox');
    expect(await rawRes.text()).toBe('Root <script>alert(1)</script>');

    const zipRes = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/export/team/docs.zip', {
        headers: { 'cf-connecting-ip': '198.51.100.7' },
      }),
      env,
      clock,
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('content-type')).toBe('application/zip');
    expect(zipRes.headers.get('content-disposition')).toBe('attachment; filename="docs.zip"');

    const extracted = unzipSync(new Uint8Array(await zipRes.arrayBuffer()));
    const files = Object.fromEntries(
      Object.entries(extracted).map(([name, bytes]) => [name, strFromU8(bytes)]),
    );
    expect(files).toEqual({
      'docs.txt': 'Root <script>alert(1)</script>',
      'docs/child.txt': 'Child content',
    });
  });

  it('enforces payload size limits, rate limits (429), abuse reports, and Zip-Slip validation', async () => {
    const { env, clock } = createTestEnv();

    const oversized = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/big', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: 'a'.repeat(MAX_BODY_BYTES + 1), baseVersion: 0 }),
      }),
      env,
      clock,
    );
    expect(oversized.status).toBe(413);

    for (let i = 0; i < 5; i += 1) {
      const reportRes = await handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/abuse-reports', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.42' },
          body: JSON.stringify({ padPath: 'spam', reason: 'spam', details: 'note' }),
        }),
        env,
        clock,
      );
      expect(reportRes.status).toBe(201);
    }

    const blockedReport = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/abuse-reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.42' },
        body: JSON.stringify({ padPath: 'spam', reason: 'spam' }),
      }),
      env,
      clock,
    );
    expect(blockedReport.status).toBe(429);
    expect(blockedReport.headers.get('retry-after')).toBeTruthy();

    expect(() => toSafeDownloadFilename('../bad', 'zip')).toThrow(/Unsafe/);
    expect(() => toSafeZipEntryName('../evil', 'team')).toThrow(/escapes/);
    expect(() => toSafeZipEntryName('team/..\\evil', 'team')).toThrow(/Forbidden/);
  });

  it('handles conditional reads, malformed requests, streaming body limits, write/zip 429, and D1 500 fallback', async () => {
    const { db, env, clock } = createTestEnv();

    await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.50, 10.0.0.1' },
        body: JSON.stringify({ body: 'alpha', baseVersion: 0 }),
      }),
      env,
      clock,
    );

    const firstGet = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond'),
      env,
      clock,
    );
    const firstJson = (await firstGet.json()) as { lastUpdate: number; version: number };

    const unchanged = await handleWorkerRequest(
      new Request(
        `https://notebook.example.workers.dev/api/pads/cond?lastUpdate=${String(firstJson.lastUpdate)}`,
      ),
      env,
      clock,
    );
    expect(unchanged.status).toBe(200);
    expect(await unchanged.json()).toMatchObject({ changed: false, version: 1 });

    const deleted = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: '', baseVersion: 1 }),
      }),
      env,
      clock,
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toMatchObject({ deleted: true, version: 0 });

    const invalidCases = await Promise.all([
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/pads/cond?lastUpdate=-1'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/pads/%E0%A4%A'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/pads/bad!path'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/subpages/%E0%A4%A'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/subpages/bad!path'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/raw/noext'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/raw/%E0%A4%A.txt'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/raw/bad!path.txt'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/export/noext'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/export/%E0%A4%A.zip'),
        env,
        clock,
      ),
      handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/export/bad!path.zip'),
        env,
        clock,
      ),
    ]);
    for (const res of invalidCases) {
      expect([400, 404]).toContain(res.status);
    }

    const noBody = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond', { method: 'POST' }),
      env,
      clock,
    );
    expect(noBody.status).toBe(400);

    const declaredTooBig = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond', {
        method: 'POST',
        headers: { 'content-length': '600000', 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
      clock,
    );
    expect(declaredTooBig.status).toBe(413);

    const badJson = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{invalid',
      }),
      env,
      clock,
    );
    expect(badJson.status).toBe(400);

    const badSchema = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ wrong: true }),
      }),
      env,
      clock,
    );
    expect(badSchema.status).toBe(400);

    const badAbuse = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/abuse-reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ padPath: 'cond', reason: 'invalid_reason' }),
      }),
      env,
      clock,
    );
    expect(badAbuse.status).toBe(400);

    for (let i = 0; i < 60; i += 1) {
      await handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/api/pads/burst', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.99' },
          body: JSON.stringify({ body: '', baseVersion: 0 }),
        }),
        env,
        clock,
      );
    }
    const writeLimited = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/burst', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.99' },
        body: JSON.stringify({ body: '', baseVersion: 0 }),
      }),
      env,
      clock,
    );
    expect(writeLimited.status).toBe(429);

    for (let i = 0; i < 10; i += 1) {
      await handleWorkerRequest(
        new Request('https://notebook.example.workers.dev/export/burst.zip', {
          headers: { 'cf-connecting-ip': '198.51.100.99' },
        }),
        env,
        clock,
      );
    }
    const zipLimited = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/export/burst.zip', {
        headers: { 'cf-connecting-ip': '198.51.100.99' },
      }),
      env,
      clock,
    );
    expect(zipLimited.status).toBe(429);

    db.failAllQueries = true;
    const crashed = await handleWorkerRequest(
      new Request('https://notebook.example.workers.dev/api/pads/cond'),
      env,
      clock,
    );
    expect(crashed.status).toBe(500);
    expect(await crashed.json()).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
  });
});
