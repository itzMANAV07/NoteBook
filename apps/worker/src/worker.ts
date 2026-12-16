import {
  AbuseReportResponseSchema,
  CreateAbuseReportSchema,
  GetPadQuerySchema,
  MAX_BODY_BYTES,
  SavePadBodySchema,
  getUtf8ByteLength,
  normalizePath,
  parseRuntimeGateConfig,
  type Clock,
  type RateLimitStore,
} from '@notebook/shared';
import { D1AbuseReportRepository, hashReporterIp } from './d1-abuse-report-repository.js';
import { D1PadRepository } from './d1-pad-repository.js';
import { D1RateLimitStore } from './d1-rate-limit-store.js';
import type { WorkerEnv } from './d1-types.js';
import { exportRawPad, exportZipArchive } from './export.js';

const DEFAULT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";
const SANDBOX_CSP = "default-src 'none'; sandbox;";

const MAX_SAVE_ENVELOPE_BYTES = MAX_BODY_BYTES + 16_384;
const MAX_ABUSE_BODY_BYTES = 16_384;
const DEFAULT_ABUSE_SALT = 'notebook-worker-default-salt';

const RATE_LIMITS = {
  write: { limit: 60, windowMs: 60_000 },
  zip: { limit: 10, windowMs: 60_000 },
  abuse: { limit: 5, windowMs: 300_000 },
} as const;

type RateBucket = keyof typeof RATE_LIMITS;

const textDecoder = new TextDecoder();

const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};

function applySecurityHeaders(
  headers: Headers,
  options: { readonly csp?: string; readonly cacheControl?: string } = {},
): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('Content-Security-Policy', options.csp ?? DEFAULT_CSP);
  if (options.cacheControl !== undefined) {
    headers.set('Cache-Control', options.cacheControl);
  }
}

function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  applySecurityHeaders(headers, { cacheControl: 'no-store' });
  return new Response(JSON.stringify(body), { status, headers });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return jsonResponse(status, { error: { code, message } }, extraHeaders);
}

function decodeWildcard(rawSlice: string): string | null {
  try {
    return decodeURIComponent(rawSlice);
  } catch {
    return null;
  }
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp !== null && cfIp.trim().length > 0) {
    return cfIp.trim();
  }
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded !== null) {
    const first = forwarded.split(',').at(0)?.trim();
    if (first !== undefined && first.length > 0) {
      return first;
    }
  }
  return '127.0.0.1';
}

async function enforceLimit(
  store: RateLimitStore,
  ip: string,
  bucket: RateBucket,
  nowMs: number,
): Promise<Response | null> {
  const cfg =
    bucket === 'write' ? RATE_LIMITS.write : bucket === 'zip' ? RATE_LIMITS.zip : RATE_LIMITS.abuse;
  const decision = await store.consume(`${bucket}:${ip}`, cfg.limit, cfg.windowMs);
  if (decision.allowed) {
    return null;
  }

  const retryAfterSec = Math.max(1, Math.ceil((decision.resetAtMs - nowMs) / 1000));
  return errorResponse(429, 'RATE_LIMIT_EXCEEDED', 'Too many requests. Please slow down.', {
    'Retry-After': String(retryAfterSec),
    'X-RateLimit-Limit': String(cfg.limit),
    'X-RateLimit-Remaining': String(decision.remaining),
  });
}

async function readBoundedJson(
  request: Request,
  maxBytes: number,
): Promise<
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly response: Response }
> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: errorResponse(
          413,
          'PAYLOAD_TOO_LARGE',
          `Request body exceeds ${String(maxBytes)} bytes.`,
        ),
      };
    }
  }

  if (request.body === null) {
    return {
      ok: false,
      response: errorResponse(400, 'INVALID_BODY', 'Request body is required.'),
    };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for (;;) {
    const step = await reader.read();
    if (step.done) {
      break;
    }
    totalBytes += step.value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return {
        ok: false,
        response: errorResponse(
          413,
          'PAYLOAD_TOO_LARGE',
          `Request body exceeds ${String(maxBytes)} bytes.`,
        ),
      };
    }
    chunks.push(step.value);
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const parsed: unknown = JSON.parse(textDecoder.decode(merged));
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      response: errorResponse(400, 'INVALID_JSON', 'Request body must be valid JSON.'),
    };
  }
}

function logEvent(level: 'info' | 'error', method: string, path: string, status: number): void {
  const line = JSON.stringify({ level, method, path, status });
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  clock: Clock = systemClock,
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();

  try {
    if (pathname === '/robots.txt' && method === 'GET') {
      const headers = new Headers({ 'Content-Type': 'text/plain; charset=utf-8' });
      applySecurityHeaders(headers, { cacheControl: 'no-store' });
      return new Response('User-agent: *\nDisallow: /\n', { status: 200, headers });
    }

    if (pathname === '/api/config' && method === 'GET') {
      const gateConfig = parseRuntimeGateConfig({
        GATE_MODE: env.GATE_MODE,
        GATE_DEEPLINK: env.GATE_DEEPLINK,
        GATE_RELOCK_MINUTES: env.GATE_RELOCK_MINUTES,
      });
      return jsonResponse(200, gateConfig);
    }

    if (pathname === '/api/health' && method === 'GET') {
      try {
        await env.DB.prepare('SELECT 1 AS ok').first();
        return jsonResponse(200, { ok: true });
      } catch (err) {
        console.error(JSON.stringify({ level: 'error', route: '/api/health', error: String(err) }));
        return jsonResponse(503, { ok: false });
      }
    }

    const padRepo = new D1PadRepository(env.DB, clock);
    const rateStore = new D1RateLimitStore(env.DB, clock);
    const clientIp = getClientIp(request);

    if (pathname.startsWith('/api/pads/')) {
      const wildcard = decodeWildcard(pathname.slice('/api/pads/'.length));
      if (wildcard === null) {
        return errorResponse(400, 'INVALID_PATH', 'Malformed URI encoding in pad path.');
      }

      const normalized = normalizePath(wildcard);
      if (!normalized.ok) {
        return errorResponse(400, normalized.error.code, normalized.error.message);
      }

      if (method === 'GET') {
        const parsedQuery = GetPadQuerySchema.safeParse({
          lastUpdate: url.searchParams.get('lastUpdate') ?? undefined,
        });
        if (!parsedQuery.success) {
          return errorResponse(
            400,
            'INVALID_QUERY',
            parsedQuery.error.issues.at(0)?.message ?? 'Invalid query parameters.',
          );
        }
        const pad = await padRepo.getPad(normalized.value.path, parsedQuery.data.lastUpdate);
        return jsonResponse(200, pad);
      }

      if (method === 'POST') {
        const limited = await enforceLimit(rateStore, clientIp, 'write', clock.nowMs());
        if (limited !== null) {
          return limited;
        }

        const jsonBody = await readBoundedJson(request, MAX_SAVE_ENVELOPE_BYTES);
        if (!jsonBody.ok) {
          return jsonBody.response;
        }

        const parsedBody = SavePadBodySchema.safeParse(jsonBody.data);
        if (!parsedBody.success) {
          const issue = parsedBody.error.issues.at(0);
          const msg = issue?.message ?? 'Invalid save payload.';
          const isTooLarge = msg.includes('bytes');
          return errorResponse(
            isTooLarge ? 413 : 400,
            isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_BODY',
            msg,
          );
        }

        if (getUtf8ByteLength(parsedBody.data.body) > MAX_BODY_BYTES) {
          return errorResponse(
            413,
            'PAYLOAD_TOO_LARGE',
            `Body exceeds maximum size of ${String(MAX_BODY_BYTES)} bytes.`,
          );
        }

        const saved = await padRepo.savePad(
          normalized.value.path,
          normalized.value.parentPath,
          parsedBody.data.body,
          parsedBody.data.baseVersion,
        );

        return jsonResponse(saved.status === 'conflict' ? 409 : 200, saved);
      }
    }

    if (pathname.startsWith('/api/subpages/') && method === 'GET') {
      const wildcard = decodeWildcard(pathname.slice('/api/subpages/'.length));
      if (wildcard === null) {
        return errorResponse(400, 'INVALID_PATH', 'Malformed URI encoding in path.');
      }

      const normalized = normalizePath(wildcard);
      if (!normalized.ok) {
        return errorResponse(400, normalized.error.code, normalized.error.message);
      }

      const subpages = await padRepo.listSubpages(normalized.value.path);
      return jsonResponse(200, { subpages: [...subpages] });
    }

    if (pathname === '/api/abuse-reports' && method === 'POST') {
      const limited = await enforceLimit(rateStore, clientIp, 'abuse', clock.nowMs());
      if (limited !== null) {
        return limited;
      }

      const jsonBody = await readBoundedJson(request, MAX_ABUSE_BODY_BYTES);
      if (!jsonBody.ok) {
        return jsonBody.response;
      }

      const parsed = CreateAbuseReportSchema.safeParse(jsonBody.data);
      if (!parsed.success) {
        return errorResponse(
          400,
          'INVALID_ABUSE_REPORT',
          parsed.error.issues.at(0)?.message ?? 'Invalid abuse report payload.',
        );
      }

      const salt = env.ABUSE_IP_SALT ?? DEFAULT_ABUSE_SALT;
      const reporterHash = await hashReporterIp(clientIp, salt);
      const abuseRepo = new D1AbuseReportRepository(env.DB, clock);
      const receipt = await abuseRepo.createReport({
        padPath: parsed.data.padPath,
        reason: parsed.data.reason,
        details: parsed.data.details,
        reporterHash,
      });

      const responsePayload = AbuseReportResponseSchema.parse({
        id: receipt.id,
        status: 'received',
        createdAt: receipt.createdAt,
      });
      return jsonResponse(201, responsePayload);
    }

    if (pathname.startsWith('/raw/') && method === 'GET') {
      const wildcard = decodeWildcard(pathname.slice('/raw/'.length));
      if (wildcard === null) {
        return errorResponse(400, 'INVALID_PATH', 'Malformed URI encoding.');
      }
      const rawRes = await exportRawPad(padRepo, wildcard);
      if (!rawRes.ok) {
        return errorResponse(rawRes.error.statusCode, rawRes.error.code, rawRes.error.message);
      }
      const headers = new Headers({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `inline; filename="${rawRes.value.filename}"`,
      });
      applySecurityHeaders(headers, { csp: SANDBOX_CSP, cacheControl: 'no-store' });
      return new Response(rawRes.value.body, { status: 200, headers });
    }

    if (pathname.startsWith('/export/') && method === 'GET') {
      const limited = await enforceLimit(rateStore, clientIp, 'zip', clock.nowMs());
      if (limited !== null) {
        return limited;
      }

      const wildcard = decodeWildcard(pathname.slice('/export/'.length));
      if (wildcard === null) {
        return errorResponse(400, 'INVALID_PATH', 'Malformed URI encoding.');
      }

      const zipRes = await exportZipArchive(padRepo, wildcard);
      if (!zipRes.ok) {
        return errorResponse(zipRes.error.statusCode, zipRes.error.code, zipRes.error.message);
      }

      const zipBody = new Uint8Array(zipRes.value.archive);
      const headers = new Headers({
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${zipRes.value.filename}"`,
      });
      applySecurityHeaders(headers, { cacheControl: 'no-store' });
      return new Response(zipBody, { status: 200, headers });
    }

    if (
      pathname === '/api' ||
      pathname.startsWith('/api/') ||
      pathname === '/raw' ||
      pathname.startsWith('/raw/') ||
      pathname === '/export' ||
      pathname.startsWith('/export/') ||
      pathname === '/ws' ||
      pathname.startsWith('/ws/')
    ) {
      return errorResponse(404, 'NOT_FOUND', 'Route not found.');
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const clonedHeaders = new Headers(assetResponse.headers);
    const isHtml = (clonedHeaders.get('content-type') ?? '').includes('text/html');
    applySecurityHeaders(clonedHeaders, isHtml ? { cacheControl: 'no-cache' } : {});
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers: clonedHeaders,
    });
  } catch (err) {
    logEvent('error', method, pathname, 500);
    console.error(JSON.stringify({ level: 'error', detail: String(err) }));
    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
