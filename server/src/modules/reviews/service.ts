import { randomUUID } from 'node:crypto';
import type { Container } from '../../platform/container.js';
import type {
  FindingActionKind,
  ReviewRunResponse,
  ReviewRunTarget,
  RunDetail,
  RunRequest,
  RunTrace,
  SmartDiff,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import type { ReviewRepository } from './repository.js';
import type { RunDetailReader } from './ports.js';
import { classifyRunRequest, exceedsAgentCap, MAX_AGENTS_PER_RUN, needsMultiAgentRun } from './domain/run-request.js';
import type { ClassifiedRunRequest } from './domain/run-request.js';
import { type ReviewDto, type ReviewDtoFinding } from './helpers.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { actOnFinding as actOnFindingImpl } from './findings.js';
import { attributionFor, reviewToDto } from './helpers.js';
import { buildSmartDiff } from './smart-diff/build.js';
import { pickLatestReviewPerAgent } from './smart-diff/latest-reviews.js';

// Re-export DTO types + converters for backward-compatible imports from
// './service.js' (these previously lived here; logic now in ./helpers.ts).
export { findingRowToDto, reviewToDto } from './helpers.js';
export type { ReviewDto, ReviewDtoFinding } from './helpers.js';

/**
 * Review service (the core). Orchestrates:
 *   diff → assemblePrompt(system + repo-map + diff)
 *        → llm.completeStructured({ schema: Review }) (single-pass)
 *        → groundFindings(...) (citation gate — drops findings off the diff)
 *        → persist reviews + kept findings (+ grounding summary)
 *   while streaming RunEvents over container.runBus, and on completion writing
 *   the whole log as ONE RunTrace doc + an agent_runs row.
 *
 * Also: the finding accept/dismiss actions. The bulky run execution lives in
 * run-executor; this class keeps the public method surface.
 */
export class ReviewService {
  private repo: ReviewRepository;
  private agents: Container['agentsRepo'];
  private executor: ReviewRunExecutor;

  constructor(private container: Container) {
    this.repo = container.reviewRepo;
    this.agents = container.agentsRepo;
    this.executor = new ReviewRunExecutor(container, this.repo, this.agents);
  }

  // ===========================================================================
  // Run a review for one or several agents on a PR.
  // ===========================================================================

  /**
   * Resolve which agents a classified request runs, in request order.
   * @param workspaceId - workspace scope
   * @param request - a request that is not `invalid`
   * @returns the agents; a disabled agent named in `agentIds` is allowed (AC-15)
   * @throws NotFoundError when a named agent is not in the workspace (AC-10)
   * @throws AppError `too_many_agents` (422) when `all` resolves to more than 8 agents (AC-9)
   */
  private async resolveAgents(
    workspaceId: string,
    request: Exclude<ClassifiedRunRequest, { kind: 'invalid' }>,
  ): Promise<AgentRow[]> {
    if (request.kind === 'all') {
      const enabled = await this.agents.listEnabled(workspaceId);
      if (exceedsAgentCap(enabled.length)) {
        throw new AppError('too_many_agents', `At most ${MAX_AGENTS_PER_RUN} agents per run`, 422);
      }
      return enabled;
    }
    const ids = request.kind === 'single' ? [request.agentId] : request.agentIds;
    const agents: AgentRow[] = [];
    for (const id of ids) {
      const agent = await this.agents.getById(workspaceId, id);
      if (!agent) throw new NotFoundError('Agent not found');
      agents.push(agent);
    }
    return agents;
  }

  /** Delete a whole review run (one agent's pass) + its findings (cascade). */
  async deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return this.repo.deleteReview(workspaceId, reviewId);
  }

  /** In-flight runs for a PR (server-side source of truth, survives reload). */
  async activeRuns(workspaceId: string, prId: string) {
    return this.repo.activeRunsForPull(workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the run history (incl. failures). */
  async listRuns(workspaceId: string, prId: string) {
    return this.repo.listRunsForPull(workspaceId, prId);
  }

  /** Delete one run from the history (+ its trace). */
  async deleteRun(workspaceId: string, runId: string): Promise<boolean> {
    return this.repo.deleteAgentRun(workspaceId, runId);
  }

  /**
   * Cancel an in-flight run. Signals a live runner to stop at its next
   * checkpoint AND marks the DB row cancelled + completes the bus immediately —
   * so cancel also works for ORPHANED runs (whose background process died on a
   * server restart) where signalling alone would do nothing.
   *
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @throws NotFoundError when the run is absent in the workspace.
   */
  async cancelRun(workspaceId: string, runId: string): Promise<void> {
    await this.container.reviewRunControl.cancel(workspaceId, runId);
  }

  /** Reap runs left 'running' by a previous (now-dead) process. Called on boot. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.reapStaleRunningRuns();
  }

  /**
   * Start a review of a PR by one agent, several agents (`agentIds`, optionally retrying a
   * multi-agent run) or every enabled agent (`all`). Every check runs before the first insert
   * (D12); then the parent `multi_agent_runs` row (two or more agents, or any retry) and every
   * `agent_runs` row are written in ONE transaction, in request order, and the slow review runs
   * in the background. A partial failure in one agent does not abort the others.
   *
   * @param workspaceId - workspace scope
   * @param prId - pull request id
   * @param body - the parsed request body
   * @param logger - optional structured logger for the background run
   * @returns the runs in request order and the multi-agent run id (null for a single agent)
   * @throws AppError `invalid_run_request` (400) for a wrong field combination (AC-7, AC-12)
   * @throws NotFoundError for an unknown PR, `retryOf` or agent (AC-10, AC-11, AC-13)
   * @throws AppError `too_many_agents` (422) when `all` resolves to more than 8 agents (AC-9)
   */
  async startReview(
    workspaceId: string,
    prId: string,
    body: RunRequest,
    logger?: Logger,
  ): Promise<ReviewRunResponse> {
    const request = classifyRunRequest(body);
    if (request.kind === 'invalid') {
      throw new AppError(
        'invalid_run_request',
        request.reason === 'retry_without_list'
          ? 'retryOf requires agentIds'
          : 'Provide exactly one of agentId, agentIds or all:true',
        400,
      );
    }
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.repo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    const retryOfId = request.kind === 'list' ? request.retryOf : null;
    if (retryOfId) {
      const parent = await this.repo.findMultiAgentRunRef(workspaceId, retryOfId);
      if (!parent || parent.prId !== prId) throw new NotFoundError('Multi-agent run not found');
    }
    const targets = await this.resolveAgents(workspaceId, request);

    /** One batch per review request: the PR list's Cost column sums the latest batch. */
    const batchId = randomUUID();
    /**
     * The agent_runs rows exist before the response so a runId is available IMMEDIATELY: the
     * client subscribes to the SSE stream with it. The slow review runs in the background below.
     */
    const started = await this.container.reviewStartUow.run(async (store) => {
      const multiAgentRunId = needsMultiAgentRun(targets.length, retryOfId)
        ? await store.createMultiAgentRun({ workspaceId, prId, retryOfId })
        : null;
      const runs: ReviewRunTarget[] = [];
      const jobs: { agent: AgentRow; runId: string }[] = [];
      for (const agent of targets) {
        const runId = await store.createAgentRun({
          workspaceId,
          agentId: agent.id,
          prId,
          provider: agent.provider,
          model: agent.model,
          batchId,
          multiAgentRunId,
        });
        runs.push({ run_id: runId, agent_id: agent.id, agent_name: agent.name });
        jobs.push({ agent, runId });
      }
      return { multiAgentRunId, runs, jobs };
    });

    /**
     * Fire-and-forget: the HTTP response returns now with the runIds; reviews are persisted as
     * each agent finishes and the client refetches on SSE done.
     */
    if (started.jobs.length > 0) {
      void this.executor
        .executeRuns(workspaceId, pull, repo, started.jobs, logger, { multiAgentRunId: started.multiAgentRunId })
        .catch((err) => {
          logger?.error({ prId, err: (err as Error).message }, 'review: background execution crashed');
        });
    }

    return { pr_id: prId, runs: started.runs, multi_agent_run_id: started.multiAgentRunId, reviews: [] };
  }

  // ===========================================================================
  // Finding actions
  // ===========================================================================

  async actOnFinding(
    workspaceId: string,
    findingId: string,
    action: FindingActionKind,
  ): Promise<{ finding: ReviewDtoFinding }> {
    return actOnFindingImpl(this.repo, workspaceId, findingId, action);
  }

  // ===========================================================================
  // Reads
  // ===========================================================================

  async reviewsForPull(workspaceId: string, prId: string): Promise<ReviewDto[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const rows = await this.repo.reviewsForPull(prId);
    const runIds = rows.flatMap(({ review }) => (review.runId ? [review.runId] : []));
    const runs = await this.repo.attributionByRunIds(workspaceId, runIds);
    const names = new Map<string, string>();
    for (const { review } of rows) {
      const run = review.runId ? runs.get(review.runId) : undefined;
      if (run?.agent_id && run.agent_name) names.set(run.agent_id, run.agent_name);
    }
    for (const { review } of rows) {
      if (review.agentId && !names.has(review.agentId)) {
        const a = await this.agents.getById(workspaceId, review.agentId);
        if (a) names.set(review.agentId, a.name);
      }
    }
    const costs = await this.repo.costByRunIds(workspaceId, runIds);
    const caseIds = await this.container.evalCaseLinks.byFindingIds(
      workspaceId,
      rows.flatMap(({ findings }) => findings.map((f) => f.id)),
    );
    return rows.map(({ review, findings }) => {
      const agentName = review.agentId ? names.get(review.agentId) : null;
      return reviewToDto(
        review,
        findings,
        agentName,
        review.runId ? (costs.get(review.runId) ?? null) : null,
        caseIds,
        attributionFor(review, review.runId ? runs.get(review.runId) : undefined, agentName),
      );
    });
  }

  /**
   * Smart diff of a PR: changed files grouped by role plus the lines of live findings from the
   * latest review of each agent. Deterministic, no model call.
   * @param workspaceId - workspace scope
   * @param prId - pull request id
   * @returns the {@link SmartDiff}; empty groups when `pr_files` is empty
   */
  async smartDiff(workspaceId: string, prId: string): Promise<SmartDiff> {
    const reviews = await this.reviewsForPull(workspaceId, prId);
    const files = await this.repo.getPrFiles(prId);
    const findings = pickLatestReviewPerAgent(reviews).flatMap((r) => r.findings);
    return buildSmartDiff(files, findings);
  }

  async getRunTrace(runId: string): Promise<RunTrace | undefined> {
    return this.repo.getRunTrace(runId);
  }
}

/** Narrow dependencies of {@link RunDetailService}. */
export interface RunDetailServiceDeps {
  reader: RunDetailReader;
}

/**
 * Use case: read one review run (status, PR coordinates, produced review). Kept apart from
 * {@link ReviewService}, which still takes the whole container.
 */
export class RunDetailService {
  constructor(private readonly deps: RunDetailServiceDeps) {}

  /**
   * @param workspaceId - workspace scope
   * @param runId - run id
   * @returns the {@link RunDetail}
   * @throws NotFoundError when the run does not exist in the workspace
   */
  async getRunDetail(workspaceId: string, runId: string): Promise<RunDetail> {
    const detail = await this.deps.reader.getRunDetail(workspaceId, runId);
    if (!detail) throw new NotFoundError('Run not found');
    return detail;
  }
}
