import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrIntentRecord } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IntentParams } from './schemas.js';

/**
 * Intent routes (http ring): parse → one use-case call → typed response.
 *   GET  /pulls/:id/intent            → the stored intent (computed lazily) with `stale`
 *   POST /pulls/:id/intent/recompute  → compute again (one cheap model call, rate-limited)
 * The use case is the container's single `IntentService`, shared with the review run so that
 * concurrent computations for one PR collapse into one call.
 *
 * @param appBase Encapsulated Fastify instance for this module.
 * @returns Resolves when the routes are registered.
 */
export default async function intentRoutes(appBase: FastifyInstance): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.intentService;

  app.get(
    '/pulls/:id/intent',
    { schema: { params: IntentParams, response: { 200: PrIntentRecord } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id, { correlationId: req.id, log: req.log });
    },
  );

  app.post(
    '/pulls/:id/intent/recompute',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: { params: IntentParams, response: { 200: PrIntentRecord } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.recompute(workspaceId, req.params.id, { correlationId: req.id, log: req.log });
    },
  );
}
