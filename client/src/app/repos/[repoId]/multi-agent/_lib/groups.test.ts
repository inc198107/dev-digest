import { describe, it, expect } from "vitest";
import type { FindingGroup, FindingRecord, GroupTake } from "@devdigest/shared";
import { groupByFindingId, otherAgentsInGroup } from "./groups";

/** Builds a take of one run. */
function take(run_id: string, stance: GroupTake["stance"]): GroupTake {
  return { run_id, agent_id: run_id, agent_name: run_id, stance, finding_id: null, severity: null, run_status: "done" };
}

const group = {
  id: "f1",
  file: "a.ts",
  start_line: 1,
  end_line: 2,
  title: "t",
  max_severity: "WARNING",
  flagged_count: 2,
  is_conflict: true,
  findings: [{ id: "f1" }, { id: "f2" }] as unknown as FindingRecord[],
  takes: [take("r1", "flagged"), take("r2", "flagged"), take("r3", "did_not_flag"), take("r4", "no_result")],
} satisfies FindingGroup;

describe("group helpers", () => {
  it("SPEC-06 AC-132 indexes every finding id to its group", () => {
    const index = groupByFindingId([group]);
    /** Both findings of the group point to it. */
    expect(index.get("f1")).toBe(group);
    /** The second finding of the group points to the same group (AC-132). */
    expect(index.get("f2")).toBe(group);
    /** An unknown finding has no group. */
    expect(index.get("nope")).toBeUndefined();
  });

  it("SPEC-06 AC-132 lists only the other runs that flagged the group", () => {
    /** The own run, the run that did not flag and the run without a result are left out. */
    expect(otherAgentsInGroup(group, "r1").map((t) => t.run_id)).toEqual(["r2"]);
    /** A finding without a group has no chips. */
    expect(otherAgentsInGroup(undefined, "r1")).toEqual([]);
  });
});
