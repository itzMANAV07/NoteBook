import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import type {
  AbuseReportReceipt,
  AbuseReportRepository,
  Clock,
  PadRepository,
  RuntimeGateConfig,
} from '@notebook/shared';
import { InMemoryRateLimitStore } from './rate-limit/in-memory-rate-limit-store.js';
import { registerAbuseRoutes } from './routes/abuse-routes.js';
import { registerExportRoutes } from './routes/export-routes.js';
import { registerHealthRoutes } from './routes/health-routes.js';
import { registerPadRoutes } from './routes/pad-routes.js';
import { AbuseReportService } from './services/abuse-report-service.js';
import { ExportService } from './services/export-service.js';
import { MetricsRegistry } from './services/metrics.js';
import { PadService } from './services/pad-service.js';
import { RateLimiter } from './services/rate-limiter.js';

export interface BuildAppOptions {
  readonly padRepo: PadRepository;
  readonly abuseRepo?: AbuseReportRepository | undefined;
  readonly rateLimiter?: RateLimiter | undefined;
  readonly metrics?: MetricsRegistry | undefined;
  readonly metricsToken?: string | undefined;
  readonly readinessCheck?: (() => Promise<boolean>) | undefined;
  readonly abuseIpSalt?: string | undefined;
  readonly trustProxy?: boolean | undefined;
  readonly enableHsts?: boolean | undefined;
  readonly gateConfig?: RuntimeGateConfig | undefined;
  readonly webDistDir?: string | undefined;
  readonly logger?: FastifyServerOptions['logger'] | undefined;
}

const RESERVED_NON_SPA_PREFIXES = ['/api', '/raw', '/export', '/ws', '/robots.txt'] as const;

const DEFAULT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowDate: () => new Date(),
};

class InMemoryAbuseReportRepository implements AbuseReportRepository {
  private seq = 0;

  createReport(): Promise<AbuseReportReceipt> {
    this.seq += 1;
    return Promise.resolve({
      id: String(this.seq),
      createdAt: new Date().toISOString(),
    });
  }
}

function isReservedNonSpaUrl(url: string): boolean {
  const pathOnly = url.split('?').at(0) ?? url;
  return RESERVED_NON_SPA_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
}

function isFastifyError(error: unknown): error is FastifyError {
  return typeof error === 'object' && error !== null && 'code' in error;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const metrics = options.metrics ?? new MetricsRegistry();
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
  });

  app.addHook('onResponse', (request, reply, done) => {
    metrics.recordHttpRequest(request.method, reply.statusCode);
    done();
  });

  app.addHook('onSend', (request, reply, payload, done) => {
    void reply.header('X-Content-Type-Options', 'nosniff');
    void reply.header('X-Robots-Tag', 'noindex, nofollow');
    void reply.header('Referrer-Policy', 'no-referrer');
    void reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    void reply.header('Cross-Origin-Opener-Policy', 'same-origin');

    if (!reply.hasHeader('Content-Security-Policy')) {
      void reply.header('Content-Security-Policy', DEFAULT_CSP);
    }

    if (options.enableHsts === true || request.headers['x-forwarded-proto'] === 'https') {
      void reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const contentType = reply.getHeader('content-type');
    if (typeof contentType === 'string' && contentType.includes('text/html')) {
      void reply.header('Cache-Control', 'no-cache');
    }

    done(null, payload);
  });

  app.setErrorHandler((error, request, reply) => {
    if (
      isFastifyError(error) &&
      (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || error.statusCode === 413)
    ) {
      return reply.status(413).send({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Payload exceeds 512 KB limit.',
        },
      });
    }

    if (isFastifyError(error) && error.statusCode === 400) {
      return reply.status(400).send({
        error: {
          code: 'BAD_REQUEST',
          message: error.message,
        },
      });
    }

    request.log.error({ err: error }, 'Unhandled server error');
    metrics.recordError();
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error.',
      },
    });
  });

  app.get('/robots.txt', (_request, reply) => {
    void reply.header('Content-Type', 'text/plain; charset=utf-8');
    return reply.status(200).send('User-agent: *\nDisallow: /\n');
  });

  const rateLimiter =
    options.rateLimiter ??
    new RateLimiter(new InMemoryRateLimitStore(systemClock), {}, systemClock);
  const abuseRepo = options.abuseRepo ?? new InMemoryAbuseReportRepository();

  const padService = new PadService(options.padRepo);
  const exportService = new ExportService(options.padRepo);
  const abuseService = new AbuseReportService(abuseRepo, options.abuseIpSalt);

  registerHealthRoutes(app, {
    readinessCheck: options.readinessCheck,
    metrics,
    metricsToken: options.metricsToken,
    gateConfig: options.gateConfig,
  });
  registerPadRoutes(app, padService, rateLimiter, metrics);
  registerExportRoutes(app, exportService, rateLimiter, metrics);
  registerAbuseRoutes(app, abuseService, rateLimiter, metrics);

  const webDistDir = options.webDistDir;
  const hasWebDist =
    webDistDir !== undefined &&
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- webDistDir comes strictly from validated app config or test setup
    existsSync(join(webDistDir, 'index.html'));

  if (hasWebDist) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
      dotfiles: 'ignore',
      cacheControl: false,
      setHeaders(staticReply, filePath) {
        if (filePath.endsWith('.html')) {
          void staticReply.header('Cache-Control', 'no-cache');
        } else if (filePath.includes(`${sep}assets${sep}`) || filePath.includes('/assets/')) {
          void staticReply.header('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (
      hasWebDist &&
      !isReservedNonSpaUrl(request.url) &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      return reply.sendFile('index.html');
    }

    return reply.status(404).send({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found.',
      },
    });
  });

  return app;
}
