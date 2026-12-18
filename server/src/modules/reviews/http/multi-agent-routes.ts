import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AgentRunEstimate, MultiAgentCancelResult, MultiAgentRun, MultiAgentRunSummary } from '@devdigest/shared';
import { getContext } from '../../_shared/context.js';
import { IdParams } from '../../_shared/schemas.js';
import { MultiAgentRunsService } from '../application/multi-agent-runs.js';
import { RunEstimatesService } from '../application/run-estimates.js';

/**
 * Multi-agent read routes (SPEC-06).
 *   GET  /multi-agent-runs/:id         → one multi-agent run: columns, groups, totals
 *   GET  /pulls/:id/multi-agent-runs   → the PR's multi-agent runs, newest first
 *   POST /multi-agent-runs/:id/cancel  → cancel every queued or running run
 *   GET  /agents/run-estimates         → one estimate per agent (static path wins over /agents/:id)
 * Reads call neither a model nor GitHub.
 */
export default async function multiAgentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const runs = new MultiAgentRunsService({
    store: container.multiAgentRunsRepo,
    queue: container.reviewRunQueue,
    control: container.reviewRunControl,
    evalLinks: container.evalCaseLinks,
  });
  const estimates = new RunEstimatesService({ store: container.multiAgentRunsRepo });

  app.get(
    '/multi-agent-runs/:id',
    { schema: { params: IdParams, response: { 200: MultiAgentRun } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return runs.getRun(workspaceId, req.params.id);
    },
  );

  app.get(
    '/pulls/:id/multi-agent-runs',
    { schema: { params: IdParams, response: { 200: z.array(MultiAgentRunSummary) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return runs.listForPull(workspaceId, req.params.id);
    },
  );

  app.post(
    '/multi-agent-runs/:id/cancel',
    { schema: { params: IdParams, response: { 200: MultiAgentCancelResult } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return runs.cancelAll(workspaceId, req.params.id);
    },
  );

  app.get(
    '/agents/run-estimates',
    { schema: { response: { 200: z.array(AgentRunEstimate) } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return estimates.list(workspaceId);
    },
  );
}
