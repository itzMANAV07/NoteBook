import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ExportService } from '../services/export-service.js';
import type { MetricsRegistry } from '../services/metrics.js';
import { enforceRateLimit, type RateLimiter } from '../services/rate-limiter.js';

const WildcardParamsSchema = z.object({
  '*': z.string(),
});

export function registerExportRoutes(
  app: FastifyInstance,
  exportService: ExportService,
  rateLimiter?: RateLimiter,
  metrics?: MetricsRegistry,
): void {
  app.get('/raw/*', async (request, reply) => {
    if (rateLimiter !== undefined) {
      const allowed = await enforceRateLimit(request, reply, rateLimiter, 'read', metrics);
      if (!allowed) {
        return;
      }
    }

    const paramsResult = WildcardParamsSchema.safeParse(request.params);
    const rawWildcard = paramsResult.success ? paramsResult.data['*'] : '';

    const result = await exportService.getRawPad(rawWildcard);
    if (!result.ok) {
      return reply.status(result.error.statusCode).send({
        error: {
          code: result.error.code,
          message: result.error.message,
        },
      });
    }

    void reply.header('Content-Type', 'text/plain; charset=utf-8');
    void reply.header('Content-Disposition', `inline; filename="${result.value.filename}"`);
    void reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    return reply.status(200).send(result.value.body);
  });

  app.get('/export/*', async (request, reply) => {
    if (rateLimiter !== undefined) {
      const allowed = await enforceRateLimit(request, reply, rateLimiter, 'zip', metrics);
      if (!allowed) {
        return;
      }
    }

    const paramsResult = WildcardParamsSchema.safeParse(request.params);
    const rawWildcard = paramsResult.success ? paramsResult.data['*'] : '';

    const result = await exportService.prepareZipExport(rawWildcard);
    if (!result.ok) {
      return reply.status(result.error.statusCode).send({
        error: {
          code: result.error.code,
          message: result.error.message,
        },
      });
    }

    const archive = exportService.buildZipStream(result.value.entries);
    archive.on('error', (error) => {
      request.log.error({ err: error }, 'ZIP archive streaming error');
      if (!reply.raw.headersSent) {
        void reply.status(500).send({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Internal server error.',
          },
        });
      }
    });

    void reply.header('Content-Type', 'application/zip');
    void reply.header('Content-Disposition', `attachment; filename="${result.value.filename}"`);
    return reply.status(200).send(archive);
  });
}
