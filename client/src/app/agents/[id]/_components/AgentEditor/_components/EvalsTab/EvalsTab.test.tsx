import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, EvalCase, EvalCaseSummary, EvalRunHistory, EvalRunRecord } from "@devdigest/shared";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import { ToastProvider } from "../../../../../../../lib/toast";

const nav = vi.hoisted(() => ({ search: "tab=evals", replace: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/agents/a1",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { EvalsTab } from "./EvalsTab";

const AGENT = { id: "a1", name: "Security Reviewer" } as Agent;

const EXPECTED = [
  { file: "src/a.ts", start_line: 3, end_line: 4, category: "security", severity: "CRITICAL", must_mention: [] },
  { file: "src/b.ts", start_line: 1, end_line: 1, category: "bug", must_mention: [] },
  { file: "src/c.ts", start_line: 1, end_line: 1, category: "perf", must_mention: [] },
] as EvalCaseSummary["expected_output"];

/**
 * @param over Fields to override.
 * @returns A case list row.
 */
function summary(over: Partial<EvalCaseSummary> = {}): EvalCaseSummary {
  return {
    id: "c1",
    owner_kind: "agent",
    owner_id: "a1",
    agent_id: "a1",
    name: "stripe-key-leak",
    type: "must_find",
    status: "active",
    expected_output: EXPECTED,
    notes: null,
    source_finding_id: null,
    created_at: "2026-12-12T09:00:00Z",
    updated_at: "2026-12-12T09:00:00Z",
    last_result: null,
    ...over,
  };
}

const RESULT = {
  run_id: "r0",
  ran_at: "2026-12-12T09:30:00Z",
  status: "passed" as const,
  expected: 3,
  matched: 2,
  near_misses: 1,
  duration_ms: 1000,
  cost_usd: 0.01,
};

const METRICS = {
  recall: 0.8,
  precision: 0.9,
  citation_accuracy: 1,
  reviewed_recall: null,
  reviewed_precision: null,
  cases_passed: 2,
  cases_failed: 1,
  cases_error: 0,
  invalid_citations: 0,
  near_misses: 0,
  unlabelled: 0,
  pairs_total: 0,
  pairs_reviewed: 0,
  duration_ms: 1000,
  cost_usd: 0.1,
};

/**
 * @param over Fields to override.
 * @returns A run record.
 */
function run(over: Partial<EvalRunRecord> = {}): EvalRunRecord {
  return {
    id: "r1",
    agent_id: "a1",
    status: "running",
    ran_at: "2026-12-12T10:00:00Z",
    finished_at: null,
    cases_total: 5,
    cases_done: 1,
    agent_version: 1,
    model: "gpt-4.1",
    config_hash: "abc",
    dataset_fingerprint: "def",
    metrics: METRICS,
    ...over,
  };
}

/**
 * @param over Fields to override.
 * @returns A run history.
 */
function history(over: Partial<EvalRunHistory> = {}): EvalRunHistory {
  return { runs: [], headline: null, previous: null, deltas: null, trend: [], last_known_cost_usd: null, ...over };
}

let calls: { key: string; body: unknown }[];
let handlers: Record<string, () => Response>;

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  handlers = {
    "GET /agents/a1/eval-runs": () => json(200, history()),
    "GET /agents/a1/eval-cases": () => json(200, [summary()]),
  };
  nav.search = "tab=evals";
  nav.replace.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return handlers[key]?.() ?? json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** @returns The user-event instance. */
function renderTab() {
  const user = userEvent.setup();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
        <ToastProvider>
          <EvalsTab agent={AGENT} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return user;
}

describe("EvalsTab", () => {
  it("SPEC-05 AC-23 AC-24 AC-25 AC-26 AC-27 AC-28 AC-35 AC-36 AC-145 renders the rows with labelled actions, the note and the dashboard link", async () => {
    handlers["GET /agents/a1/eval-cases"] = () =>
      json(200, [
        summary({ last_result: RESULT }),
        summary({ id: "c2", name: "draft-one", type: "must_not_flag", status: "draft", expected_output: EXPECTED.slice(1, 2) }),
        summary({ id: "c3", name: "fresh-one" }),
      ]);
    renderTab();

    const rows = await screen.findAllByRole("listitem");
    /** the tab lists every eval case of the agent, one row each (AC-23) */
    expect(rows).toHaveLength(3);
    const first = within(rows[0]!);
    /** a row shows the case name so the user can identify it (AC-24) */
    expect(first.getByText("stripe-key-leak")).toBeInTheDocument();
    /** a row shows the case type, must find or must not flag (AC-24) */
    expect(first.getByText("must find")).toBeInTheDocument();
    /** a row shows the case category (AC-24) */
    expect(first.getByText("security")).toBeInTheDocument();
    /** a row shows how many more categories are hidden behind the first one (AC-24) */
    expect(first.getByText("+2")).toBeInTheDocument();
    /** a row shows the status of its last run (AC-25) */
    expect(first.getByText("passed")).toBeInTheDocument();
    /** a row summarises the last result: expected, matched and near-miss counts (AC-26) */
    expect(first.getByText("expected 3, matched 2 · 1 near-miss")).toBeInTheDocument();
    /** an active case can be run, so its Run action is not disabled (AC-27) */
    expect(first.getByRole("button", { name: "Run stripe-key-leak" })).not.toHaveAttribute("aria-disabled");
    /** every row offers an Edit action labelled with the case name (AC-28) */
    expect(first.getByRole("button", { name: "Edit stripe-key-leak" })).toBeVisible();
    /** every row offers a Delete action labelled with the case name (AC-28) */
    expect(first.getByRole("button", { name: "Delete stripe-key-leak" })).toBeVisible();
    /** a draft case is marked as draft (AC-35) */
    expect(within(rows[1]!).getByText("draft")).toBeInTheDocument();
    /** a negative case is labelled must not flag, distinct from must find (AC-35) */
    expect(within(rows[1]!).getByText("must not flag")).toBeInTheDocument();
    /** a case that was never run says so instead of showing a result (AC-36) */
    expect(within(rows[2]!).getByText("never run")).toBeInTheDocument();
    /** a note explains that scoring is mechanical, not LLM-judged (AC-145) */
    expect(screen.getByText(/Scoring is mechanical/)).toBeInTheDocument();
    /** the tab links to the full eval dashboard of this agent (AC-145) */
    expect(screen.getByRole("link", { name: "View full dashboard" })).toHaveAttribute("href", "/eval/agents/a1");
  });

  it("SPEC-05 AC-30 AC-31 AC-32 shows loading, then the empty state, and an error with Retry", async () => {
    handlers["GET /agents/a1/eval-cases"] = () => json(200, []);
    renderTab();
    /** while cases load the user sees a loading indicator (AC-30) */
    expect(screen.getByText("Loading cases…")).toBeInTheDocument();
    /** with no cases the user sees an empty state (AC-31) */
    expect(await screen.findByText(/No eval cases yet/)).toBeInTheDocument();
    cleanup();

    let fail = true;
    handlers["GET /agents/a1/eval-cases"] = () => (fail ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, [summary()]));
    const user = renderTab();
    /** a failed load shows an error message instead of an empty list (AC-32) */
    expect(await screen.findByText("Could not load eval cases")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** Retry reloads the cases and shows them once the server recovers (AC-32) */
    expect(await screen.findByText("stripe-key-leak")).toBeInTheDocument();
  });

  it("SPEC-05 AC-33 AC-34 shows dashes without a headline run and the metrics with one", async () => {
    renderTab();
    /** without any run the headline metrics are replaced by a no-runs placeholder (AC-33) */
    expect(await screen.findByText("No eval runs yet")).toBeInTheDocument();
    cleanup();

    handlers["GET /agents/a1/eval-runs"] = () =>
      json(200, history({ runs: [run({ status: "done" })], headline: METRICS }));
    renderTab();
    /** with a headline run the pass rate is shown (AC-34) */
    expect(await screen.findByText("80%")).toBeInTheDocument();
    /** with a headline run the passed / total case count is shown (AC-34) */
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    /** the no-runs placeholder disappears once a headline run exists (AC-34) */
    expect(screen.queryByText("No eval runs yet")).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-37 AC-38 AC-47 opens the editor from Edit and the URL, shows a saved name, closes by removing the case parameter", async () => {
    const full = { ...summary(), input_diff: "+x", input_files: [], input_meta: { number: 1, repo_full_name: "a/b", title: "t", body: "b", head_sha: "s" } } as EvalCase;
    let name = "stripe-key-leak";
    handlers["GET /agents/a1/eval-cases"] = () => json(200, [summary({ name })]);
    handlers["GET /eval-cases/c1"] = () => json(200, { ...full, name });
    handlers["PUT /eval-cases/c1"] = () => {
      name = "renamed-case";
      return json(200, { ...full, name });
    };

    nav.search = "tab=evals&case=c1";
    const user = renderTab();
    const dialog = await screen.findByRole("dialog", { name: "Eval case · stripe-key-leak" });
    const nameBox = within(dialog).getByRole("textbox", { name: "Name" });
    await user.clear(nameBox);
    await user.type(nameBox, "renamed-case");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    /** after saving, the list shows the new case name (AC-37) */
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit renamed-case" })).toBeInTheDocument());

    await user.click(within(dialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    /** closing the editor removes the case parameter from the URL (AC-47) */
    expect(nav.replace).toHaveBeenCalledWith("/agents/a1?tab=evals");

    cleanup();
    nav.search = "tab=evals&skill=1";
    renderTab();
    await user.click(await screen.findByRole("button", { name: "Edit renamed-case" }));
    /** Edit puts the case id into the URL so the editor is linkable (AC-38) */
    expect(nav.replace).toHaveBeenLastCalledWith("/agents/a1?tab=evals&skill=1&case=c1");
  });

  it("SPEC-05 AC-38 shows an inline message for an unknown case or one of another agent", async () => {
    nav.search = "tab=evals&case=zz";
    renderTab();
    /** a case id that does not exist shows an inline not-found message (AC-38) */
    expect(await screen.findByText("Eval case not found")).toBeInTheDocument();
    /** an unknown case id does not hide the list of cases (AC-38) */
    expect(await screen.findByText("stripe-key-leak")).toBeInTheDocument();
    cleanup();

    handlers["GET /eval-cases/c9"] = () => json(200, { ...summary({ id: "c9", agent_id: "other" }), input_diff: "", input_files: [], input_meta: {} });
    nav.search = "tab=evals&case=c9";
    renderTab();
    /** a case of another agent is reported as not found, like an unknown one (AC-38) */
    expect(await screen.findByText("Eval case not found")).toBeInTheDocument();
    /** a case of another agent never opens the editor (AC-38) */
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-29 deletes a case only after the dialog is confirmed", async () => {
    handlers["DELETE /eval-cases/c1"] = () => new Response(null, { status: 204 });
    const user = renderTab();

    await user.click(await screen.findByRole("button", { name: "Delete stripe-key-leak" }));
    const dialog = screen.getByRole("dialog", { name: "Delete eval case" });
    /** opening the delete dialog deletes nothing yet (AC-29) */
    expect(calls.some((c) => c.key.startsWith("DELETE"))).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    /** confirming the dialog deletes the case (AC-29) */
    await waitFor(() => expect(calls.some((c) => c.key === "DELETE /eval-cases/c1")).toBe(true));
    /** after the deletion the dialog closes (AC-29) */
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("SPEC-05 AC-55 AC-141 Run starts a one-case run; a 4xx stays inline in the row", async () => {
    handlers["POST /agents/a1/eval-runs"] = () => json(409, { error: { code: "conflict", message: "A run is already in progress" } });
    const user = renderTab();

    await user.click(await screen.findByRole("button", { name: "Run stripe-key-leak" }));

    /** a 4xx from the start request is shown inline in the row (AC-141) */
    expect(await screen.findByRole("alert")).toHaveTextContent("A run is already in progress");
    /** Run on a row starts a run limited to that single case (AC-55) */
    expect(calls.find((c) => c.key === "POST /agents/a1/eval-runs")?.body).toEqual({ case_ids: ["c1"] });
  });

  it("SPEC-05 AC-50 disables Run of a draft with the hint", async () => {
    handlers["GET /agents/a1/eval-cases"] = () => json(200, [summary({ status: "draft" })]);
    const user = renderTab();

    const btn = await screen.findByRole("button", { name: "Run stripe-key-leak" });
    /** a draft case cannot be run, so its Run action is aria-disabled (AC-50) */
    expect(btn).toHaveAttribute("aria-disabled", "true");
    /** assistive technology is told why the draft cannot be run (AC-50) */
    expect(btn).toHaveAccessibleDescription("Confirm the draft first");
    /** the reason is also available as a tooltip (AC-50) */
    expect(btn).toHaveAttribute("title", "Confirm the draft first");
    /** The reason is visible text next to the button, not only a tooltip. */
    expect(screen.getByText("Confirm the draft first")).toBeVisible();
    /** The blocked button stays focusable so keyboard users reach the hint. */
    btn.focus();
    /** the blocked button stays focusable so keyboard users can reach the hint (AC-50) */
    expect(btn).toHaveFocus();
    await user.click(btn);
    /** clicking a blocked Run never starts a run (AC-50) */
    expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(false);
  });

  it("SPEC-05 AC-53 AC-68 Run all evals is disabled without active cases; otherwise a dialog with count and cost starts the run", async () => {
    handlers["GET /agents/a1/eval-cases"] = () => json(200, [summary({ status: "draft" })]);
    const blockedUser = renderTab();
    const blocked = await screen.findByRole("button", { name: "Run all evals" });
    /** Run all is blocked while no case is active (AC-53) */
    expect(blocked).toHaveAttribute("aria-disabled", "true");
    /** the blocked Run all explains that there are no active cases (AC-53) */
    expect(blocked).toHaveAccessibleDescription("No active cases to run");
    await blockedUser.click(blocked);
    /** clicking a blocked Run all opens no confirmation dialog (AC-53) */
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    cleanup();

    handlers["GET /agents/a1/eval-cases"] = () => json(200, [summary(), summary({ id: "c2", name: "two" })]);
    handlers["GET /agents/a1/eval-runs"] = () => json(200, history({ last_known_cost_usd: 0.12 }));
    handlers["POST /agents/a1/eval-runs"] = () => json(202, run());
    const user = renderTab();
    await screen.findByText("two");
    /** Run all becomes available once the agent has active cases (AC-53) */
    await waitFor(() => expect(screen.getByRole("button", { name: "Run all evals" })).not.toHaveAttribute("aria-disabled"));
    await user.click(screen.getByRole("button", { name: "Run all evals" }));

    const dialog = screen.getByRole("dialog", { name: "Run eval" });
    /** the confirmation shows how many cases will run and the minimum LLM calls (AC-68) */
    expect(dialog).toHaveTextContent("Run 2 active cases · at least 2 LLM calls");
    /** the confirmation shows the cost of the last eval run (AC-68) */
    expect(within(dialog).getByText("Last eval run cost: $0.12")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Run" }));
    /** confirming the dialog sends the start request */
    await waitFor(() => expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(true));
    const start = calls.find((c) => c.key === "POST /agents/a1/eval-runs");
    /** "Run all" sends no case ids, so the server runs every active case (AC-54) */
    expect(start?.body).toBeUndefined();
  });

  it("SPEC-05 AC-73 AC-74 shows k / N progress refreshed every 3 s and disables the run actions meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let done = 1;
    handlers["GET /agents/a1/eval-runs"] = () => json(200, history({ runs: [run({ cases_done: done })] }));
    const user = renderTab();

    /** a running run shows its progress as done / total cases (AC-73) */
    expect(await screen.findByText("1 / 5 cases")).toBeInTheDocument();
    const runAll = screen.getByRole("button", { name: "Run all evals" });
    const runCase = screen.getByRole("button", { name: "Run stripe-key-leak" });
    /** while a run is in progress Run all is blocked (AC-74) */
    expect(runAll).toHaveAttribute("aria-disabled", "true");
    /** Run all explains that a run is in progress (AC-74) */
    expect(runAll).toHaveAccessibleDescription("A run is in progress");
    /** while a run is in progress the per-case Run is blocked (AC-74) */
    expect(runCase).toHaveAttribute("aria-disabled", "true");
    /** the per-case Run explains that a run is in progress (AC-74) */
    expect(runCase).toHaveAccessibleDescription("A run is in progress");
    await user.click(runAll);
    await user.click(runCase);
    /** clicking blocked run actions opens no dialog (AC-74) */
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    /** clicking blocked run actions starts no second run (AC-74) */
    expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(false);

    done = 3;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    /** the progress refreshes by polling about every 3 s without a reload (AC-73) */
    expect(await screen.findByText("3 / 5 cases")).toBeInTheDocument();
  });
});
