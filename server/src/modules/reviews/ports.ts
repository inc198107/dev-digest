import type { RunDetail } from '@devdigest/shared';

/**
 * Ports of the run-detail use case. Declared here, in the core's vocabulary
 * (contract shapes, no Drizzle types); implemented by `ReviewRepository` and wired in the
 * routes plugin from the container's `reviewRepo`.
 */

/** Reverse link from findings to the eval cases created from them (SPEC-05 AC-21). */
export interface EvalCaseLinkReader {
  /**
   * @param workspaceId Tenant scope.
   * @param findingIds Finding ids to look up.
   * @returns Eval case id by finding id; findings without a case are absent.
   */
  byFindingIds(workspaceId: string, findingIds: string[]): Promise<Map<string, string>>;
}

/** Read side of one review run: its summary, the PR it ran on and the review it produced. */
export interface RunDetailReader {
  /**
   * @param workspaceId Tenant scope: a run of another workspace is reported as absent.
   * @param runId `agent_runs.id`.
   * @returns The run with its PR coordinates and review (null when none was saved), or null
   *   when the run does not exist in the workspace.
   */
  getRunDetail(workspaceId: string, runId: string): Promise<RunDetail | null>;
}

/** What one `agent_runs` insert needs (SPEC-06 AC-1, AC-3, AC-5). */
export interface NewAgentRun {
  workspaceId: string;
  agentId: string | null;
  prId: string;
  provider: string | null;
  model: string | null;
  /** Shared by every run of one review request. */
  batchId: string | null;
  /** The multi-agent run these rows belong to, or null for a single-agent run. */
  multiAgentRunId: string | null;
}

/**
 * The writes of starting a review, bound to one transaction (SPEC-06 AC-6). Implemented by the
 * start repository; the use case reaches it only through {@link ReviewStartUnitOfWork}.
 */
export interface ReviewStartStore {
  /**
   * @param input Workspace, PR and the run being retried (null for a first attempt).
   * @returns The id of the new `multi_agent_runs` row.
   */
  createMultiAgentRun(input: { workspaceId: string; prId: string; retryOfId: string | null }): Promise<string>;
  /**
   * Inserts a `running` row; rows of one request must be inserted in request order.
   * @param input The run to create.
   * @returns The id of the new `agent_runs` row (the run id).
   */
  createAgentRun(input: NewAgentRun): Promise<string>;
}

/** One transaction around the whole start of a review request (SPEC-06 AC-6). */
export interface ReviewStartUnitOfWork {
  /**
   * @param work Writes to run against the transaction-bound store; no I/O besides the store.
   * @returns What `work` returns, after the transaction commits.
   */
  run<T>(work: (store: ReviewStartStore) => Promise<T>): Promise<T>;
}

/** Read side the start use case needs for a `retryOf` check (SPEC-06 AC-13). */
export interface MultiAgentRunLookup {
  /**
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The run's id and PR, or undefined when it is absent in the workspace.
   */
  findMultiAgentRunRef(workspaceId: string, id: string): Promise<{ id: string; prId: string } | undefined>;
}

/**
 * The run-event signals cancellation needs. `RunBus` fits structurally, so the application ring
 * never imports `platform/sse.ts`.
 */
export interface RunSignals {
  publish(runId: string, kind: 'info' | 'tool' | 'result' | 'error', msg: string, data?: unknown): unknown;
  cancel(runId: string): void;
  complete(runId: string): void;
  isCancelled(runId: string): boolean;
}

/** Status writes the cancellation of a run needs; implemented by the review repository. */
export interface RunStatusStore {
  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns True when the run exists in the workspace (a foreign run counts as absent).
   */
  runExistsInWorkspace(workspaceId: string, runId: string): Promise<boolean>;
  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns True when the row was `running` and is now `cancelled`.
   */
  cancelRunIfRunning(workspaceId: string, runId: string): Promise<boolean>;
  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns The run's `multi_agent_run_id`, or null.
   */
  multiAgentRunIdOf(workspaceId: string, runId: string): Promise<string | null>;
  /**
   * Stamps `completed_at` once no run of the multi-agent run is still `running`.
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns True when this call stamped it.
   */
  completeMultiAgentRunIfDone(workspaceId: string, id: string): Promise<boolean>;
}
