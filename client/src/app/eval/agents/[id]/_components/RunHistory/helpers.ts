import type { EvalRunRecord } from "@devdigest/shared";

/** Maximum number of runs selected for Compare (SPEC-05 AC-113). */
export const MAX_SELECTED = 2;

/**
 * @param run A run record.
 * @returns True when the run is no longer `running`, so it can be selected for Compare (AC-112).
 */
export function isTerminal(run: EvalRunRecord): boolean {
  return run.status !== "running";
}

/**
 * @param runs Runs in any order.
 * @returns A copy, newest start first (SPEC-05 AC-109).
 */
export function newestFirst(runs: EvalRunRecord[]): EvalRunRecord[] {
  return [...runs].sort((a, b) => b.ran_at.localeCompare(a.ran_at));
}

/**
 * @param iso An ISO timestamp.
 * @returns A short local date and time, e.g. "Dec 5, 12:00 PM".
 */
export function formatStarted(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Toggle a run in the selection. Selecting a third run drops the earlier selection and keeps the
 * new one (SPEC-05 AC-113).
 * @param selected Selected run ids, oldest selection first.
 * @param id The run whose checkbox was toggled.
 * @returns The new selection.
 */
export function toggleSelection(selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  return [...selected, id].slice(-MAX_SELECTED);
}

/**
 * @param runs All runs of the agent.
 * @param selected Two selected run ids.
 * @returns The earlier-started run as `oldId` and the later-started as `newId` (SPEC-05 AC-115),
 *   or null unless exactly two known runs are selected.
 */
export function orderForCompare(runs: EvalRunRecord[], selected: string[]): { oldId: string; newId: string } | null {
  const picked = runs.filter((r) => selected.includes(r.id)).sort((a, b) => a.ran_at.localeCompare(b.ran_at));
  const [first, second] = picked;
  return picked.length === MAX_SELECTED && first && second ? { oldId: first.id, newId: second.id } : null;
}
