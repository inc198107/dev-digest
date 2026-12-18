import type { AgentColumn, FindingRecord } from '@devdigest/shared';
import type { EstimateRun } from '../domain/run-estimates.js';

/**
 * Ports of the multi-agent read use cases (SPEC-06 AC-29 to AC-51). Declared in the core's
 * vocabulary (contract shapes, no Drizzle types); implemented by `MultiAgentRunsRepository`
 * and wired from the container.
 */

/** The `multi_agent_runs` row with the PR it belongs to. */
export interface MultiAgentRunHead {
  id: string;
  prId: string;
  repoId: string;
  prNumber: number;
  prTitle: string;
  ranAt: Date;
  completedAt: Date | null;
  retryOfId: string | null;
}

/**
 * One local agent run of a multi-agent run, as the repository read it. `dbStatus` is the stored
 * `agent_runs.status`; the use case turns it into a column status with the queue.
 */
export interface StoredColumn extends Omit<AgentColumn, 'status' | 'findings'> {
  dbStatus: string | null;
  findings: FindingRecord[];
}

/** The slice of a stored column the list and the totals need. */
export type StoredColumnTotals = Pick<
  StoredColumn,
  'run_id' | 'dbStatus' | 'tokens_in' | 'tokens_out' | 'cost_usd'
>;

/** Read side of multi-agent runs. Every method is scoped by workspace. */
export interface MultiAgentRunReader {
  /**
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The run and its local columns in order `ran_at ASC, id ASC` (findings carry
   *   attribution), or undefined when it is absent in the workspace.
   */
  getRun(
    workspaceId: string,
    id: string,
  ): Promise<{ head: MultiAgentRunHead; columns: StoredColumn[] } | undefined>;
  /**
   * @param workspaceId Tenant scope.
   * @param prId `pull_requests.id`.
   * @returns Every multi-agent run of the PR, newest first (`ran_at DESC, id DESC`), each with
   *   its local columns.
   */
  listForPull(
    workspaceId: string,
    prId: string,
  ): Promise<{ head: MultiAgentRunHead; columns: StoredColumnTotals[] }[]>;
  /**
   * @param workspaceId Tenant scope.
   * @param prId `pull_requests.id`.
   * @returns True when the PR exists in the workspace.
   */
  pullExists(workspaceId: string, prId: string): Promise<boolean>;
  /**
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The ids of the local runs whose stored status is still `running` (queued ones
   *   included), or undefined when the multi-agent run is absent in the workspace.
   */
  runningRunIds(workspaceId: string, id: string): Promise<string[] | undefined>;
}

/** An agent and its current model. */
export interface AgentModel {
  agentId: string;
  model: string;
}

/** Read side of the estimates (AC-46 to AC-49). */
export interface RecentRunsReader {
  /**
   * @param workspaceId Tenant scope.
   * @returns Every agent of the workspace, disabled ones included, with its current model.
   */
  agentsWithModel(workspaceId: string): Promise<AgentModel[]>;
  /**
   * @param workspaceId Tenant scope.
   * @param pairs Agents with the model the runs must have used.
   * @param limit How many of the newest runs to take per agent.
   * @returns Per agent id, its newest `done`, `source='local'` runs on that model (at most
   *   `limit`); agents without such runs may be absent.
   */
  lastDoneLocalRuns(
    workspaceId: string,
    pairs: readonly AgentModel[],
    limit: number,
  ): Promise<Map<string, EstimateRun[]>>;
}

/** Whether a run waits for a free slot in this process. */
export interface QueuedRunsReader {
  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns True while the run waits for a slot.
   */
  isQueued(runId: string): boolean;
}

/** Cancels one run. */
export interface RunCanceller {
  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns True when the run was waiting or running; false when it had already finished.
   */
  cancel(workspaceId: string, runId: string): Promise<boolean>;
}
