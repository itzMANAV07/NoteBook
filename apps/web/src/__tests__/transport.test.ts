import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FetchPadSyncTransport,
  TransportTransientError,
  fetchSubpages,
  postAbuseReport,
} from '../sync/transport.js';

describe('FetchPadSyncTransport', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('fetches and validates pad reads, throwing TransportTransientError on network/5xx failures', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ changed: true, body: 'hi', version: 1, lastUpdate: 50 }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ changed: false, version: 1, lastUpdate: 50 }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response('oops', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    globalThis.fetch = fetchMock;
    const transport = new FetchPadSyncTransport();

    expect(await transport.getPad('team/a')).toEqual({
      changed: true,
      body: 'hi',
      version: 1,
      lastUpdate: 50,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/pads/team/a', {
      method: 'GET',
      headers: { accept: 'application/json' },
    });

    expect(await transport.getPad('team/a', 50)).toEqual({
      changed: false,
      version: 1,
      lastUpdate: 50,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/pads/team/a?lastUpdate=50', {
      method: 'GET',
      headers: { accept: 'application/json' },
    });

    await expect(transport.getPad('team/a')).rejects.toBeInstanceOf(TransportTransientError);
    await expect(transport.getPad('team/a')).rejects.toBeInstanceOf(TransportTransientError);
  });

  it('handles 200 saved, 409 conflict, 413 client_error, keepalive flag, and 5xx transient throws on savePad', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: 'saved', deleted: false, version: 2, lastUpdate: 99 }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'conflict',
            currentBody: 'remote',
            currentVersion: 3,
            lastUpdate: 120,
          }),
          { status: 409 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Too big' } }), {
          status: 413,
        }),
      )
      .mockResolvedValueOnce(new Response('err', { status: 502 }))
      .mockRejectedValueOnce(new TypeError('offline'));

    globalThis.fetch = fetchMock;
    const transport = new FetchPadSyncTransport();

    expect(await transport.savePad('a', 'text', 1, { keepalive: true })).toEqual({
      kind: 'saved',
      deleted: false,
      version: 2,
      lastUpdate: 99,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/pads/a', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ body: 'text', baseVersion: 1 }),
      keepalive: true,
    });

    expect(await transport.savePad('a', 'text', 1)).toEqual({
      kind: 'conflict',
      currentBody: 'remote',
      currentVersion: 3,
      lastUpdate: 120,
    });

    expect(await transport.savePad('a', 'huge', 1)).toEqual({
      kind: 'client_error',
      statusCode: 413,
      message: 'Too big',
    });

    await expect(transport.savePad('a', 'x', 1)).rejects.toBeInstanceOf(TransportTransientError);
    await expect(transport.savePad('a', 'x', 1)).rejects.toBeInstanceOf(TransportTransientError);
  });

  it('rejects malformed payloads and formats non-5xx error responses on getPad and savePad', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'BAD_PATH', message: 'Invalid pad path' } }), {
          status: 400,
        }),
      )
      .mockResolvedValueOnce(new Response('not-json', { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ unexpected: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ invalid: true }), { status: 409 }))
      .mockResolvedValueOnce(new Response('plain failure', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'weird' }), { status: 200 }));

    globalThis.fetch = fetchMock;
    const transport = new FetchPadSyncTransport();

    await expect(transport.getPad('bad')).rejects.toThrow('Invalid pad path');
    await expect(transport.getPad('missing')).rejects.toThrow('Failed to load pad.');
    await expect(transport.getPad('bad-shape')).rejects.toThrow(
      'Unexpected response shape from pad read endpoint.',
    );

    await expect(transport.savePad('a', 'text', 1)).rejects.toThrow(
      'Unexpected 409 conflict payload.',
    );
    expect(await transport.savePad('a', 'text', 1)).toEqual({
      kind: 'client_error',
      statusCode: 400,
      message: 'Save rejected (400).',
    });
    await expect(transport.savePad('a', 'text', 1)).rejects.toThrow(
      'Unexpected save response payload.',
    );
  });

  it('fetches and validates direct subpages via fetchSubpages', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ subpages: ['team/a', 'team/b_1'] }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response('oops', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ subpages: ['BAD PATH!'] }), { status: 200 }),
      );

    globalThis.fetch = fetchMock;
    const controller = new AbortController();

    expect(await fetchSubpages('team', controller.signal)).toEqual(['team/a', 'team/b_1']);
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/subpages/team', {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });

    await expect(fetchSubpages('team')).rejects.toThrow('Failed to load subpages.');
    await expect(fetchSubpages('team')).rejects.toThrow(
      'Unexpected response from subpages endpoint.',
    );
  });

  it('submits abuse reports cleanly via postAbuseReport and parses error/rate-limit payloads', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: '99', status: 'received', createdAt: '2026-12-15T20:00:00.000Z' }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Slow down' } }),
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ bad: true }), { status: 201 }));

    globalThis.fetch = fetchMock;

    expect(
      await postAbuseReport({ padPath: 'team/bad', reason: 'spam', details: 'bot links' }),
    ).toEqual({
      id: '99',
      status: 'received',
      createdAt: '2026-12-15T20:00:00.000Z',
    });

    await expect(
      postAbuseReport({ padPath: 'team/bad', reason: 'spam', details: '' }),
    ).rejects.toThrow('Slow down');

    await expect(
      postAbuseReport({ padPath: 'team/bad', reason: 'spam', details: '' }),
    ).rejects.toThrow('Unexpected response from abuse report endpoint.');
  });
});
