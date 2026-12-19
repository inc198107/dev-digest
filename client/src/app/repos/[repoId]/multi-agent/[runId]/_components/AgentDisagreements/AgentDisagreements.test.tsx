import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { AgentColumn, FindingGroup, FindingRecord, GroupTake, MultiAgentRun } from "@devdigest/shared";
import runs from "../../../../../../../../messages/en/runs.json";
import { AgentDisagreements } from "./AgentDisagreements";

function finding(id: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: `title ${id}`,
    file: "src/a.ts",
    start_line: 3,
    end_line: 9,
    rationale: `rationale ${id} <b>plain</b>`,
    confidence: 0.5,
    review_id: "rev",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  } as FindingRecord;
}

function column(runId: string, name: string | null, findings: FindingRecord[] = []): AgentColumn {
  return {
    run_id: runId, agent_id: name ? `a-${runId}` : null, agent_name: name, provider: null, model: null, status: "done",
    error: null, verdict: null, summary: null, grounding: null, review_id: null, score: null, duration_ms: null,
    tokens_in: null, tokens_out: null, cost_usd: null, findings,
  };
}

function take(runId: string, name: string | null, stance: GroupTake["stance"], f?: FindingRecord, status: GroupTake["run_status"] = "done"): GroupTake {
  return { run_id: runId, agent_id: null, agent_name: name, stance, finding_id: f?.id ?? null, severity: f?.severity ?? null, run_status: status };
}

const f1 = finding("f1", { severity: "CRITICAL" });
const f2 = finding("f2", { severity: "WARNING" });
const f3 = finding("f3", { severity: "SUGGESTION", file: "src/b.ts" });

const conflict: FindingGroup = {
  id: "f1", file: "src/a.ts", start_line: 3, end_line: 12, title: "title f1", max_severity: "CRITICAL",
  flagged_count: 2, is_conflict: true, findings: [f1, f2],
  takes: [take("r1", "Security", "flagged", f1), take("r2", "Perf", "flagged", f2), take("r3", null, "no_result", undefined, "failed"), take("r4", "Style", "did_not_flag")],
};
const agree: FindingGroup = {
  id: "f3", file: "src/b.ts", start_line: 1, end_line: 2, title: "title f3", max_severity: "SUGGESTION",
  flagged_count: 1, is_conflict: false, findings: [f3],
  takes: [take("r1", "Security", "flagged", f3)],
};

function makeRun(groups: FindingGroup[], withFindings = true): MultiAgentRun {
  return {
    id: "m1", pr_id: "p", repo_id: "r", pr_number: 1, pr_title: "t", ran_at: "x", completed_at: null, retry_of_id: null,
    status: "done", agent_count: 4, wall_clock_ms: null, total_tokens: 0, total_cost_usd: null,
    columns: [column("r1", "Security", withFindings ? [f1] : []), column("r2", "Perf", withFindings ? [f2] : []), column("r3", null), column("r4", "Style")],
    groups,
  };
}

function ui(run: MultiAgentRun, props: Partial<Parameters<typeof AgentDisagreements>[0]> = {}) {
  return (
    <NextIntlClientProvider locale="en" messages={{ runs }}>
      <AgentDisagreements run={run} onlyConflicts={false} onOnlyConflictsChange={() => {}} focusRequest={null} {...props} />
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("AgentDisagreements", () => {
  it("SPEC-06 AC-115 AC-120 AC-125 AC-146 renders a named region with group cards in API order", () => {
    render(ui(makeRun([agree, conflict])));
    const region = screen.getByRole("region", { name: "Where agents disagree" });
    /** The block is a region found by its own heading. */
    expect(region).toBeInTheDocument();
    const cards = within(region).getAllByRole("article");
    /** Groups keep the order of the API response; the client does not re-sort. */
    expect(cards.map((c) => c.id)).toEqual(["ma-group-f3", "ma-group-f1"]);
    /** The header shows file:start-end and the title of the group. */
    expect(within(cards[1]!).getByText("src/a.ts:3–12")).toBeInTheDocument();
    /** The card heading is the group title, so the card is identifiable to assistive tech (AC-115). */
    expect(within(cards[1]!).getByRole("heading", { name: "title f1" })).toBeInTheDocument();
    /** Each cell carries the agent name as text, and a deleted agent gets the fallback. */
    expect(within(cards[1]!).getByText("Deleted agent")).toBeInTheDocument();
  });

  it("SPEC-06 AC-121 AC-122 AC-123 AC-124 AC-141 shows takes as text and expands the rationale", async () => {
    const user = userEvent.setup();
    render(ui(makeRun([conflict])));
    /** Severity is shown as text next to the agent's own title. */
    expect(screen.getByText("Critical")).toBeInTheDocument();
    /** Each take shows the agent's own finding title next to the severity (AC-121). */
    expect(screen.getByText("title f1", { selector: "span" })).toBeInTheDocument();
    /** A silent done agent says "did not flag". */
    expect(screen.getByText("did not flag")).toBeInTheDocument();
    /** A failed run says "no result" plus its status text. */
    expect(screen.getByText("no result")).toBeInTheDocument();
    /** A failed run is described by its status text, not by colour alone (AC-123). */
    expect(screen.getByText("Failed")).toBeInTheDocument();
    /** The conflict is marked with text on the card. */
    expect(screen.getAllByText("Where agents disagree").length).toBeGreaterThan(1);
    /** The rationale is collapsed first. */
    expect(screen.queryByText(/rationale f1/)).not.toBeInTheDocument();
    const button = screen.getAllByRole("button", { name: "Show rationale" })[0]!;
    /** Before activation the rationale toggle reports itself as collapsed (AC-124). */
    expect(button).toHaveAttribute("aria-expanded", "false");
    await user.click(button);
    /** After activation the toggle reports expanded so assistive tech follows the change (AC-124). */
    expect(button).toHaveAttribute("aria-expanded", "true");
    /** Rationale markup is shown as plain text, never as HTML. */
    expect(screen.getByText("rationale f1 <b>plain</b>")).toBeInTheDocument();
  });

  it("SPEC-06 AC-126 AC-127 AC-128 AC-140 switch filters conflicts and reports changes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(ui(makeRun([agree, conflict]), { onOnlyConflictsChange: onChange }));
    const sw = screen.getByRole("switch", { name: "Show only conflicts" });
    /** The switch is off when the block opens. */
    expect(sw).toHaveAttribute("aria-checked", "false");
    /** With the filter off, every group is listed, agreeing ones included (AC-126). */
    expect(screen.getAllByRole("article")).toHaveLength(2);
    await user.click(sw);
    /** Flipping the switch reports the new filter value to the owner of the state (AC-127). */
    expect(onChange).toHaveBeenCalledWith(true);

    rerender(ui(makeRun([agree, conflict]), { onlyConflicts: true }));
    /** With the filter on, only conflict groups remain. */
    expect(screen.getByRole("switch", { name: "Show only conflicts" })).toHaveAttribute("aria-checked", "true");
    /** With the filter on, only the conflict group stays and the agreeing one is hidden (AC-128). */
    expect(screen.getAllByRole("article").map((c) => c.id)).toEqual(["ma-group-f1"]);

    rerender(ui(makeRun([agree]), { onlyConflicts: true }));
    /** No conflicts under the filter shows the agreement message. */
    expect(screen.getByText("No conflicts — the agents agree on every flagged location.")).toBeInTheDocument();
  });

  it("SPEC-06 AC-130 shows the no-findings message when no agent flagged anything", () => {
    render(ui(makeRun([], false), { onlyConflicts: true }));
    /** Zero findings in every column wins over the filter message. */
    expect(screen.getByText("No findings from any agent.")).toBeInTheDocument();
    /** When no agent flagged anything no group card is rendered at all (AC-130). */
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-133 scrolls to and focuses the requested group card", () => {
    const run = makeRun([agree, conflict]);
    const { rerender } = render(ui(run));
    rerender(ui(run, { focusRequest: { groupId: "f1", nonce: 1 } }));
    const card = document.getElementById("ma-group-f1")!;
    /** The requested card receives focus and is scrolled into view. */
    expect(card).toHaveFocus();
    /** The focus request scrolls the card into view so the user sees the target group (AC-133). */
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("SPEC-06 AC-147 takes every label from the runs catalog", () => {
    render(ui(makeRun([conflict])));
    /** The switch label comes from the catalog, not from a literal. */
    expect(screen.getByText(runs.conflicts.onlyConflicts, { selector: "span" })).toBeInTheDocument();
  });
});
