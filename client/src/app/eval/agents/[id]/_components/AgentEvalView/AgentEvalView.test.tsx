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

    expect(await screen.findByRole("heading", { name: "Security" })).toBeInTheDocument();
    expect(screen.getByText("gpt-x")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "crumbs" })).toHaveTextContent("Skills Lab / Eval Dashboard / Security");

    expect(screen.getByText("+5.0 pp")).toBeInTheDocument();
    expect(screen.getByText("-2.5 pp")).toBeInTheDocument();

    const trend = screen.getByRole("region", { name: "Metric trend" });
    expect(within(trend).getByText("Citation accuracy")).toBeInTheDocument();
    expect(within(trend).getAllByRole("img", { name: "dataset changed" })).toHaveLength(1);

    const selector = screen.getByRole("combobox", { name: "Agent" });
    expect(within(selector).getAllByRole("option").map((o) => o.textContent)).toEqual(["Security", "Style"]);
    await user.selectOptions(selector, "a2");
    expect(push).toHaveBeenCalledWith("/eval/agents/a2");
  });

  it("SPEC-05 AC-53 AC-68 Run eval is disabled without active cases and otherwise opens the confirm dialog with the case count and last cost", async () => {
    const user = userEvent.setup();
    happy({ [CASES]: () => json(200, [caseSummary({ status: "draft" })]) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    const btn = await screen.findByRole("button", { name: "Run eval" });
    await vi.waitFor(() => expect(stub.calls).toContain(`${CASES}`));
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAccessibleDescription("No active cases to run");
    expect(btn).toHaveAttribute("title", "No active cases to run");
    /** The reason is visible text next to the button and the button stays focusable. */
    expect(screen.getByText("No active cases to run")).toBeVisible();
    btn.focus();
    expect(btn).toHaveFocus();
    await user.click(btn);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(stub.calls.some((c) => c.startsWith("POST"))).toBe(false);

    cleanup();
    clearClients();
    installFetch();
    happy();
    renderWithProviders(<AgentEvalView agentId="a1" />);
    const enabled = await screen.findByRole("button", { name: "Run eval" });
    await vi.waitFor(() => expect(enabled).not.toHaveAttribute("aria-disabled"));
    await user.click(enabled);

    const dialog = await screen.findByRole("dialog", { name: "Run eval" });
    expect(within(dialog).getByText(/Run 2 active cases · at least 2 LLM calls/)).toBeInTheDocument();
    expect(within(dialog).getByText("Last eval run cost: $0.01")).toBeInTheDocument();
  });

  it("SPEC-05 AC-73 AC-74 a running run shows k / N progress and disables Run eval", async () => {
    happy({ [RUNS]: () => json(200, history({ runs: [run({ id: "live", status: "running", cases_done: 2, cases_total: 5 }), run()] })) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    expect(await screen.findByText("2 / 5 cases")).toBeInTheDocument();
    const user = userEvent.setup();
    const btn = screen.getByRole("button", { name: "Run eval" });
    await vi.waitFor(() => expect(btn).toHaveAttribute("title", "A run is in progress"));
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(btn).toHaveAccessibleDescription("A run is in progress");
    await user.click(btn);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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

    expect(await screen.findByText("Reviewed Recall")).toBeInTheDocument();
    expect(screen.getAllByText("Reviewed · 2 of 4 pairs").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: /^Open run started/ }));
    expect(await screen.findByRole("button", { name: "Back to history" })).toBeInTheDocument();
    expect(stub.calls).toContain("GET /eval-runs/run1");
  });

  it("SPEC-05 AC-134 an agent without runs shows 'No eval runs yet' and the Run eval action", async () => {
    happy({ [RUNS]: () => json(200, history({ runs: [], headline: null, trend: [], last_known_cost_usd: null })) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    expect(await screen.findByText("No eval runs yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run eval" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Metric trend" })).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-135 AC-136 shows a loading state, then an inline error whose Retry reloads", async () => {
    const user = userEvent.setup();
    let fail = true;
    happy({ [RUNS]: () => (fail ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, history())) });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    expect(screen.getByRole("status", { name: "Loading eval runs…" })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load eval runs");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Security" })).toBeInTheDocument();
  });

  it("SPEC-05 AC-137 an unknown or foreign agent shows 'Agent not found' with a link to /eval", async () => {
    stub.handlers[AGENT] = () => json(404, { error: { code: "not_found", message: "Agent not found" } });
    stub.handlers[AGENTS] = () => json(200, []);
    stub.handlers[RUNS] = () => json(404, { error: { code: "not_found", message: "Agent not found" } });
    stub.handlers[CASES] = () => json(404, { error: { code: "not_found", message: "Agent not found" } });
    renderWithProviders(<AgentEvalView agentId="a1" />);

    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Eval Dashboard" })).toHaveAttribute("href", "/eval");
    expect(screen.queryByRole("button", { name: "Run eval" })).not.toBeInTheDocument();
  });
});
