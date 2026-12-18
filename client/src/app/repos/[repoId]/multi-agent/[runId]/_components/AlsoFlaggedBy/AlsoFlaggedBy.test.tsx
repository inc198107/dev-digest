import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentColumn, FindingGroup, FindingRecord, GroupTake, MultiAgentRun } from "@devdigest/shared";
import runs from "../../../../../../../../messages/en/runs.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

import { AlsoFlaggedBy } from "./AlsoFlaggedBy";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

function finding(id: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: `Title ${id}`,
    file: "src/a.ts",
    start_line: 10,
    end_line: 10,
    rationale: "Because **bold**.",
    suggestion: null,
    confidence: 0.8,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "rev",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  } as FindingRecord;
}

function column(i: number, over: Partial<AgentColumn> = {}): AgentColumn {
  return {
    run_id: `run${i}`,
    agent_id: `ag${i}`,
    agent_name: `Agent ${i}`,
    provider: "openrouter",
    model: "m",
    status: "done",
    error: null,
    verdict: null,
    summary: `Summary ${i}`,
    grounding: null,
    review_id: "rev",
    score: 80,
    duration_ms: 12400,
    tokens_in: 1,
    tokens_out: 1,
    cost_usd: 0.014,
    findings: [],
    ...over,
  };
}

function makeRun(columns: AgentColumn[], groups: FindingGroup[] = []): MultiAgentRun {
  return {
    id: "mar1",
    pr_id: "pr1",
    repo_id: "repo1",
    pr_number: 7,
    pr_title: "T",
    ran_at: "2026-01-01T00:00:00Z",
    completed_at: null,
    retry_of_id: null,
    status: "done",
    agent_count: columns.length,
    wall_clock_ms: 1000,
    total_tokens: 2,
    total_cost_usd: 0.1,
    columns,
    groups,
  };
}

function makeGroup(id: string, findings: FindingRecord[], takes: GroupTake[]): FindingGroup {
  return {
    id,
    file: "src/a.ts",
    start_line: 10,
    end_line: 10,
    title: "g",
    max_severity: "WARNING",
    flagged_count: takes.length,
    is_conflict: false,
    findings,
    takes,
  };
}

function take(i: number, findingId: string | null): GroupTake {
  return {
    run_id: `run${i}`,
    agent_id: `ag${i}`,
    agent_name: `Agent ${i}`,
    stance: findingId ? "flagged" : "did_not_flag",
    finding_id: findingId,
    severity: findingId ? "WARNING" : null,
    run_status: "done",
  };
}

function setup(run: MultiAgentRun, onShowGroup = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ runs, prReview, eval: evalMessages }}>
        <AlsoFlaggedBy run={run} runId="run0" findingId="f0" onShowGroup={onShowGroup} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return onShowGroup;
}

describe("AlsoFlaggedBy", () => {
  it("SPEC-06 AC-132 shows a chip per other flagging agent and reports the group on click", () => {
    const f0 = finding("f0");
    const f1 = finding("f1");
    const run = makeRun(
      [column(0, { findings: [f0] }), column(1, { findings: [f1] }), column(2)],
      [makeGroup("f0", [f0, f1], [take(0, "f0"), take(1, "f1"), take(2, null)])],
    );
    const onShowGroup = setup(run);
    /** Only the other agent that flagged the group gets a chip; the one that did not flag is skipped. */
    expect(screen.getByText("Also flagged by")).toBeInTheDocument();
    const chips = screen.getAllByRole("button");
    /** Exactly one chip is rendered: the other flagging agent (AC-132). */
    expect(chips).toHaveLength(1);
    /** The chip's accessible name tells a screen-reader user which agent it leads to (AC-132). */
    expect(chips[0]).toHaveAccessibleName("Go to the group also flagged by Agent 1");
    fireEvent.click(chips[0]!);
    /** Activation hands the group id to the caller, which owns focus and filters. */
    expect(onShowGroup).toHaveBeenCalledWith("f0");
  });

  it("SPEC-06 AC-132 renders nothing when no other agent flagged the finding", () => {
    const f0 = finding("f0");
    const run = makeRun([column(0, { findings: [f0] })], [makeGroup("f0", [f0], [take(0, "f0")])]);
    setup(run);
    /** A finding flagged only by its own agent has no label and no chips. */
    expect(screen.queryByText("Also flagged by")).not.toBeInTheDocument();
    /** A finding flagged only by its own agent offers no navigation buttons (AC-132). */
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
