import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  AgentColumn,
  FindingGroup,
  FindingRecord,
  GroupTake,
  MultiAgentColumnStatus,
  MultiAgentRun,
} from "@devdigest/shared";
import runs from "../../../../../../../../messages/en/runs.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: nav.replace }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "repo1", name: "payments-api", full_name: "acme/payments-api" } }),
}));

import { MultiAgentResults } from "./MultiAgentResults";

type Handler = (init?: RequestInit) => Response | Promise<Response>;

let handlers: Record<string, Handler>;
let requested: { key: string; body: unknown }[];

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Routes `fetch` to `handlers` by `METHOD pathname+search` and records every request. */
function installFetch() {
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      requested.push({ key, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      const handler = handlers[key];
      return handler ? await handler(init) : json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
}

/**
 * @param id Finding id.
 * @param over Fields to override.
 * @returns A finding record.
 */
function finding(id: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: `Title ${id}`,
    file: "src/a.ts",
    start_line: 10,
    end_line: 10,
    rationale: "Because.",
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

/**
 * @param i Column position; names the run and the agent.
 * @param over Fields to override.
 * @returns An agent column.
 */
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

/**
 * @param columns Columns of the run.
 * @param over Fields to override.
 * @param groups Finding groups.
 * @returns A multi-agent run.
 */
function makeRun(columns: AgentColumn[], over: Partial<MultiAgentRun> = {}, groups: FindingGroup[] = []): MultiAgentRun {
  return {
    id: "mar1",
    pr_id: "pr1",
    repo_id: "repo1",
    pr_number: 7,
    pr_title: "Add refunds",
    ran_at: "2026-01-01T00:00:00Z",
    completed_at: "2026-01-01T00:00:12Z",
    retry_of_id: null,
    status: "done",
    agent_count: columns.length,
    wall_clock_ms: 12400,
    total_tokens: 12345,
    total_cost_usd: 0.028,
    columns,
    groups,
    ...over,
  };
}

/**
 * @param i Column position.
 * @param findingId Finding of that column in the group, or null.
 * @returns A take of the column.
 */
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

/**
 * Two done columns whose findings f0 and f1 sit in one non-conflict group `g1`.
 * @returns The run.
 */
function runWithGroup(): MultiAgentRun {
  const f0 = finding("f0");
  const f1 = finding("f1");
  const group: FindingGroup = {
    id: "g1",
    file: "src/a.ts",
    start_line: 10,
    end_line: 10,
    title: "Group title",
    max_severity: "WARNING",
    flagged_count: 2,
    is_conflict: false,
    findings: [f0, f1],
    takes: [take(0, "f0"), take(1, "f1")],
  };
  return makeRun([column(0, { findings: [f0] }), column(1, { findings: [f1] })], {}, [group]);
}

/**
 * Renders the page body with the real hooks over the stubbed `fetch`.
 * @param view The `?view=` value the route would pass.
 * @returns The user-event instance.
 */
function setup(view: "columns" | "tabs" = "columns") {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ runs, prReview, eval: evalMessages }}>
        <MultiAgentResults repoId="repo1" runId="mar1" initialView={view} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/**
 * Stub the run read with a fixed response.
 * @param run The run to serve.
 */
function serve(run: MultiAgentRun) {
  handlers["GET /multi-agent-runs/mar1"] = () => json(200, run);
}

/** The scrollIntoView own property before the stub, or undefined when jsdom has none. */
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

beforeEach(() => {
  handlers = {};
  installFetch();
  nav.push.mockReset();
  nav.replace.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  if (originalScrollIntoView) {
    Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
  } else {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("MultiAgentResults", () => {
  it("SPEC-06 AC-89 AC-90 AC-91 AC-147 header, meta row and Configure run link", async () => {
    serve(makeRun([column(0), column(1)]));
    setup();
    const user = userEvent.setup();

    /** The title, the subtitle with the agent count and the switch show once the run has loaded. */
    expect(await screen.findByRole("heading", { level: 1, name: "Multi-Agent Review" })).toBeInTheDocument();
    /** The subtitle states how many agents were selected and the parallelism cap (AC-89). */
    expect(screen.getByText("2 selected agents · up to 4 in parallel")).toBeInTheDocument();
    /** The view switch is a radio group named View, reachable by assistive tech (AC-91). */
    expect(screen.getByRole("radiogroup", { name: "View" })).toBeInTheDocument();
    /** The meta row joins the PR, agent count, wall-clock, tokens and cost. */
    expect(screen.getByText("#7 Add refunds · 2 agents · 12.4s · 12,345 tokens · $0.028")).toBeInTheDocument();
    /** No raw message key leaks into the page. */
    expect(document.body.textContent).not.toMatch(/\bresults\.|\bruns\./);

    await user.click(screen.getByRole("button", { name: "Configure run" }));
    /** Configure run opens the form with the PR number and the agent ids of the columns. */
    expect(nav.push).toHaveBeenCalledWith("/repos/repo1/multi-agent?pr=7&agents=ag0,ag1");
  });

  it("SPEC-06 AC-90 meta row shows running while running and a dash for an unknown wall-clock", async () => {
    serve(makeRun([column(0, { status: "running" })], { status: "running", wall_clock_ms: null, total_cost_usd: null }));
    setup();
    /** A running run shows "running" and an unknown cost as a dash. */
    expect(await screen.findByText("#7 Add refunds · 1 agent · running · 12,345 tokens · —")).toBeInTheDocument();
    cleanup();

    serve(makeRun([column(0, { status: "failed" })], { status: "failed", wall_clock_ms: null }));
    setup();
    /** An ended run without a wall-clock shows a dash in its place. */
    expect(await screen.findByText("#7 Add refunds · 1 agent · — · 12,345 tokens · $0.028")).toBeInTheDocument();
  });

  it("SPEC-06 AC-92 AC-139 the radio group moves with the arrow keys and writes ?view=", async () => {
    serve(makeRun([column(0), column(1)]));
    setup();
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });

    const columnsRadio = screen.getByRole("radio", { name: "Columns" });
    /** Columns is the default and the only tab stop of the group. */
    expect(columnsRadio).toBeChecked();
    /** Only the checked radio is a tab stop; the other one is skipped by Tab (AC-139). */
    expect(screen.getByRole("radio", { name: "Tabs" })).toHaveAttribute("tabindex", "-1");

    columnsRadio.focus();
    await user.keyboard("{ArrowRight}");
    /** ArrowRight selects and focuses Tabs, swaps the view and writes it to the URL. */
    expect(screen.getByRole("radio", { name: "Tabs" })).toBeChecked();
    /** Keyboard selection moves focus to the newly selected radio (AC-139). */
    expect(screen.getByRole("radio", { name: "Tabs" })).toHaveFocus();
    /** The Tabs view replaces the Columns view and exposes its tablist (AC-92). */
    expect(screen.getByRole("tablist", { name: "Agents" })).toBeInTheDocument();
    /** The chosen view is written to the URL so it survives a reload (AC-92). */
    expect(nav.replace).toHaveBeenLastCalledWith("/repos/repo1/multi-agent/mar1?view=tabs");

    await user.keyboard("{ArrowLeft}");
    /** ArrowLeft goes back to Columns. */
    expect(screen.getByRole("radio", { name: "Columns" })).toBeChecked();
    /** Going back writes view=columns to the URL (AC-92). */
    expect(nav.replace).toHaveBeenLastCalledWith("/repos/repo1/multi-agent/mar1?view=columns");
  });

  it("SPEC-06 AC-92 the initial view comes from the route", async () => {
    serve(makeRun([column(0)]));
    setup("tabs");
    /** `?view=tabs` opens the Tabs view. */
    expect(await screen.findByRole("tablist", { name: "Agents" })).toBeInTheDocument();
    /** The radio of the opened view is checked, matching the route (AC-92). */
    expect(screen.getByRole("radio", { name: "Tabs" })).toBeChecked();
  });

  it("SPEC-06 AC-94 shows a loading state during the first load", async () => {
    let release: (r: Response) => void = () => {};
    handlers["GET /multi-agent-runs/mar1"] = () => new Promise<Response>((resolve) => (release = resolve));
    setup();
    /** Before the response arrives the page shows the loading status and no heading. */
    expect(await screen.findByRole("status")).toHaveTextContent("Loading multi-agent run…");
    /** No page title is shown while the run is still loading (AC-94). */
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    await act(async () => release(json(200, makeRun([column(0)]))));
    /** Once the response arrives the page title replaces the loading state (AC-94). */
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("SPEC-06 AC-95 a missing run shows Not found with a link to Configure run", async () => {
    handlers["GET /multi-agent-runs/mar1"] = () => json(404, { error: { code: "not_found", message: "no" } });
    setup();
    /** The 404 state names the problem and links to the Configure run page. */
    expect(await screen.findByText("Multi-agent run not found")).toBeInTheDocument();
    /** The not-found state links back to the Configure run page (AC-95). */
    expect(screen.getByRole("link", { name: "Configure a run" })).toHaveAttribute("href", "/repos/repo1/multi-agent");
  });

  it("SPEC-06 AC-96 a server error shows an error state and Retry reloads the run", async () => {
    let fail = true;
    handlers["GET /multi-agent-runs/mar1"] = () =>
      fail ? json(500, { error: { code: "boom", message: "x" } }) : json(200, makeRun([column(0)]));
    setup();
    const user = userEvent.setup();

    /** After the one automatic retry the error state with a Retry action appears. */
    expect(await screen.findByText("Could not load the multi-agent run.", {}, { timeout: 4000 })).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** Retry refetches and the results replace the error. */
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("SPEC-06 AC-97 a run without columns shows the empty message and a link", async () => {
    serve(makeRun([], { agent_count: 0 }));
    setup();
    /** The empty state names the problem and links to the Configure run page. */
    expect(await screen.findByText("This multi-agent run has no agent runs left")).toBeInTheDocument();
    /** The empty state links to the Configure run page so the user can start over (AC-97). */
    expect(screen.getByRole("link", { name: "Configure a run" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-93 AC-142 a status change shows on the next poll within 3 s and is announced", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let polls = 0;
    handlers["GET /multi-agent-runs/mar1"] = () => {
      polls += 1;
      return polls === 1
        ? json(200, makeRun([column(0, { status: "running", score: null, duration_ms: null })], { status: "running", wall_clock_ms: null }))
        : json(200, makeRun([column(0, { findings: [finding("f0"), finding("f1")] })]));
    };
    setup();
    await screen.findByText("Running");
    const live = screen.getAllByRole("status").find((el) => el.getAttribute("aria-live") === "polite");

    /** The first load is shown but not announced. */
    expect(live).toHaveTextContent("");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    /** Without a reload the column turns Done and the live region announces the agent, status and findings. */
    await waitFor(() => expect(screen.getByText("Done")).toBeInTheDocument());
    /** The announcement names the agent, its new status and the finding count (AC-142). */
    expect(live).toHaveTextContent("Agent 0: Done, 2 findings");
    /** The status change came from exactly one extra poll, not a page reload (AC-93). */
    expect(polls).toBe(2);
  });

  it("SPEC-06 AC-106 View trace opens the drawer for a finished run and loads its trace", async () => {
    serve(makeRun([column(0), column(1)]));
    handlers["GET /runs/run1/trace"] = () => json(404, { error: { code: "not_found", message: "n" } });
    setup();
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });

    await user.click(screen.getAllByRole("button", { name: "View trace" })[1]!);
    /** The drawer of the second agent opens and requests the persisted trace of that run. */
    expect(await screen.findByText("Agent run · Agent 1")).toBeInTheDocument();
    /** The persisted trace of the chosen run is requested (AC-106). */
    await waitFor(() => expect(requested.some((r) => r.key === "GET /runs/run1/trace")).toBe(true));
  });

  it("SPEC-06 AC-106 View trace of a running agent opens the live log stream", async () => {
    const sources: { close: () => void }[] = [];
    vi.stubGlobal(
      "EventSource",
      class {
        onmessage: unknown = null;
        onerror: unknown = null;
        constructor() {
          sources.push(this);
        }
        addEventListener() {}
        close() {}
      },
    );
    serve(makeRun([column(0, { status: "running" })], { status: "running", wall_clock_ms: null }));
    setup();
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });

    await user.click(screen.getByRole("button", { name: "View trace" }));
    /** A queued or running run subscribes to its event stream for the Live log. */
    expect(await screen.findByText("Agent run · Agent 0")).toBeInTheDocument();
    /** Exactly one event stream is opened for the running run (AC-106). */
    expect(sources).toHaveLength(1);
  });

  it("SPEC-06 AC-143 closing the trace drawer returns focus to View trace", async () => {
    serve(makeRun([column(0)]));
    handlers["GET /runs/run0/trace"] = () => json(404, { error: { code: "not_found", message: "n" } });
    setup();
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });

    const button = screen.getByRole("button", { name: "View trace" });
    await user.click(button);
    await screen.findByText("Agent run · Agent 0");
    await user.keyboard("{Escape}");
    /** After Escape the drawer is gone and the control that opened it has focus again. */
    await waitFor(() => expect(screen.queryByText("Agent run · Agent 0")).not.toBeInTheDocument());
    /** Closing the drawer returns focus to the control that opened it (AC-143). */
    expect(button).toHaveFocus();
  });

  it("SPEC-06 AC-115 AC-126 both views show Where agents disagree, the filter starts off", async () => {
    serve(runWithGroup());
    setup();
    await screen.findByRole("heading", { level: 1 });
    /** The Columns view shows the block with the switch off. */
    expect(screen.getByRole("heading", { name: "Where agents disagree" })).toBeInTheDocument();
    /** The filter switch is off when the page opens (AC-126). */
    expect(screen.getByRole("switch", { name: "Show only conflicts" })).not.toBeChecked();

    await userEvent.setup().click(screen.getByRole("radio", { name: "Tabs" }));
    /** The Tabs view keeps the same block. */
    expect(screen.getByRole("heading", { name: "Where agents disagree" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-133 an Also flagged by chip turns the filter off and focuses the hidden group", async () => {
    serve(runWithGroup());
    setup();
    const user = userEvent.setup();
    await screen.findByRole("heading", { level: 1 });

    await user.click(screen.getByRole("switch", { name: "Show only conflicts" }));
    /** The group is not a conflict, so the filter hides it. */
    expect(document.getElementById("ma-group-g1")).toBeNull();

    const col0 = screen.getByRole("region", { name: "Agent 0 column" });
    await user.click(within(col0).getByRole("button", { name: "Go to the group also flagged by Agent 1" }));
    /** The chip switches the filter off, scrolls to the group card and moves focus to it. */
    expect(screen.getByRole("switch", { name: "Show only conflicts" })).not.toBeChecked();
    const card = document.getElementById("ma-group-g1");
    /** The target group card exists after the filter was turned off (AC-133). */
    expect(card).not.toBeNull();
    /** Focus moves to the requested group card (AC-133). */
    expect(card).toHaveFocus();
    /** The group card is scrolled into view so the user sees where the chip led (AC-133). */
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("SPEC-06 AC-134 AC-135 Retry failed agents posts agentIds and retryOf then opens the new run", async () => {
    serve(
      makeRun([column(0), column(1, { status: "failed", error: "boom" }), column(2, { status: "cancelled", agent_id: null })], {
        status: "partial",
      }),
    );
    handlers["POST /pulls/pr1/review"] = () =>
      json(200, { pr_id: "pr1", runs: [], multi_agent_run_id: "mar2", reviews: [] });
    setup();
    const user = userEvent.setup();

    /** One failed agent still exists; the cancelled column has no agent and is not counted. */
    const retry = await screen.findByRole("button", { name: "Retry failed agents (1)" });
    await user.click(retry);
    /** A successful retry opens the results page of the new run (AC-135). */
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/repo1/multi-agent/mar2"));
    /** The request carries exactly the failed agents and the id of this run. */
    expect(requested.find((r) => r.key === "POST /pulls/pr1/review")?.body).toEqual({ agentIds: ["ag1"], retryOf: "mar1" });
  });

  it("SPEC-06 AC-134 no Retry failed agents while the run is running or when nothing failed", async () => {
    serve(makeRun([column(0, { status: "running" }), column(1, { status: "failed" })], { status: "running", wall_clock_ms: null }));
    setup();
    await screen.findByRole("heading", { level: 1 });
    /** A running run offers no retry. */
    expect(screen.queryByRole("button", { name: /Retry failed agents/ })).not.toBeInTheDocument();
    cleanup();

    serve(makeRun([column(0), column(1)]));
    setup();
    await screen.findByRole("heading", { level: 1 });
    /** A fully done run offers no retry. */
    expect(screen.queryByRole("button", { name: /Retry failed agents/ })).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-136 a retry run links to the original run", async () => {
    serve(makeRun([column(0)], { retry_of_id: "mar0" }));
    setup();
    /** The header shows the Retry of label and a link to the original results page. */
    expect(await screen.findByRole("link", { name: "the original run" })).toHaveAttribute("href", "/repos/repo1/multi-agent/mar0");
  });

  it("SPEC-06 AC-137 AC-138 Cancel all posts the cancel and announces the count", async () => {
    serve(makeRun([column(0, { status: "running" }), column(1, { status: "queued" })], { status: "running", wall_clock_ms: null }));
    handlers["POST /multi-agent-runs/mar1/cancel"] = () => json(200, { cancelled: 2 });
    setup();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Cancel all" }));
    /** The cancel request is sent and a polite live region announces how many runs were cancelled. */
    await waitFor(() => expect(requested.some((r) => r.key === "POST /multi-agent-runs/mar1/cancel")).toBe(true));
    const live = screen.getAllByRole("status").find((el) => el.getAttribute("aria-live") === "polite");
    /** The announcement states how many agent runs were cancelled (AC-138). */
    await waitFor(() => expect(live).toHaveTextContent("Cancelled 2 agent runs"));
  });

  it("SPEC-06 AC-137 Cancel all is hidden once no agent run is queued or running", async () => {
    serve(makeRun([column(0), column(1, { status: "failed" })]));
    setup();
    await screen.findByRole("heading", { level: 1 });
    /** Nothing is in flight, so there is nothing to cancel. */
    expect(screen.queryByRole("button", { name: "Cancel all" })).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-111 accepting a finding on the results page shows the new state after the refetch", async () => {
    let accepted = false;
    handlers["GET /multi-agent-runs/mar1"] = () =>
      json(
        200,
        makeRun([column(0, { findings: [finding("f0", accepted ? { accepted_at: "2026-01-01T00:01:00Z" } : {})] })]),
      );
    handlers["POST /findings/f0/accept"] = () => {
      accepted = true;
      return json(200, { finding: finding("f0", { accepted_at: "2026-01-01T00:01:00Z" }) });
    };
    setup("tabs");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Accept" }));
    /** The accept call invalidates the run, which is read again and shows the accepted tag. */
    expect(await screen.findByText("accepted")).toBeInTheDocument();
    /** The run was read again after the accept, so the page reflects server state (AC-111). */
    expect(requested.filter((r) => r.key === "GET /multi-agent-runs/mar1").length).toBeGreaterThanOrEqual(2);
  });

  it("SPEC-06 AC-142 does not announce a status that did not change", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const statuses: MultiAgentColumnStatus[] = ["running", "running"];
    let polls = 0;
    handlers["GET /multi-agent-runs/mar1"] = () => {
      const status = statuses[Math.min(polls, 1)]!;
      polls += 1;
      return json(200, makeRun([column(0, { status })], { status: "running", wall_clock_ms: null }));
    };
    setup();
    await screen.findByText("Running");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    const live = screen.getAllByRole("status").find((el) => el.getAttribute("aria-live") === "polite");
    /** Two polls with the same status produce no announcement. */
    expect(polls).toBeGreaterThanOrEqual(2);
    /** The live region stays empty when the status did not change (AC-142). */
    expect(live).toHaveTextContent("");
  });
});
