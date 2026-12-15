import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  GetPadQuerySchema,
  MAX_BODY_BYTES,
  SavePadBodySchema,
  getUtf8ByteLength,
} from '@notebook/shared';
import type { MetricsRegistry } from '../services/metrics.js';
import type { PadService } from '../services/pad-service.js';
import { enforceRateLimit, type RateLimiter } from '../services/rate-limiter.js';

const WildcardParamsSchema = z.object({
  '*': z.string(),
});

const RawBodyCheckSchema = z.object({
  body: z.string(),
});

const MAX_JSON_ENVELOPE_BYTES = MAX_BODY_BYTES + 16_384;

export function registerPadRoutes(
  app: FastifyInstance,
  padService: PadService,
  rateLimiter?: RateLimiter,
  metrics?: MetricsRegistry,
): void {
  app.get('/api/pads/*', async (request, reply) => {
    if (rateLimiter !== undefined) {
      const allowed = await enforceRateLimit(request, reply, rateLimiter, 'read', metrics);
      if (!allowed) {
        return;
      }
    }

    const paramsResult = WildcardParamsSchema.safeParse(request.params);
    const rawPath = paramsResult.success ? paramsResult.data['*'] : '';

    const queryResult = GetPadQuerySchema.safeParse(request.query);
    if (!queryResult.success) {
      return reply.status(400).send({
        error: {
          code: 'BAD_REQUEST',
          message: queryResult.error.issues.map((i) => i.message).join('; '),
        },
      });
    }

    const result = await padService.getPad(rawPath, queryResult.data.lastUpdate);
    if (!result.ok) {
      return reply.status(result.error.statusCode).send({
        error: {
          code: result.error.code,
          message: result.error.message,
        },
      });
    }

    return reply.status(200).send(result.value);
  });

  app.get('/api/subpages/*', async (request, reply) => {
    if (rateLimiter !== undefined) {
      const allowed = await enforceRateLimit(request, reply, rateLimiter, 'read', metrics);
      if (!allowed) {
        return;
      }
    }

    const paramsResult = WildcardParamsSchema.safeParse(request.params);
    const rawParentPath = paramsResult.success ? paramsResult.data['*'] : '';

    const result = await padService.listSubpages(rawParentPath);
    if (!result.ok) {
      return reply.status(result.error.statusCode).send({
        error: {
          code: result.error.code,
          message: result.error.message,
        },
      });
    }

    return reply.status(200).send(result.value);
  });

  app.post('/api/pads/*', { bodyLimit: MAX_JSON_ENVELOPE_BYTES }, async (request, reply) => {
    if (rateLimiter !== undefined) {
      const allowed = await enforceRateLimit(request, reply, rateLimiter, 'write', metrics);
      if (!allowed) {
        return;
      }
    }

    const paramsResult = WildcardParamsSchema.safeParse(request.params);
    const rawPath = paramsResult.success ? paramsResult.data['*'] : '';

    const rawBodyCandidate = RawBodyCheckSchema.safeParse(request.body);
    if (
      rawBodyCandidate.success &&
      getUtf8ByteLength(rawBodyCandidate.data.body) > MAX_BODY_BYTES
    ) {
      return reply.status(413).send({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: `Body exceeds maximum size of ${String(MAX_BODY_BYTES)} bytes.`,
        },
      });
    }

    const bodyResult = SavePadBodySchema.safeParse(request.body);
    if (!bodyResult.success) {
      return reply.status(400).send({
        error: {
          code: 'BAD_REQUEST',
          message: bodyResult.error.issues.map((i) => i.message).join('; '),
        },
      });
    }

    const result = await padService.savePad(
      rawPath,
      bodyResult.data.body,
      bodyResult.data.baseVersion,
    );
    if (!result.ok) {
      return reply.status(result.error.statusCode).send({
        error: {
          code: result.error.code,
          message: result.error.message,
        },
      });
    }

    if (result.value.status === 'conflict') {
      metrics?.recordPadConflict();
      return reply.status(409).send(result.value);
    }

    metrics?.recordPadSave();
    return reply.status(200).send(result.value);
  });
}
