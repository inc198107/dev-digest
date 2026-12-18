import { describe, it, expect } from "vitest";
import type { FindingRecord, ReviewRecord, SmartDiffGroup } from "@devdigest/shared";
import { agentIdByFinding, diffFindings, groupFindingFiles, pickLatestReviewPerAgent, severityLabelKey } from "./helpers";

/** Builds a minimal finding. */
function finding(id: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: id,
    file: "a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "r",
    confidence: 0.9,
    review_id: "rv",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  } as FindingRecord;
}

/** Builds a minimal review. */
function review(id: string, agent: string | null, over: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id,
    pr_id: "pr",
    agent_id: agent,
    run_id: null,
    kind: "review",
    verdict: null,
    summary: null,
    score: null,
    model: null,
    created_at: "2026-01-01",
    findings: [],
    ...over,
  } as ReviewRecord;
}

describe("pickLatestReviewPerAgent", () => {
  it("keeps only the newest review of an agent and ignores summaries", () => {
    const out = pickLatestReviewPerAgent([
      review("new", "a1"),
      review("sum", "a2", { kind: "summary" }),
      review("old", "a1"),
    ]);
    expect(out.map((r) => r.id)).toEqual(["new"]);
  });

  it("skips reviews without an agent", () => {
    const out = pickLatestReviewPerAgent([review("anon", null), review("a", "a1")]);
    expect(out.map((r) => r.id)).toEqual(["a"]);
  });
});

describe("diffFindings", () => {
  it("excludes dismissed findings but keeps accepted ones", () => {
    const out = diffFindings([
      review("r", "a1", {
        findings: [
          finding("ok"),
          finding("gone", { dismissed_at: "x" }),
          finding("acc", { accepted_at: "x" }),
        ],
      }),
    ]);
    expect(out.map((f) => f.id)).toEqual(["ok", "acc"]);
  });
});

describe("severityLabelKey", () => {
  it("maps severities to caption keys", () => {
    expect(severityLabelKey("CRITICAL")).toBe("blocker");
    expect(severityLabelKey("WARNING")).toBe("warning");
    expect(severityLabelKey("SUGGESTION")).toBe("suggestion");
    expect(severityLabelKey("INFO")).toBeNull();
  });
});

describe("groupFindingFiles", () => {
  it("counts files, not findings", () => {
    const group: SmartDiffGroup = {
      role: "core",
      files: [
        { path: "a", additions: 1, deletions: 0, finding_lines: [1, 2, 3] },
        { path: "b", additions: 1, deletions: 0, finding_lines: [4, 5] },
        { path: "c", additions: 1, deletions: 0, finding_lines: [] },
      ],
    };
    expect(groupFindingFiles(group)).toBe(2);
  });
});

describe("agentIdByFinding", () => {
  it("maps findings of the latest review per agent to that agent and skips agent-less reviews", () => {
    const map = agentIdByFinding([
      review("anon", null, { findings: [finding("x")] }),
      review("new", "a1", { findings: [finding("f1")] }),
      review("old", "a1", { findings: [finding("f2")] }),
      review("b", "a2", { findings: [finding("f3")] }),
    ]);
    /** each finding maps to the agent of the latest review of that agent, and agent-less reviews are skipped */
    expect(Object.fromEntries(map)).toEqual({ f1: "a1", f3: "a2" });
  });
});
