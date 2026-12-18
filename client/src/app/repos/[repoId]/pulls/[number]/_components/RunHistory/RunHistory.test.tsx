/**
 * RunHistory — the badge must reflect the review OUTCOME, not the run lifecycle.
 * Regression guard for the "green ✓ done on a run that found 5 blockers" bug:
 * a settled run is colored/labelled by its denormalized blocker/finding counts,
 * and shows the review score ring.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, RunSummary } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import { RunHistory } from "./RunHistory";

afterEach(cleanup);

function run(o: Partial<RunSummary>): RunSummary {
  return {
    run_id: "run-1",
    agent_id: "a1",
    agent_name: "Security Reviewer",
    provider: "openrouter",
    model: "deepseek/deepseek-v4-flash",
    status: "done",
    error: null,
    duration_ms: 1000,
    tokens_in: 100,
    tokens_out: 50,
    findings_count: 0,
    grounding: "0/0 passed",
    ran_at: "2026-06-11T18:44:34.000Z",
    score: null,
    blockers: null,
    cost_usd: 0.0013,
    ...o,
  };
}

function renderRuns(runs: RunSummary[], findingsByRun?: Record<string, FindingRecord[]>) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <RunHistory runs={runs} onOpenTrace={() => {}} findingsByRun={findingsByRun} />
    </NextIntlClientProvider>,
  );
}

describe("RunHistory — outcome badge", () => {
  it("a done run WITH blockers reads 'rejected' (never green 'done') + shows the score ring", () => {
    renderRuns([run({ status: "done", findings_count: 5, blockers: 5, score: 0 })]);
    /** A done run that found blockers is labelled 'rejected' so the history never signals success on a failing review. */
    expect(screen.getByText("rejected")).toBeInTheDocument();
    /** The lifecycle label 'done' must not appear for a run with blockers; the outcome label replaces it. */
    expect(screen.queryByText("done")).not.toBeInTheDocument();
    /** The review score ring shows the run's score (0 here) so users see the numeric verdict next to the badge. */
    expect(screen.getByText("0")).toBeInTheDocument(); // CircularScore renders the number
    /** The blocker count is surfaced in the row so users see why the run was rejected. */
    expect(screen.getByText(/5 blockers/)).toBeInTheDocument();
  });

  it("a clean done run reads 'approved'", () => {
    renderRuns([run({ status: "done", findings_count: 0, blockers: 0, score: 95 })]);
    /** A settled run with zero findings and no blockers is labelled 'approved'. */
    expect(screen.getByText("approved")).toBeInTheDocument();
    /** The score ring shows the run's score (95) for an approved run. */
    expect(screen.getByText("95")).toBeInTheDocument();
  });

  it("a done run with non-blocking findings reads 'reviewed'", () => {
    renderRuns([run({ status: "done", findings_count: 3, blockers: 0, score: 72 })]);
    /** A done run with only non-blocking findings is labelled 'reviewed', neither approved nor rejected. */
    expect(screen.getByText("reviewed")).toBeInTheDocument();
    /** No blocker text is shown when the run has zero blockers, so non-blocking findings are not mistaken for a rejection. */
    expect(screen.queryByText(/blockers/)).not.toBeInTheDocument();
  });

  it("a failed run reads 'error'", () => {
    renderRuns([run({ status: "failed", error: "boom", score: null, blockers: null })]);
    /** A failed run is labelled 'error' instead of an outcome verdict. */
    expect(screen.getByText("error")).toBeInTheDocument();
  });

  it("a running run reads 'running'", () => {
    renderRuns([run({ status: "running", score: null, blockers: null })]);
    /** A run still in progress is labelled 'running' since it has no outcome yet. */
    expect(screen.getByText("running")).toBeInTheDocument();
  });
});

describe("RunHistory — usage line", () => {
  it("a done run shows total tokens and cost under the time", () => {
    renderRuns([run({ status: "done", score: 95 })]);
    /** A done run shows total tokens (in plus out) and its cost so users can see what the review consumed. */
    expect(screen.getByText("150 tok · $0.0013")).toBeInTheDocument();
  });

  it("a done run with an unknown cost shows an em-dash, never $0", () => {
    renderRuns([run({ status: "done", score: 95, cost_usd: null })]);
    /** An unknown cost renders an em-dash, never $0, so a missing price is not read as a free run. */
    expect(screen.getByText("150 tok · —")).toBeInTheDocument();
  });

  it("failed and running runs show no usage line", () => {
    renderRuns([
      run({ run_id: "f", status: "failed", error: "boom", cost_usd: null }),
      run({ run_id: "r", status: "running", cost_usd: null }),
    ]);
    /** Failed and running runs have no final usage, so no token and cost line is rendered for them. */
    expect(screen.queryByText(/ tok · /)).not.toBeInTheDocument();
  });
});

/**
 * Build a finding of run-1's review.
 * @param id - finding id
 * @param severity - review level
 * @returns a complete finding record
 */
function finding(id: string, severity: FindingRecord["severity"]): FindingRecord {
  return {
    id,
    severity,
    category: "security",
    title: `Finding ${id}`,
    file: "src/a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "Because.",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  };
}

describe("RunHistory — findings by severity", () => {
  it("shows the run's severity icons and opens its findings on hover", () => {
    renderRuns([run({ findings_count: 2, blockers: 1, score: 50 })], {
      "run-1": [finding("c1", "CRITICAL"), finding("w1", "WARNING")],
    });
    /** The run's severity icons are exposed with per-severity counts so users can see the review breakdown at a glance (critical). */
    expect(screen.getByRole("img", { name: "1 Critical" })).toBeInTheDocument();
    /** The run's severity icons are exposed with per-severity counts so users can see the review breakdown at a glance (warning). */
    expect(screen.getByRole("img", { name: "1 Warning" })).toBeInTheDocument();
    /** The blocker count stays visible next to the severity icons. */
    expect(screen.getByText(/1 blockers/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    /** Opening the findings popover lists the run's findings so users can inspect them without leaving the history. */
    expect(screen.getByRole("dialog", { name: "2 findings in this run" })).toHaveTextContent(
      "Finding c1",
    );
  });

  it("falls back to the finding count when the run's review is not loaded", () => {
    renderRuns([run({ findings_count: 3, blockers: 0, score: 70 })]);
    /** Without the run's review loaded the row falls back to the plain finding count instead of showing nothing. */
    expect(screen.getByText("3 finding(s)")).toBeInTheDocument();
    /** No severity icons are drawn when the review is not loaded, since their counts would be invented. */
    expect(screen.queryByRole("img", { name: /Critical/ })).not.toBeInTheDocument();
  });
});

describe("RunHistory — multi-agent link", () => {
  it("SPEC-06 AC-129 a run of a multi-agent run links to its results page", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
        <RunHistory
          runs={[run({ run_id: "r-a", multi_agent_run_id: "ma-7" }), run({ run_id: "r-b" })]}
          onOpenTrace={() => {}}
          repoId="repo1"
        />
      </NextIntlClientProvider>,
    );
    const links = screen.getAllByRole("link", { name: "Multi-agent run" });
    /** SPEC-06 AC-129: only the run that belongs to a multi-agent run exposes a link, so single runs stay plain. */
    expect(links).toHaveLength(1);
    /** SPEC-06 AC-129: the link leads to that multi-agent run's results page under the repo. */
    expect(links[0]).toHaveAttribute("href", "/repos/repo1/multi-agent/ma-7");
  });
});
