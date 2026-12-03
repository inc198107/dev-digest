import type { RunDetail } from '@devdigest/shared';

/**
 * Ports of the run-detail use case. Declared here, in the core's vocabulary
 * (contract shapes, no Drizzle types); implemented by `ReviewRepository` and wired in the
 * routes plugin from the container's `reviewRepo`.
 */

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
