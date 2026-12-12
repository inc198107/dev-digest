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
