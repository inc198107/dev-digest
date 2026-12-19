import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentColumn, FindingGroup, FindingRecord, GroupTake, MultiAgentRun } from "@devdigest/shared";
import runs from "../../../../../../../../messages/en/runs.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

import { ColumnsView } from "./ColumnsView";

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

function setup(run: MultiAgentRun, onViewTrace = vi.fn(), onShowGroup = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ runs, prReview, eval: evalMessages }}>
        <ColumnsView run={run} onViewTrace={onViewTrace} onShowGroup={onShowGroup} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onViewTrace, onShowGroup };
}

describe("ColumnsView", () => {
  it("SPEC-06 AC-98 AC-99 AC-100 AC-104 AC-106 one column per run in order with header, stats and footer", () => {
    const f = finding("f0");
    const { onViewTrace } = setup(makeRun([column(0, { findings: [f] }), column(1)]));
    const regions = screen.getAllByRole("region");
    /** Columns keep the order of run.columns. */
    expect(regions.map((r) => r.getAttribute("aria-label"))).toEqual(["Agent 0 column", "Agent 1 column"]);
    const first = within(regions[0]!);
    /** The done header shows status text, seconds, cost and the score number. */
    expect(first.getByText("Done")).toBeInTheDocument();
    /** The duration is shown in seconds with one decimal (AC-99). */
    expect(first.getByText("12.4s")).toBeInTheDocument();
    /** The cost is shown in dollars with three decimals (AC-99). */
    expect(first.getByText("$0.014")).toBeInTheDocument();
    /** The score is shown as a plain number in the header (AC-100). */
    expect(first.getByText("80")).toBeInTheDocument();
    /** The footer has a plural findings counter and a real View trace button. */
    expect(first.getByText("1 finding")).toBeInTheDocument();
    /** An agent without findings reads the plural form "0 findings" (AC-104). */
    expect(within(regions[1]!).getByText("0 findings")).toBeInTheDocument();
    fireEvent.click(first.getByRole("button", { name: "View trace" }));
    /** View trace hands the column's run id to the caller so the right trace opens (AC-106). */
    expect(onViewTrace).toHaveBeenCalledWith("run0");
  });

  it("SPEC-06 AC-102 AC-103 findings sorted by severity then file then line, empty column says No findings.", () => {
    const fs = [
      finding("a", { severity: "SUGGESTION", title: "Sugg" }),
      finding("b", { severity: "CRITICAL", title: "Crit", file: "z.ts" }),
      finding("c", { severity: "CRITICAL", title: "Crit early", file: "a.ts", start_line: 3 }),
    ];
    setup(makeRun([column(0, { findings: fs }), column(1)]));
    const first = within(screen.getAllByRole("region")[0]!);
    /** Severity is read as text (Critical), titles and file:line are plain text in sorted order. */
    expect(first.getAllByText(/^Crit( early)?$/).map((e) => e.textContent)).toEqual(["Crit early", "Crit"]);
    /** The finding location is plain file:line text (AC-102). */
    expect(first.getByText("a.ts:3")).toBeInTheDocument();
    /** Severity is read as text, once per Critical finding, not only by colour (AC-102). */
    expect(first.getAllByText("Critical")).toHaveLength(2);
    /** A column without findings states it explicitly (AC-103). */
    expect(within(screen.getAllByRole("region")[1]!).getByText("No findings.")).toBeInTheDocument();
  });

  it("SPEC-06 AC-99 AC-101 AC-141 deleted agent fallback and failed or cancelled show error or status", () => {
    setup(
      makeRun([
        column(0, { agent_name: null, agent_id: null }),
        column(1, { status: "failed", error: "boom **raw**", score: null, duration_ms: null, cost_usd: null }),
        column(2, { status: "cancelled", error: null }),
      ]),
    );
    /** A deleted agent falls back to a named placeholder, so the column keeps an accessible name (AC-99). */
    expect(screen.getByRole("region", { name: "Deleted agent column" })).toBeInTheDocument();
    /** The error is plain text, markdown is not rendered. */
    expect(screen.getByText("boom **raw**")).toBeInTheDocument();
    const cancelled = within(screen.getByRole("region", { name: "Agent 2 column" }));
    /** Without an error text the status itself is shown (header label plus body note). */
    expect(cancelled.getAllByText("Cancelled")).toHaveLength(2);
    /** A failed column does not claim "No findings.", since the run produced no result (AC-101). */
    expect(within(screen.getByRole("region", { name: "Agent 1 column" })).queryByText("No findings.")).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-105 scrolls horizontally above 5 columns with a 220px minimum width", () => {
    setup(makeRun([0, 1, 2, 3, 4, 5].map((i) => column(i))));
    /** Six columns switch the row to overflowX auto. */
    expect(screen.getByTestId("columns-row")).toHaveStyle({ overflowX: "auto" });
    /** Columns keep a 220px minimum width and are positioned for the overlay marker (AC-105). */
    expect(screen.getAllByRole("region")[0]).toHaveStyle({ minWidth: "220px", position: "relative" });
    cleanup();
    setup(makeRun([0, 1, 2, 3, 4].map((i) => column(i))));
    /** Five columns fit without scrolling. */
    expect(screen.getByTestId("columns-row")).not.toHaveStyle({ overflowX: "auto" });
  });

  it("SPEC-06 AC-132 AC-146 AC-147 also flagged chips use palette markers and strings come from the catalog", () => {
    const f0 = finding("f0");
    const f1 = finding("f1");
    const { onShowGroup } = setup(
      makeRun(
        [column(0, { findings: [f0] }), column(1, { findings: [f1] })],
        [makeGroup("f0", [f0, f1], [take(0, "f0"), take(1, "f1")])],
      ),
    );
    /** Every marker dot carries its own palette colour by position. */
    const dots = screen.getAllByTestId("agent-marker-dot");
    /** Markers of different agents use different palette colours (AC-146). */
    expect(new Set(dots.map((d) => (d as HTMLElement).style.background)).size).toBeGreaterThan(1);
    fireEvent.click(screen.getAllByRole("button", { name: "Go to the group also flagged by Agent 1" })[0]!);
    /** Activating a chip reports the group id so the caller can focus that group (AC-132). */
    expect(onShowGroup).toHaveBeenCalledWith("f0");
  });
});
