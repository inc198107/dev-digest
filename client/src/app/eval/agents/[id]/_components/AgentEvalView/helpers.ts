import type { Agent, EvalCaseSummary } from "@devdigest/shared";
import { ApiError } from "@/lib/api";

/**
 * @param cases The agent's cases, or undefined while they load.
 * @returns How many cases are active (drafts do not run, SPEC-05 AC-68).
 */
export function countActiveCases(cases: EvalCaseSummary[] | undefined): number {
  return (cases ?? []).filter((c) => c.status === "active").length;
}

/**
 * @param err A query error.
 * @returns True for a 404 envelope: the agent is unknown or belongs to another workspace (AC-137).
 */
export function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

/**
 * @param agents All agents of the workspace, or undefined while they load.
 * @param current The agent shown on the page.
 * @returns Selector options; the current agent is always present, even before the list arrives.
 */
export function agentOptions(
  agents: Agent[] | undefined,
  current: Pick<Agent, "id" | "name">,
): { value: string; label: string }[] {
  const options = (agents ?? []).map((a) => ({ value: a.id, label: a.name }));
  return options.some((o) => o.value === current.id) ? options : [{ value: current.id, label: current.name }, ...options];
}
