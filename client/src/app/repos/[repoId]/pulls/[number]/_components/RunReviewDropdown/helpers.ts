import { MAX_AGENTS_PER_RUN } from "@/lib/run-estimates";

/** Which launch button the picker shows for a selection size. */
export type LaunchMode = "none" | "one" | "many" | "tooMany";

/**
 * Classify the launch button by how many agents are selected (AC-61, AC-62).
 * @param count - number of selected agents
 * @returns `none` for 0, `one` for 1, `many` for 2..8, `tooMany` above the limit
 */
export function launchMode(count: number): LaunchMode {
  if (count <= 0) return "none";
  if (count === 1) return "one";
  return count <= MAX_AGENTS_PER_RUN ? "many" : "tooMany";
}

/**
 * Effective selection: all enabled agents until the user touches the picker (AC-57),
 * afterwards the stored choice limited to agents that are still enabled.
 * @param stored - the user's choice, `null` when untouched
 * @param enabledIds - ids of the enabled agents, in list order
 * @returns the selected ids, in list order
 */
export function effectiveSelection(stored: string[] | null, enabledIds: string[]): string[] {
  if (stored === null) return enabledIds;
  const set = new Set(stored);
  return enabledIds.filter((id) => set.has(id));
}
