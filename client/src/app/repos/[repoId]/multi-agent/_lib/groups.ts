import type { FindingGroup, GroupTake } from "@devdigest/shared";

/**
 * Index the groups by the id of every finding they hold.
 * @param groups - the groups of a multi-agent run
 * @returns finding id to its group; each finding is in exactly one group
 */
export function groupByFindingId(groups: readonly FindingGroup[]): Map<string, FindingGroup> {
  const index = new Map<string, FindingGroup>();
  for (const group of groups) {
    for (const finding of group.findings) index.set(finding.id, group);
  }
  return index;
}

/**
 * The other agent runs that flagged the same group (SPEC-06 AC-132).
 * @param group - the group of a finding, if it has one
 * @param runId - the run whose column shows the finding
 * @returns takes with the stance `flagged` of the other runs, in column order
 */
export function otherAgentsInGroup(group: FindingGroup | undefined, runId: string): GroupTake[] {
  if (!group) return [];
  return group.takes.filter((take) => take.stance === "flagged" && take.run_id !== runId);
}
