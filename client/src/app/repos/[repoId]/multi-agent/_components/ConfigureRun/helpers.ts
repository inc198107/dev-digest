import type { PrMeta } from "@devdigest/shared";

/**
 * Parse the `?agents=` query value into agent ids.
 * @param raw - the raw query value, or null when absent
 * @returns the listed ids, or null when the parameter is absent or lists nothing
 */
export function parseAgentsParam(raw: string | null): string[] | null {
  if (raw === null) return null;
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  return ids.length > 0 ? ids : null;
}

/**
 * Pull requests offered by the selector (SPEC-06 AC-72, AC-73): every PR except `stale` ones,
 * plus the selected PR even when it is stale (it arrives through `?pr=`).
 * @param pulls - pull requests of the repo
 * @param selected - the currently selected PR, if any
 * @returns the PRs to list, in their original order
 */
export function selectablePulls(pulls: PrMeta[], selected: PrMeta | undefined): PrMeta[] {
  return pulls.filter((p) => p.status !== "stale" || p.number === selected?.number);
}

/**
 * Ids of the checked agents that start in a run, in list order.
 * @param enabledIds - ids of the enabled agents in their display order
 * @param checked - ids that are checked
 * @returns the checked ids in display order
 */
export function checkedInOrder(enabledIds: string[], checked: ReadonlySet<string>): string[] {
  return enabledIds.filter((id) => checked.has(id));
}

/** Label key of the run button for a number of checked agents (SPEC-06 AC-80). */
export type RunLabelKey = "runNone" | "runOne" | "runMany";

/**
 * @param count - number of checked agents
 * @returns the catalog key of the run button label
 */
export function runLabelKey(count: number): RunLabelKey {
  if (count <= 0) return "runNone";
  return count === 1 ? "runOne" : "runMany";
}
