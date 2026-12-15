import type { FastifyInstance } from 'fastify';
import type { MetricsRegistry } from '../services/metrics.js';

export interface HealthRoutesOptions {
  readonly readinessCheck?: (() => Promise<boolean>) | undefined;
  readonly metrics?: MetricsRegistry | undefined;
  readonly metricsToken?: string | undefined;
}

export function registerHealthRoutes(
  app: FastifyInstance,
  options: HealthRoutesOptions = {},
): void {
  app.get('/api/health', async (_request, reply) => {
    if (options.readinessCheck !== undefined) {
      const ready = await options.readinessCheck().catch(() => false);
      if (!ready) {
        return reply.status(503).send({ ok: false });
      }
    }
    return reply.status(200).send({ ok: true });
  });

  if (options.metrics !== undefined) {
    const registry = options.metrics;
    const expectedToken = options.metricsToken;
    app.get('/api/metrics', async (request, reply) => {
      if (expectedToken !== undefined) {
        const authHeader = request.headers.authorization;
        if (authHeader !== `Bearer ${expectedToken}`) {
          return reply.status(401).send({
            error: {
              code: 'UNAUTHORIZED',
              message: 'Missing or invalid metrics bearer token.',
            },
          });
        }
      }

      void reply.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      return reply.status(200).send(registry.renderPrometheus());
    });
  }
}
