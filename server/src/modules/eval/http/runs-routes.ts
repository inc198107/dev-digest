import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { EvalCompareQuery, EvalRunStartBody, EvalVerdictBody } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { EVAL_RUN_START_RATE_LIMIT } from '../constants.js';
import {
  EvalCompareResponse,
  EvalDashboardResponse,
  EvalRunDetailResponse,
  EvalRunHistoryResponse,
  EvalRunRecordResponse,
} from './schemas.js';

/**
 * Eval run routes (http ring; the start body is `nullish` because Fastify hands a missing body to the validator as null): parse, one use-case call, typed response.
 *   POST /agents/:id/eval-runs        start a run (202, 5 per minute)
 *   GET  /agents/:id/eval-runs        history with headline, deltas and trend
 *   GET  /eval-runs/compare           compare two runs (declared before `/eval-runs/:id`)
 *   GET  /eval-runs/:id               one run with its results
 *   POST /eval-runs/:id/cancel        cancel a running run
 *   PUT  /eval-runs/:id/verdicts      store or clear a pair verdict
 *   GET  /evals/dashboard             agent rows and recent runs
 *
 * @param appBase Encapsulated Fastify instance for this plugin.
 * @returns Resolves when the routes are registered.
 */
export default async function evalRunsRoutes(appBase: FastifyInstance): Promise<void> {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = container.evalRunsService;

  app.post(
    '/agents/:id/eval-runs',
    {
      config: { rateLimit: EVAL_RUN_START_RATE_LIMIT },
      schema: {
        params: IdParams,
        body: EvalRunStartBody.nullish(),
        response: { 202: EvalRunRecordResponse },
      },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(container, req);
      const run = await service.start(workspaceId, req.params.id, req.body?.case_ids);
      reply.code(202);
      return run;
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, response: { 200: EvalRunHistoryResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.history(workspaceId, req.params.id);
    },
  );

  app.get(
    '/eval-runs/compare',
    { schema: { querystring: EvalCompareQuery, response: { 200: EvalCompareResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.compare(workspaceId, req.query.old, req.query.new);
    },
  );

  app.get(
    '/eval-runs/:id',
    { schema: { params: IdParams, response: { 200: EvalRunDetailResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.detail(workspaceId, req.params.id);
    },
  );

  app.post(
    '/eval-runs/:id/cancel',
    { schema: { params: IdParams, response: { 200: EvalRunRecordResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.cancel(workspaceId, req.params.id);
    },
  );

  app.put(
    '/eval-runs/:id/verdicts',
    { schema: { params: IdParams, body: EvalVerdictBody, response: { 200: EvalRunDetailResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.setVerdict(workspaceId, req.params.id, req.body);
    },
  );

  app.get(
    '/evals/dashboard',
    { schema: { response: { 200: EvalDashboardResponse } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.dashboard(workspaceId);
    },
  );
}
