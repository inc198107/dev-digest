import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  agent,
  caseSummary,
  clearClients,
  config,
  history,
  installFetch,
  json,
  metrics,
  point,
  renderWithProviders,
  run,
  stub,
} from "../test-helpers";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children, crumb }: { children: React.ReactNode; crumb?: { label: string; href?: string }[] }) => (
    <div>
      <nav aria-label="crumbs">{crumb?.map((c) => c.label).join(" / ")}</nav>
      {children}
    </div>
  ),
}));

import { AgentEvalView } from "./AgentEvalView";
import AgentEvalPage from "../../page";

/**
 * Stand-in for a client-side route change from one agent to another: renders the first page
 * element, then the second one in the same place after a click, as the App Router does when only
 * the `[id]` param changes.
 * @param props.first The page element for the first agent.
 * @param props.second The page element for the second agent.
 * @returns The switch button and the current page element.
 */
function RouteSwitch({ first, second }: { first: React.ReactElement; second: React.ReactElement }) {
  const [page, setPage] = React.useState(first);
  return (
    <>
      <button type="button" onClick={() => setPage(second)}>
        Go to the second agent
      </button>
      {page}
    </>
  );
}

const AGENT = "GET /agents/a1";
const AGENTS = "GET /agents";
const RUNS = "GET /agents/a1/eval-runs";
const CASES = "GET /agents/a1/eval-cases";

/**
 * @param patch Responses to override by route key.
 * @returns Nothing; stubs a healthy agent page.
 */
function happy(patch: Record<string, () => Response> = {}) {
  stub.handlers[AGENT] = () => json(200, agent());
  stub.handlers[AGENTS] = () => json(200, [agent(), agent({ id: "a2", name: "Style" })]);
  stub.handlers[RUNS] = () => json(200, history());
  stub.handlers[CASES] = () => json(200, [caseSummary(), caseSummary({ id: "c2", status: "draft" }), caseSummary({ id: "c3" })]);
  Object.assign(stub.handlers, patch);
}

beforeEach(() => {
  push.mockClear();
  installFetch();
});
afterEach(() => {
  cleanup();
  clearClients();
  vi.unstubAllGlobals();
});

describe("AgentEvalView", () => {
  it("SPEC-05 AC-129 AC-130 AC-131 AC-132 shows the agent, a selector, KPI cards with deltas and the trend with a dataset-changed marker", async () => {
    const user = userEvent.setup();
    happy({
      [RUNS]: () =>
        json(
          200,
          history({
            deltas: { recall: 5, precision: -2.5, citation_accuracy: 0, pass_rate: 1 },
            trend: [point({ run_id: "r1", ran_at: "2026-12-01T12:00:00Z" }), point({ run_id: "r2", ran_at: "2026-12-02T12:00:00Z", precision: null, dataset_changed: true })],
          }),
        ),
    });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    /** the page shows the agent's name as its heading (AC-129) */
    expect(await screen.findByRole("heading", { name: "Security" })).toBeInTheDocument();
    /** the page shows the agent's model (AC-129) */
    expect(screen.getByText("gpt-x")).toBeInTheDocument();
    /** the breadcrumb leads from the Skills Lab through the Eval Dashboard to this agent (AC-129) */
    expect(screen.getByRole("navigation", { name: "crumbs" })).toHaveTextContent("Skills Lab / Eval Dashboard / Security");

    /** the recall KPI card shows its delta against the previous headline run (AC-130) */
    expect(screen.getByText("+5.0 pp")).toBeInTheDocument();
    /** the precision KPI card shows a negative delta with its sign (AC-130) */
    expect(screen.getByText("-2.5 pp")).toBeInTheDocument();

    const trend = screen.getByRole("region", { name: "Metric trend" });
    /** the trend chart carries the citation accuracy series next to recall and precision (AC-131) */
    expect(within(trend).getByText("Citation accuracy")).toBeInTheDocument();
    /** exactly the one run whose dataset changed is marked on the trend (AC-132) */
    expect(within(trend).getAllByRole("img", { name: "dataset changed" })).toHaveLength(1);

    const selector = screen.getByRole("combobox", { name: "Agent" });
    /** the selector lists every agent of the workspace (AC-129) */
    expect(within(selector).getAllByRole("option").map((o) => o.textContent)).toEqual(["Security", "Style"]);
    await user.selectOptions(selector, "a2");
    /** choosing another agent navigates to that agent's dashboard (AC-129) */
    expect(push).toHaveBeenCalledWith("/eval/agents/a2");
  });

  it("SPEC-05 AC-53 AC-68 Run eval is disabled without active cases and otherwise opens the confirm dialog with the case count and last cost", async () => {
    const user = userEvent.setup();
    happy({ [CASES]: () => json(200, [caseSummary({ status: "draft" })]) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    const btn = await screen.findByRole("button", { name: "Run eval" });
    /** the page waits until the cases are loaded before judging whether Run eval is allowed (AC-68) */
    await vi.waitFor(() => expect(stub.calls).toContain(`${CASES}`));
    /** without active cases Run eval is marked disabled (AC-68) */
    expect(btn).toHaveAttribute("aria-disabled", "true");
    /** the disabled Run eval states why in its accessible description (AC-68) */
    expect(btn).toHaveAccessibleDescription("No active cases to run");
    /** the disabled Run eval shows the same reason as a tooltip (AC-68) */
    expect(btn).toHaveAttribute("title", "No active cases to run");
    /** The reason is visible text next to the button and the button stays focusable. */
    expect(screen.getByText("No active cases to run")).toBeVisible();
    btn.focus();
    /** the disabled Run eval stays focusable for keyboard and screen-reader users (AC-68) */
    expect(btn).toHaveFocus();
    await user.click(btn);
    /** activating the disabled Run eval opens no confirm dialog (AC-68) */
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    /** activating the disabled Run eval starts no run (AC-68) */
    expect(stub.calls.some((c) => c.startsWith("POST"))).toBe(false);

    cleanup();
    clearClients();
    installFetch();
    happy();
    renderWithProviders(<AgentEvalView agentId="a1" />);
    const enabled = await screen.findByRole("button", { name: "Run eval" });
    /** with active cases Run eval becomes enabled once the cases load (AC-68) */
    await vi.waitFor(() => expect(enabled).not.toHaveAttribute("aria-disabled"));
    await user.click(enabled);

    const dialog = await screen.findByRole("dialog", { name: "Run eval" });
    /** the confirm dialog states the active case count and the minimum LLM calls (AC-53) */
    expect(within(dialog).getByText(/Run 2 active cases · at least 2 LLM calls/)).toBeInTheDocument();
    /** the confirm dialog shows the cost of the last eval run (AC-53) */
    expect(within(dialog).getByText("Last eval run cost: $0.01")).toBeInTheDocument();
  });

  it("SPEC-05 AC-73 AC-74 a running run shows k / N progress and disables Run eval", async () => {
    happy({ [RUNS]: () => json(200, history({ runs: [run({ id: "live", status: "running", cases_done: 2, cases_total: 5 }), run()] })) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    /** a running run shows its progress as done / total cases (AC-73) */
    expect(await screen.findByText("2 / 5 cases")).toBeInTheDocument();
    const user = userEvent.setup();
    const btn = screen.getByRole("button", { name: "Run eval" });
    /** while a run is in progress Run eval says so in its tooltip (AC-74) */
    await vi.waitFor(() => expect(btn).toHaveAttribute("title", "A run is in progress"));
    /** while a run is in progress Run eval is marked disabled (AC-74) */
    expect(btn).toHaveAttribute("aria-disabled", "true");
    /** the in-progress reason is exposed in the accessible description (AC-74) */
    expect(btn).toHaveAccessibleDescription("A run is in progress");
    await user.click(btn);
    /** activating Run eval during a run opens no confirm dialog (AC-74) */
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    /** activating Run eval during a run starts no second run (AC-74) */
    expect(stub.calls.some((c) => c.startsWith("POST"))).toBe(false);
  });

  it("SPEC-05 AC-104 AC-111 reviewed values show on the KPI cards and opening a history row mounts the run results panel", async () => {
    const user = userEvent.setup();
    const reviewed = metrics({ pairs_total: 4, pairs_reviewed: 2, reviewed_recall: 0.5, reviewed_precision: 1 });
    happy({
      [RUNS]: () => json(200, history({ headline: reviewed, runs: [run({ metrics: reviewed })] })),
      "GET /eval-runs/run1": () => json(200, { ...run({ metrics: reviewed }), config_snapshot: config(), results: [] }),
    });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    /** the KPI cards show reviewed recall once a verdict exists (AC-104) */
    expect(await screen.findByText("Reviewed Recall")).toBeInTheDocument();
    /** the reviewed values carry the "Reviewed · k of n pairs" label (AC-104) */
    expect(screen.getAllByText("Reviewed · 2 of 4 pairs").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /^Open run started/ }));
    /** opening a history row shows that run's results view with a way back (AC-111) */
    expect(await screen.findByRole("button", { name: "Back to history" })).toBeInTheDocument();
    /** opening a history row loads that run's detail (AC-111) */
    expect(stub.calls).toContain("GET /eval-runs/run1");
  });

  it("SPEC-05 AC-111 AC-129 switching to another agent does not carry over the previous agent's opened run", async () => {
    const user = userEvent.setup();
    happy({
      "GET /eval-runs/run1": () => json(200, { ...run(), config_snapshot: config(), results: [] }),
      "GET /agents/a2": () => json(200, agent({ id: "a2", name: "Style" })),
      "GET /agents/a2/eval-runs": () => json(200, history()),
      "GET /agents/a2/eval-cases": () => json(200, [caseSummary()]),
    });
    const first = await AgentEvalPage({ params: Promise.resolve({ id: "a1" }) });
    const second = await AgentEvalPage({ params: Promise.resolve({ id: "a2" }) });
    renderWithProviders(<RouteSwitch first={first} second={second} />);

    await user.click(await screen.findByRole("button", { name: /^Open run started/ }));
    /** opening a history row of the first agent shows that run's results panel */
    expect(await screen.findByRole("button", { name: "Back to history" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go to the second agent" }));
    /** the page now shows the second agent */
    expect(await screen.findByRole("heading", { name: "Style" })).toBeInTheDocument();
    /** the second agent starts on its history: no results panel is left over from the first agent */
    expect(screen.queryByRole("button", { name: "Back to history" })).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-134 an agent without runs shows 'No eval runs yet' and the Run eval action", async () => {
    happy({ [RUNS]: () => json(200, history({ runs: [], headline: null, trend: [], last_known_cost_usd: null })) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    /** an agent without runs says "No eval runs yet" (AC-134) */
    expect(await screen.findByText("No eval runs yet")).toBeInTheDocument();
    /** an agent without runs can still start a run from Run eval (AC-134) */
    expect(screen.getByRole("button", { name: "Run eval" })).toBeInTheDocument();
    /** no metric trend chart is shown when there are no runs (AC-134) */
    expect(screen.queryByRole("region", { name: "Metric trend" })).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-135 AC-136 shows a loading state, then an inline error whose Retry reloads", async () => {
    const user = userEvent.setup();
    let fail = true;
    happy({ [RUNS]: () => (fail ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, history())) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    /** a loading status is announced while the runs are requested (AC-135) */
    expect(screen.getByRole("status", { name: "Loading eval runs…" })).toBeInTheDocument();
    /** a failed request shows an inline error alert naming what could not load (AC-136) */
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load eval runs");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** Retry after the failure loads the runs and shows the agent page (AC-136) */
    expect(await screen.findByRole("heading", { name: "Security" })).toBeInTheDocument();
  });

  it("SPEC-05 AC-137 an unknown or foreign agent shows 'Agent not found' with a link to /eval", async () => {
    stub.handlers[AGENT] = () => json(404, { error: { code: "not_found", message: "Agent not found" } });
    stub.handlers[AGENTS] = () => json(200, []);
    stub.handlers[RUNS] = () => json(404, { error: { code: "not_found", message: "Agent not found" } });
    stub.handlers[CASES] = () => json(404, { error: { code: "not_found", message: "Agent not found" } });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    /** an unknown or foreign agent shows "Agent not found" (AC-137) */
    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
    /** the not-found state links back to the Eval Dashboard (AC-137) */
    expect(screen.getByRole("link", { name: "Back to Eval Dashboard" })).toHaveAttribute("href", "/eval");
    /** no Run eval action is offered for an agent that does not exist (AC-137) */
    expect(screen.queryByRole("button", { name: "Run eval" })).not.toBeInTheDocument();
  });
});
