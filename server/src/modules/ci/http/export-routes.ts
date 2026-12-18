import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import type { CiExportService } from '../application/export-service.js';
import type { CiQueryService } from '../application/query-service.js';
import { CI_RATE_LIMITS } from '../constants.js';
import {
  AgentCiState,
  CiExport,
  CiExportInput,
  CiExportPreview,
  CiRepoCheck,
  CiRepoCheckQuery,
} from './schemas.js';

/** Use cases the export routes call; built once by the module plugin. */
export interface CiExportRoutesOptions {
  exportService: CiExportService;
  queryService: CiQueryService;
}

/**
 * Export routes (http ring): parse, one use-case call, typed response.
 *   GET  /ci/repo-check              repository check (30 per minute)
 *   POST /agents/:id/export-ci/preview  preview (30 per minute)
 *   POST /agents/:id/export-ci          install, 201 (5 per minute)
 *   POST /agents/:id/export-ci/zip      zip download (30 per minute)
 *   GET  /agents/:id/ci                 CI state of an agent, no GitHub call
 *
 * @param appBase Encapsulated Fastify instance for this plugin.
 * @param opts The export and query use cases.
 * @returns Resolves when the routes are registered.
 */
export default async function ciExportRoutes(appBase: FastifyInstance, opts: CiExportRoutesOptions): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const { exportService, queryService } = opts;

  app.get(
    '/ci/repo-check',
    {
      config: { rateLimit: CI_RATE_LIMITS.repoCheck },
      schema: { querystring: CiRepoCheckQuery, response: { 200: CiRepoCheck } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return exportService.repoCheck(workspaceId, req.query);
    },
  );

  app.post(
    '/agents/:id/export-ci/preview',
    {
      config: { rateLimit: CI_RATE_LIMITS.preview },
      schema: { params: IdParams, body: CiExportInput, response: { 200: CiExportPreview } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return exportService.preview(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/agents/:id/export-ci',
    {
      config: { rateLimit: CI_RATE_LIMITS.install },
      schema: { params: IdParams, body: CiExportInput, response: { 201: CiExport } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const result = await exportService.install(workspaceId, req.params.id, req.body);
      reply.code(201);
      return result;
    },
  );

  /** onion-allow route-declares-response: binary zip body, not JSON */
  app.post(
    '/agents/:id/export-ci/zip',
    {
      config: { rateLimit: CI_RATE_LIMITS.zip },
      schema: { params: IdParams, body: CiExportInput },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const { fileName, bytes } = await exportService.zip(workspaceId, req.params.id, req.body);
      reply.header('content-type', 'application/zip');
      reply.header('content-disposition', `attachment; filename="${fileName}"`);
      return reply.send(Buffer.from(bytes));
    },
  );

  app.get(
    '/agents/:id/ci',
    { schema: { params: IdParams, response: { 200: AgentCiState } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return queryService.agentState(workspaceId, req.params.id);
    },
  );
}
