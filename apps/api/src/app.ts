import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import type { PadRepository } from '@notebook/shared';
import { registerHealthRoutes } from './routes/health-routes.js';
import { registerPadRoutes } from './routes/pad-routes.js';
import { registerExportRoutes } from './routes/export-routes.js';
import { ExportService } from './services/export-service.js';
import { PadService } from './services/pad-service.js';

export interface BuildAppOptions {
  readonly padRepo: PadRepository;
  readonly webDistDir?: string | undefined;
  readonly logger?: FastifyServerOptions['logger'] | undefined;
}

const RESERVED_NON_SPA_PREFIXES = ['/api', '/raw', '/export', '/ws'] as const;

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
  const app = Fastify({
    logger: options.logger ?? false,
  });

  app.addHook('onSend', (_request, reply, payload, done) => {
    void reply.header('X-Content-Type-Options', 'nosniff');
    void reply.header('X-Robots-Tag', 'noindex, nofollow');
    void reply.header('Referrer-Policy', 'no-referrer');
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
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error.',
      },
    });
  });

  const padService = new PadService(options.padRepo);
  const exportService = new ExportService(options.padRepo);
  registerHealthRoutes(app);
  registerPadRoutes(app, padService);
  registerExportRoutes(app, exportService);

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
