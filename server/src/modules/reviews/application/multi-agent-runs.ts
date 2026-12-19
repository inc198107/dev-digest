import type {
  AgentColumn,
  MultiAgentCancelResult,
  MultiAgentRun,
  MultiAgentRunSummary,
} from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import type { EvalCaseLinkReader } from '../ports.js';
import { buildFindingGroups } from '../domain/finding-groups.js';
import {
  columnStatus,
  multiAgentRunStatus,
  totalCostUsd,
  totalTokens,
  wallClockMs,
} from '../domain/multi-agent-status.js';
import type {
  MultiAgentRunReader,
  QueuedRunsReader,
  RunCanceller,
  StoredColumn,
} from './multi-agent-ports.js';

/** Narrow dependencies of {@link MultiAgentRunsService}. */
export interface MultiAgentRunsDeps {
  store: MultiAgentRunReader;
  queue: QueuedRunsReader;
  control: RunCanceller;
  evalLinks: EvalCaseLinkReader;
}

/**
 * Use cases of multi-agent runs: read one, list a PR's, cancel all (SPEC-06 AC-29 to AC-42,
 * AC-50, AC-51). Reads call no model and no GitHub (AC-41); only local runs count (AC-40).
 */
export class MultiAgentRunsService {
  constructor(private readonly deps: MultiAgentRunsDeps) {}

  /**
   * One multi-agent run with columns, groups and totals.
   *
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The {@link MultiAgentRun}; columns follow the request order (D6).
   * @throws NotFoundError when the run is absent in the workspace (AC-38).
   */
  async getRun(workspaceId: string, id: string): Promise<MultiAgentRun> {
    const found = await this.deps.store.getRun(workspaceId, id);
    if (!found) throw new NotFoundError('Multi-agent run not found');
    const { head } = found;

    const caseIds = await this.deps.evalLinks.byFindingIds(
      workspaceId,
      found.columns.flatMap((c) => c.findings.map((f) => f.id)),
    );
    const columns: AgentColumn[] = found.columns.map((c) => this.toColumn(c, caseIds));
    const groups = buildFindingGroups(columns);

    return {
      id: head.id,
      pr_id: head.prId,
      repo_id: head.repoId,
      pr_number: head.prNumber,
      pr_title: head.prTitle,
      ran_at: head.ranAt.toISOString(),
      completed_at: head.completedAt ? head.completedAt.toISOString() : null,
      retry_of_id: head.retryOfId,
      status: multiAgentRunStatus(columns.map((c) => c.status)),
      agent_count: columns.length,
      wall_clock_ms: wallClockMs(head.ranAt, head.completedAt),
      total_tokens: totalTokens(columns),
      total_cost_usd: totalCostUsd(columns),
      columns,
      groups,
    };
  }

  /**
   * The multi-agent runs of a PR, newest first, no paging.
   *
   * @param workspaceId Tenant scope.
   * @param prId `pull_requests.id`.
   * @returns One summary per run.
   * @throws NotFoundError when the PR is absent in the workspace (AC-38).
   */
  async listForPull(workspaceId: string, prId: string): Promise<MultiAgentRunSummary[]> {
    if (!(await this.deps.store.pullExists(workspaceId, prId))) {
      throw new NotFoundError('Pull request not found');
    }
    const rows = await this.deps.store.listForPull(workspaceId, prId);
    return rows.map(({ head, columns }) => {
      const cols = columns.map((c) => ({
        status: columnStatus(c.dbStatus, this.deps.queue.isQueued(c.run_id)),
        tokens_in: c.tokens_in,
        tokens_out: c.tokens_out,
        cost_usd: c.cost_usd,
      }));
      return {
        id: head.id,
        pr_id: head.prId,
        ran_at: head.ranAt.toISOString(),
        completed_at: head.completedAt ? head.completedAt.toISOString() : null,
        status: multiAgentRunStatus(cols.map((c) => c.status)),
        agent_count: cols.length,
        wall_clock_ms: wallClockMs(head.ranAt, head.completedAt),
        total_cost_usd: totalCostUsd(cols),
        retry_of_id: head.retryOfId,
      };
    });
  }

  /**
   * Cancels every run of a multi-agent run that is still waiting or running; finished runs are
   * not touched (AC-50, AC-51). Runs are cancelled one after another.
   *
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns How many runs were cancelled.
   * @throws NotFoundError when the run is absent in the workspace.
   */
  async cancelAll(workspaceId: string, id: string): Promise<MultiAgentCancelResult> {
    const runIds = await this.deps.store.runningRunIds(workspaceId, id);
    if (!runIds) throw new NotFoundError('Multi-agent run not found');
    let cancelled = 0;
    for (const runId of runIds) {
      if (await this.deps.control.cancel(workspaceId, runId)) cancelled += 1;
    }
    return { cancelled };
  }

  /**
   * @param stored The column as read from storage.
   * @param caseIds Eval case id by finding id (SPEC-05 AC-21).
   * @returns The contract column with its queue-aware status.
   */
  private toColumn(stored: StoredColumn, caseIds: Map<string, string>): AgentColumn {
    const { dbStatus, findings, ...rest } = stored;
    return {
      ...rest,
      status: columnStatus(dbStatus, this.deps.queue.isQueued(stored.run_id)),
      findings: findings.map((f) => ({ ...f, eval_case_id: caseIds.get(f.id) ?? null })),
    };
  }
}
