import type { FastifyInstance } from 'fastify';
import type { AbuseReportService } from '../services/abuse-report-service.js';
import type { MetricsRegistry } from '../services/metrics.js';
import { enforceRateLimit, type RateLimiter } from '../services/rate-limiter.js';

export function registerAbuseRoutes(
  app: FastifyInstance,
  abuseService: AbuseReportService,
  rateLimiter: RateLimiter,
  metrics?: MetricsRegistry,
): void {
  app.post('/api/abuse-reports', { bodyLimit: 16_384 }, async (request, reply) => {
    const allowed = await enforceRateLimit(request, reply, rateLimiter, 'abuse', metrics);
    if (!allowed) {
      return;
    }

    const result = await abuseService.submitReport(request.body, request.ip);
    if (!result.ok) {
      return reply.status(result.error.statusCode).send({
        error: {
          code: result.error.code,
          message: result.error.message,
        },
      });
    }

    metrics?.recordAbuseReport();
    return reply.status(201).send(result.value);
  });
}
