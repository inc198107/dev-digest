import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadius } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { BLAST_RATE_LIMIT } from './constants.js';
import { BlastParams } from './schemas.js';
import { BlastService } from './service.js';

/**
 * Blast-radius routes (http ring): parse, one use-case call, typed response.
 *   GET /pulls/:id/blast  the blast map of a PR (symbols, callers, endpoints, cron jobs)
 * Callers load `GET /pulls/:id` first so the PR's files are stored.
 *
 * @param appBase Encapsulated Fastify instance for this module.
 * @returns Resolves when the routes are registered.
 */
export default async function blastRoutes(appBase: FastifyInstance): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new BlastService({
    pulls: container.blastPullSource,
    intel: container.repoIntel,
    now: () => Date.now(),
  });

  app.get(
    '/pulls/:id/blast',
    {
      config: { rateLimit: BLAST_RATE_LIMIT },
      schema: { params: BlastParams, response: { 200: BlastRadius } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id, { log: req.log });
    },
  );
}
