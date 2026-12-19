import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentColumn, FindingGroup, FindingRecord, GroupTake, MultiAgentRun } from "@devdigest/shared";
import runs from "../../../../../../../../messages/en/runs.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

import { TabsView } from "./TabsView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const fetchMock = vi.fn();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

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
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ finding: finding("f0") }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  const invalidate = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ runs, prReview, eval: evalMessages }}>
        <TabsView run={run} onViewTrace={onViewTrace} onShowGroup={onShowGroup} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { onViewTrace, onShowGroup, invalidate };
}

describe("TabsView", () => {
  it("SPEC-06 AC-107 AC-108 AC-109 AC-114 accessible tabs, first selected, summary card with stats, failed tab shows error", () => {
    const { onViewTrace } = setup(
      makeRun([column(0, { summary: "Looks **fine**" }), column(1, { summary: null }), column(2, { status: "failed", error: "x" })]),
    );
    const tabs = screen.getAllByRole("tab");
    /** The tab strip is a tablist named Agents for assistive tech (AC-107). */
    expect(screen.getByRole("tablist", { name: "Agents" })).toBeInTheDocument();
    /** One tab per column; the first is selected when the view opens. */
    expect(tabs).toHaveLength(3);
    /** The first tab is selected when the view opens (AC-108). */
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    /** Only one tab is selected at a time (AC-108). */
    expect(tabs[1]).toHaveAttribute("aria-selected", "false");
    /** Done tabs show the score, others their status text. */
    expect(tabs[0]).toHaveTextContent("Score 80");
    /** A failed run shows its status text in the tab, not a score (AC-109). */
    expect(tabs[2]).toHaveTextContent("Failed");
    const panel = within(screen.getByRole("tabpanel"));
    /** The summary is plain text and the stats line combines seconds and cost. */
    expect(panel.getByText("Looks **fine**")).toBeInTheDocument();
    /** The stats line combines seconds and cost (AC-109). */
    expect(panel.getByText("12.4s · $0.014")).toBeInTheDocument();
    fireEvent.click(panel.getByRole("button", { name: "View trace" }));
    /** View trace hands the run id of the active tab to the caller (AC-114). */
    expect(onViewTrace).toHaveBeenCalledWith("run0");
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    /** Arrow keys move the selection and show the next column. */
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute("aria-selected", "true");
    /** A column without a summary says so explicitly (AC-109). */
    expect(screen.getByText("No summary.")).toBeInTheDocument();
    fireEvent.keyDown(screen.getAllByRole("tab")[1]!, { key: "End" });
    /** A failed tab shows status and error instead of findings, plus View trace (AC-114). */
    const failedPanel = within(screen.getByRole("tabpanel"));
    /** The error text of a failed run is shown to the user (AC-114). */
    expect(failedPanel.getByText("x")).toBeInTheDocument();
    /** A failed run still offers View trace so the cause can be inspected (AC-114). */
    expect(failedPanel.getByRole("button", { name: "View trace" })).toBeInTheDocument();
    /** A failed run must not claim it has no findings (AC-114). */
    expect(failedPanel.queryByText("No findings.")).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-110 AC-112 AC-102 renders full finding cards in order with Learn unavailable", () => {
    const fs = [finding("a", { severity: "SUGGESTION", title: "Sugg" }), finding("b", { severity: "CRITICAL", title: "Crit" })];
    setup(makeRun([column(0, { findings: fs })]));
    const panel = within(screen.getByRole("tabpanel"));
    /** Cards come in severity order and each carries the blocked Learn button. */
    const titles = panel.getAllByText(/^(Sugg|Crit)$/).map((e) => e.textContent);
    /** Finding cards come in severity order, critical first (AC-102). */
    expect(titles).toEqual(["Crit", "Sugg"]);
    /** Every card carries its own Learn button (AC-112). */
    expect(panel.getAllByRole("button", { name: /Learn/ })).toHaveLength(2);
  });

  it("SPEC-06 AC-103 an agent without findings says No findings.", () => {
    setup(makeRun([column(0)]));
    /** An agent without findings states it explicitly (AC-103). */
    expect(within(screen.getByRole("tabpanel")).getByText("No findings.")).toBeInTheDocument();
  });

  it("SPEC-06 AC-111 AC-113 Accept posts to the finding endpoint and refreshes the run", async () => {
    const f = finding("f0");
    const { invalidate } = setup(makeRun([column(0, { findings: [f] })]));
    fireEvent.click(within(screen.getByRole("tabpanel")).getByRole("button", { name: /Accept/ }));
    /** Pressing Accept performs a network request (AC-111). */
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0]!;
    /** The mutation hits POST /findings/:id/accept. */
    expect(String(url)).toContain("/findings/f0/accept");
    /** Accept uses the POST method (AC-111). */
    expect((init as RequestInit).method).toBe("POST");
    /** Success invalidates the multi-agent run key so both pages refresh. */
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["multi-agent-run"] }));
  });

  it("SPEC-06 AC-132 AC-146 shows Also flagged by under a finding and a deleted agent fallback", () => {
    const f0 = finding("f0");
    const f1 = finding("f1");
    const { onShowGroup } = setup(
      makeRun(
        [column(0, { findings: [f0] }), column(1, { findings: [f1], agent_name: null })],
        [makeGroup("f0", [f0, f1], [take(0, "f0"), { ...take(1, "f1"), agent_name: null }])],
      ),
    );
    /** A deleted agent gets a fallback name in its tab (AC-146). */
    expect(screen.getAllByRole("tab")[1]).toHaveTextContent("Deleted agent");
    fireEvent.click(screen.getByRole("button", { name: "Go to the group also flagged by Deleted agent" }));
    /** Activating the chip reports the group id so the caller can navigate (AC-132). */
    expect(onShowGroup).toHaveBeenCalledWith("f0");
  });
});
