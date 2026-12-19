import type { AgentColumn, MultiAgentColumnStatus } from "@devdigest/shared";

/** The two result layouts of the page (SPEC-06 AC-92). */
export type ResultsView = "columns" | "tabs";

/** Layouts in switch order. */
export const RESULTS_VIEWS: readonly ResultsView[] = ["columns", "tabs"];

/**
 * Parse the `?view=` query value; anything but `tabs` is the default Columns view.
 * @param value - raw query value
 * @returns the layout to show
 */
export function parseView(value: string | null): ResultsView {
  return value === "tabs" ? "tabs" : "columns";
}

/**
 * Whether an agent run has not ended yet.
 * @param status - status of one agent run
 */
export function isActive(status: MultiAgentColumnStatus): boolean {
  return status === "queued" || status === "running";
}

/**
 * Agent ids that "Retry failed agents" re-runs: failed or cancelled columns whose agent still exists
 * (SPEC-06 AC-134).
 * @param columns - the columns of the run, in creation order
 * @returns the ids, in column order, without duplicates
 */
export function retryableAgentIds(columns: AgentColumn[]): string[] {
  const ids: string[] = [];
  for (const c of columns) {
    if ((c.status === "failed" || c.status === "cancelled") && c.agent_id && !ids.includes(c.agent_id)) {
      ids.push(c.agent_id);
    }
  }
  return ids;
}

/**
 * Path of the Configure run page, pre-filled with the PR and the agents of the run (SPEC-06 AC-91).
 * @param repoId - repository id of the run
 * @param prNumber - pull request number
 * @param columns - the columns of the run
 */
export function configureHref(repoId: string, prNumber: number, columns: AgentColumn[]): string {
  const agents = columns.flatMap((c) => (c.agent_id ? [c.agent_id] : []));
  const query = `pr=${prNumber}&agents=${agents.map(encodeURIComponent).join(",")}`;
  return `${configureBase(repoId)}?${query}`;
}

/**
 * Path of the Configure run page without a prefill.
 * @param repoId - repository id
 */
export function configureBase(repoId: string): string {
  return `/repos/${encodeURIComponent(repoId)}/multi-agent`;
}

/**
 * Path of a results page.
 * @param repoId - repository id
 * @param runId - multi-agent run id
 * @param view - optional layout to keep in the query
 */
export function resultsHref(repoId: string, runId: string, view?: ResultsView): string {
  const base = `${configureBase(repoId)}/${encodeURIComponent(runId)}`;
  return view ? `${base}?view=${view}` : base;
}

/** One status change found between two polls. */
export interface StatusChange {
  agent: string | null;
  status: MultiAgentColumnStatus;
  /** Findings count; set only for a run that turned done. */
  findings: number | null;
}

/**
 * Columns whose status differs from the previous poll (SPEC-06 AC-142). Columns that were not in
 * the previous poll are not reported.
 * @param previous - run id to status of the previous poll
 * @param columns - columns of the current poll
 */
export function statusChanges(previous: ReadonlyMap<string, MultiAgentColumnStatus>, columns: AgentColumn[]): StatusChange[] {
  return columns.flatMap((c) => {
    const before = previous.get(c.run_id);
    if (before === undefined || before === c.status) return [];
    return [{ agent: c.agent_name, status: c.status, findings: c.status === "done" ? c.findings.length : null }];
  });
}
