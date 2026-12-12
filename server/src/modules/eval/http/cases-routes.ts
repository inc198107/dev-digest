import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { EvalCaseInput } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { EvalCasesService } from '../application/cases-service.js';
import { EvalCaseResponse, EvalCaseSummaryList, NoContent } from './schemas.js';

/**
 * Eval case routes (http ring): parse, one use-case call, typed response.
 *   POST   /findings/:id/eval-case     create from a decided finding
 *   GET    /agents/:id/eval-cases      list an agent's cases
 *   GET    /eval-cases/:id             one case
 *   PUT    /eval-cases/:id             edit name, notes, expectations
 *   POST   /eval-cases/:id/confirm     draft to active
 *   DELETE /eval-cases/:id             delete
 *
 * @param appBase Encapsulated Fastify instance for this plugin.
 * @returns Resolves when the routes are registered.
 */
export default async function evalCasesRoutes(appBase: FastifyInstance): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new EvalCasesService({
    cases: container.evalCasesStore,
    findings: container.evalFindingSource,
    agents: container.evalAgentDirectory,
    parseDiff: container.evalDiffParser,
    now: () => new Date(),
  });

  app.post(
    '/findings/:id/eval-case',
    { schema: { params: IdParams, response: { 201: EvalCaseResponse } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const created = await service.createFromFinding(workspaceId, req.params.id);
      reply.code(201);
      return created;
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: EvalCaseSummaryList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.list(workspaceId, req.params.id);
    },
  );

  app.get(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalCaseResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseInput, response: { 200: EvalCaseResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.update(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/eval-cases/:id/confirm',
    { schema: { params: IdParams, response: { 200: EvalCaseResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.confirm(workspaceId, req.params.id);
    },
  );

  app.delete(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 204: NoContent } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      await service.delete(workspaceId, req.params.id);
      reply.code(204);
      return null;
    },
  );
}
