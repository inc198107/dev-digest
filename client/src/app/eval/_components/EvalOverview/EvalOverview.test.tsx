/**
 * Covers:
 * - agent rows show model, headline, metrics and a keyboard-reachable link (AC-125, AC-126, AC-127)
 * - each row metric is captioned and part of the link's description (AC-126)
 * - the agent row sparkline plots exactly the non-null recall_trend values (AC-126)
 * - headline version and date come from the agent (AC-125)
 * - recent runs are limited to 6, newest first (AC-128, AC-145)
 * - empty, loading and error states (AC-133, AC-135, AC-136)
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalDashboard, EvalDashboardAgent, EvalRun, EvalRunRecord } from "@devdigest/shared";
import evalMessages from "../../../../../messages/en/eval.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { EvalOverview } from "./EvalOverview";

const DASHBOARD_URL = "GET /evals/dashboard";

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let handlers: Record<string, () => Response | Promise<Response>>;
let requested: string[];
let clients: QueryClient[];

/** Routes `fetch` to `handlers` by `METHOD path?query` and records every request. */
function installFetch() {
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      requested.push(key);
      const handler = handlers[key];
      return handler ? await handler() : json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
}

/**
 * @param patch Fields to override.
 * @returns Run metrics.
 */
function metrics(patch: Partial<EvalRun> = {}): EvalRun {
  return {
    recall: 0.8,
    precision: 0.75,
    citation_accuracy: 1,
    reviewed_recall: null,
    reviewed_precision: null,
    cases_passed: 7,
    cases_failed: 2,
    cases_error: 0,
    invalid_citations: 0,
    near_misses: 0,
    unlabelled: 0,
    pairs_total: 0,
    pairs_reviewed: 0,
    duration_ms: 1000,
    cost_usd: 0.01,
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A run record.
 */
function run(patch: Partial<EvalRunRecord>): EvalRunRecord {
  return {
    id: "run1",
    agent_id: "a1",
    agent_name: "Security",
    status: "done",
    ran_at: "2026-12-05T12:00:00Z",
    finished_at: "2026-12-05T12:01:00Z",
    cases_total: 9,
    cases_done: 9,
    agent_version: 3,
    model: "m",
    config_hash: "abcdef123",
    dataset_fingerprint: "ds1",
    metrics: metrics(),
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A dashboard agent.
 */
function agent(patch: Partial<EvalDashboardAgent>): EvalDashboardAgent {
  return {
    agent_id: "a1",
    agent_name: "Security",
    provider: "openrouter",
    model: "gpt-x",
    headline: metrics(),
    headline_version: 3,
    headline_ran_at: "2026-12-05T12:00:00Z",
    recall_trend: [0.5, null, 0.8],
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A dashboard response.
 */
function dashboard(patch: Partial<EvalDashboard> = {}): EvalDashboard {
  return { agents: [], recent_runs: [], alert: null, ...patch };
}

/** @returns The rendered overview over the real dashboard hook. */
function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(qc);
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
        <EvalOverview />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  clients = [];
  handlers = {};
  installFetch();
});
afterEach(() => {
  cleanup();
  for (const qc of clients) qc.clear();
  vi.unstubAllGlobals();
});

describe("EvalOverview", () => {
  it("SPEC-05 AC-125 AC-126 AC-127 an agent row shows model, headline, metrics and a keyboard-reachable link", async () => {
    const user = userEvent.setup();
    handlers[DASHBOARD_URL] = () =>
      json(
        200,
        dashboard({
          agents: [
            agent({ headline: metrics({ cases_error: 2 }) }),
            agent({ agent_id: "a2", agent_name: "Style", model: "gpt-y", headline: null, headline_version: null, headline_ran_at: null, recall_trend: [] }),
          ],
          recent_runs: [run({ metrics: metrics({ cases_error: 2 }) })],
        }),
      );
    renderPage();

    const link = await screen.findByRole("link", { name: "Open eval dashboard of Security" });
    /** the row links to the agent's own eval dashboard (AC-127) */
    expect(link).toHaveAttribute("href", "/eval/agents/a1");
    /** the row names the agent's model (AC-125) */
    expect(within(link).getByText("gpt-x")).toBeInTheDocument();
    /** the headline reads version, date, passed/total and the error count when above zero (AC-125) */
    expect(within(link).getByText(/v3 · Dec \d+ · 7\/9 pass · 2 errors/)).toBeInTheDocument();
    /** the latest headline run's recall is shown on the row (AC-126) */
    expect(within(link).getByText("80%")).toBeInTheDocument();
    /** the latest headline run's precision is shown on the row (AC-126) */
    expect(within(link).getByText("75%")).toBeInTheDocument();
    /** the latest headline run's citation accuracy is shown on the row (AC-126) */
    expect(within(link).getByText("100%")).toBeInTheDocument();
    /** an agent with headline runs gets a recall sparkline (AC-126) */
    expect(link.querySelector("svg")).not.toBeNull();

    const second = screen.getByRole("link", { name: "Open eval dashboard of Style" });
    /** the second agent's row links to its own dashboard, in the order of the Agents list (AC-125, AC-127) */
    expect(second).toHaveAttribute("href", "/eval/agents/a2");
    /** an agent without runs says so instead of a headline (AC-125) */
    expect(within(second).getByText("No eval runs yet")).toBeInTheDocument();
    /** no sparkline is drawn when the agent has no runs (AC-126) */
    expect(second.querySelector("svg")).toBeNull();

    await user.tab();
    /** the first Tab stop lands on the agent row link, so the row is keyboard-reachable (AC-127) */
    expect(link).toHaveFocus();
  });

  it("SPEC-05 AC-126 each headline metric of an agent row is captioned and the link describes all three", async () => {
    handlers[DASHBOARD_URL] = () => json(200, dashboard({ agents: [agent({ headline: metrics() })] }));
    renderPage();

    const link = await screen.findByRole("link", { name: "Open eval dashboard of Security" });
    /** Three bare percentages cannot be told apart: each carries its metric name on screen. */
    expect(within(link).getByText("Recall")).toBeInTheDocument();
    /** the Precision value is captioned with its metric name (AC-126) */
    expect(within(link).getByText("Precision")).toBeInTheDocument();
    /** the Citation value is captioned with its metric name (AC-126) */
    expect(within(link).getByText("Citation")).toBeInTheDocument();
    /** The link's label names only the agent, so its description carries the metrics for screen readers. */
    expect(link).toHaveAccessibleDescription(/Recall 80%.*Precision 75%.*Citation 100%/);
  });

  it("SPEC-05 AC-126 the agent row sparkline plots the non-null recall_trend values only", async () => {
    handlers[DASHBOARD_URL] = () =>
      json(
        200,
        dashboard({
          agents: [
            agent({ recall_trend: [0.5, null, 0.8] }),
            agent({ agent_id: "a2", agent_name: "Style", recall_trend: [0.1, 0.2, null, 0.4, 0.6] }),
          ],
        }),
      );
    renderPage();

    const vertices = async (name: string) => {
      const link = await screen.findByRole("link", { name });
      return link.querySelector("path")!.getAttribute("d")!.match(/[ML]/g)!.length;
    };
    /** one plotted point per non-null trend value */
    expect(await vertices("Open eval dashboard of Security")).toBe(2);
    /** a trend with gaps plots only its four non-null points (AC-126) */
    expect(await vertices("Open eval dashboard of Style")).toBe(4);
  });

  it("SPEC-05 AC-125 the headline version and date come from the agent even when the headline run is not among the recent runs", async () => {
    handlers[DASHBOARD_URL] = () =>
      json(
        200,
        dashboard({
          agents: [agent({ headline_version: 7, headline_ran_at: "2026-11-20T12:00:00Z" })],
          recent_runs: [],
        }),
      );
    renderPage();

    const link = await screen.findByRole("link", { name: "Open eval dashboard of Security" });
    /** The row reads the version and date from `headline_version` / `headline_ran_at`, not from `recent_runs`. */
    expect(within(link).getByText(/v7 · Nov 20 · 7\/9 pass/)).toBeInTheDocument();
  });

  it("SPEC-05 AC-128 AC-145 recent runs are limited to 6, newest first, with an icon-and-text status", async () => {
    const runs = Array.from({ length: 8 }, (_, i) =>
      run({
        id: `r${i}`,
        agent_version: i + 1,
        ran_at: `2026-12-0${i + 1}T12:00:00Z`,
        status: i === 7 ? "failed" : "done",
      }),
    );
    handlers[DASHBOARD_URL] = () => json(200, dashboard({ agents: [agent({})], recent_runs: runs }));
    renderPage();

    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    /** only the 6 most recently started runs are listed (AC-128) */
    expect(rows).toHaveLength(6);
    /** the newest run comes first and shows its agent version (AC-128) */
    expect(within(rows[0]!).getByText("v8")).toBeInTheDocument();
    /** a run shows its passed/total cases as "p / s" (AC-128) */
    expect(within(rows[0]!).getByText("7 / 9")).toBeInTheDocument();
    /** a failed run's status is a text label, not only an icon (AC-145) */
    expect(within(rows[0]!).getByText("failed")).toBeInTheDocument();
    /** the sixth row is the sixth newest run, so older runs are cut off (AC-128) */
    expect(within(rows[5]!).getByText("v3")).toBeInTheDocument();
    /** a finished run's status is a text label, not only an icon (AC-145) */
    expect(within(rows[1]!).getByText("done")).toBeInTheDocument();
  });

  it("SPEC-05 AC-133 no agents shows an empty state linking to /agents", async () => {
    handlers[DASHBOARD_URL] = () => json(200, dashboard());
    renderPage();

    /** a workspace without agents shows the empty state (AC-133) */
    expect(await screen.findByText("No agents yet")).toBeInTheDocument();
    /** the empty state offers a link to the Agents page (AC-133) */
    expect(screen.getByRole("link", { name: "Go to Agents" })).toHaveAttribute("href", "/agents");
  });

  it("SPEC-05 AC-135 a loading state shows until the dashboard arrives", async () => {
    handlers[DASHBOARD_URL] = () => json(200, dashboard({ agents: [agent({})] }));
    renderPage();

    /** a loading status is announced while the dashboard request is in flight (AC-135) */
    expect(screen.getByRole("status", { name: "Loading eval dashboard…" })).toBeInTheDocument();
    /** once the data arrives the agent row replaces the loading state (AC-135) */
    expect(await screen.findByRole("link", { name: /Open eval dashboard of Security/ })).toBeInTheDocument();
    /** the loading status disappears after the data arrived (AC-135) */
    expect(screen.queryByRole("status", { name: "Loading eval dashboard…" })).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-136 a failed request shows an inline error whose Retry reloads the data", async () => {
    const user = userEvent.setup();
    let fail = true;
    handlers[DASHBOARD_URL] = () =>
      fail
        ? json(500, { error: { code: "internal", message: "boom" } })
        : json(200, dashboard({ agents: [agent({})] }));
    renderPage();

    /** a failed dashboard request shows an inline error (AC-136) */
    expect(await screen.findByText("Could not load the eval dashboard")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    /** Retry after the failure loads the dashboard and shows the agent row (AC-136) */
    expect(await screen.findByRole("link", { name: /Open eval dashboard of Security/ })).toBeInTheDocument();
    /** Retry issues a new dashboard request instead of reusing the failed one (AC-136) */
    expect(requested.filter((r) => r === DASHBOARD_URL).length).toBeGreaterThanOrEqual(2);
  });
});
