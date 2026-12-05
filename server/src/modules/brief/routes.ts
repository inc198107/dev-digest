import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBriefRecord, PrBriefState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { BRIEF_RATE_LIMIT } from './constants.js';
import { BriefParams } from './schemas.js';
import { BriefService } from './service.js';

/**
 * PR brief routes (http ring): parse, one use-case call, typed response.
 *   GET  /pulls/:id/brief  the stored brief and whether a generation is running (no model call)
 *   POST /pulls/:id/brief  generate and store a brief (one model request, rate limited)
 *
 * @param appBase Encapsulated Fastify instance for this module.
 * @returns Resolves when the routes are registered.
 */
export default async function briefRoutes(appBase: FastifyInstance): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new BriefService({
    pulls: container.briefPullSource,
    intent: container.briefIntentSource,
    blast: container.briefBlastSource,
    roleOf: container.briefRoleOf,
    specs: container.projectContextForRepo,
    store: container.briefStore,
    model: (workspaceId) => container.briefLlm(workspaceId),
    tokens: container.contextTokenizer,
    now: () => new Date(),
  });

  app.get(
    '/pulls/:id/brief',
    { schema: { params: BriefParams, response: { 200: PrBriefState } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id, { log: req.log });
    },
  );

  app.post(
    '/pulls/:id/brief',
    {
      config: { rateLimit: BRIEF_RATE_LIMIT },
      schema: { params: BriefParams, response: { 200: PrBriefRecord } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.generate(workspaceId, req.params.id, { log: req.log });
    },
  );
}
