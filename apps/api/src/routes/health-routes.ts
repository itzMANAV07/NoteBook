import type { FastifyInstance } from 'fastify';

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get('/api/health', (_request, reply) => {
    return reply.status(200).send({ ok: true });
  });
}
