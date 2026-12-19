import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../../_shared/context.js';
import type { CiQueryService } from '../application/query-service.js';
import type { CiRefreshService } from '../application/refresh-service.js';
import { CI_RATE_LIMITS } from '../constants.js';
import { CiRefreshInput, CiRefreshResult, CiRunsPage, CiRunsQuery } from './schemas.js';

/** Use cases the runs routes call; built once by the module plugin. */
export interface CiRunsRoutesOptions {
  refreshService: CiRefreshService;
  queryService: CiQueryService;
}

/**
 * CI runs routes (http ring).
 *   GET  /ci/runs     stored runs, newest first, no GitHub call
 *   POST /ci/refresh  ingest workflow runs from GitHub (6 per minute; the body is nullish
 *                     because a bodyless POST reaches the validator as null)
 *
 * @param appBase Encapsulated Fastify instance for this plugin.
 * @param opts The refresh and query use cases.
 * @returns Resolves when the routes are registered.
 */
export default async function ciRunsRoutes(appBase: FastifyInstance, opts: CiRunsRoutesOptions): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const { refreshService, queryService } = opts;

  app.get(
    '/ci/runs',
    { schema: { querystring: CiRunsQuery, response: { 200: CiRunsPage } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return queryService.runs(workspaceId, req.query);
    },
  );

  app.post(
    '/ci/refresh',
    {
      config: { rateLimit: CI_RATE_LIMITS.refresh },
      schema: { body: CiRefreshInput, response: { 200: CiRefreshResult } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return refreshService.refresh(workspaceId, req.body);
    },
  );
}
