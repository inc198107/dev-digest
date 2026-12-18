import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { formatUsd } from "@devdigest/ui";
import type { Agent, AgentRunEstimate, PrMeta } from "@devdigest/shared";
import runsMessages from "../../../../../../../messages/en/runs.json";
import { ToastProvider, notify } from "@/lib/toast";

const nav = vi.hoisted(() => ({ push: vi.fn(), notFound: false }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    activeRepo: { id: "r1", name: "payments-api", full_name: "acme/payments-api" },
    repos: [],
    reposLoaded: true,
  }),
  useRepoNotFound: () => nav.notFound,
}));

import { ConfigureRun } from "./ConfigureRun";

type Handler = (init?: RequestInit) => Response | Promise<Response>;

let handlers: Record<string, Handler>;
let requested: { key: string; body: unknown }[];
let clients: QueryClient[];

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
 * @param patch Fields to override.
 * @returns A pull request list entry.
 */
const pull = (patch: Partial<PrMeta>): PrMeta => ({
  id: "p1",
  number: 482,
  title: "Add refunds",
  author: "ana",
  branch: "feat/refunds",
  base: "main",
  head_sha: "abc",
  additions: 1,
  deletions: 1,
  files_count: 1,
  status: "needs_review",
  ...patch,
});

/**
 * @param id Agent id; also used as the name seed.
 * @param patch Fields to override.
 * @returns An enabled agent.
 */
const agent = (id: string, patch: Partial<Agent> = {}): Agent => ({
  id,
  name: `Agent ${id}`,
  description: `Does ${id}`,
  provider: "openrouter",
  model: "m",
  system_prompt: "p",
  enabled: true,
  version: 1,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  ...patch,
} as Agent);

/**
 * @param agent_id Agent id.
 * @param patch Fields to override.
 * @returns An estimate row with data.
 */
const est = (agent_id: string, patch: Partial<AgentRunEstimate> = {}): AgentRunEstimate => ({
  agent_id,
  model: "m",
  sample_size: 3,
  median_duration_ms: 1000,
  median_cost_usd: 0.01,
  ...patch,
});

const PULLS = [
  pull({}),
  pull({ id: "p2", number: 480, title: "Old stale", status: "stale" }),
  pull({ id: "p3", number: 479, title: "Fix typo", status: "reviewed" }),
];

/**
 * @param agents Agents returned by `GET /agents`.
 * @param estimates Rows returned by `GET /agents/run-estimates`.
 */
function stubData(agents: Agent[], estimates: AgentRunEstimate[] = []) {
  handlers["GET /repos/r1/pulls"] = () => json(200, PULLS);
  handlers["GET /agents"] = () => json(200, agents);
  handlers["GET /agents/run-estimates"] = () => json(200, estimates);
}

/**
 * Renders the form with the real hooks over the stubbed `fetch`.
 * @param props The `?pr=` and `?agents=` values.
 * @returns The rendered page.
 */
function renderPage(props: { pr?: string; agents?: string } = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: new MutationCache({ onError: (err) => notify.error((err as Error).message) }),
  });
  clients.push(qc);
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <NextIntlClientProvider locale="en" messages={{ runs: runsMessages }}>
          <ConfigureRun repoId="r1" initialPr={props.pr ?? null} initialAgents={props.agents ?? null} />
        </NextIntlClientProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/** @returns The run button, found by its catalog label. */
const runButton = (name: string | RegExp) => screen.findByRole("button", { name });

beforeEach(() => {
  clients = [];
  nav.push.mockReset();
  nav.notFound = false;
  handlers = {};
  installFetch();
});
afterEach(() => {
  cleanup();
  for (const qc of clients) qc.clear();
  vi.unstubAllGlobals();
});

describe("ConfigureRun", () => {
  it("SPEC-06 AC-71 AC-72 AC-75 AC-77 AC-80 shows both steps, lists non-stale PRs, and checks every agent once a PR is picked", async () => {
    stubData([agent("a1"), agent("a2"), agent("a3")]);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "Run a Multi-Agent Review" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Pull request" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agents to run" })).toBeInTheDocument();
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
    expect(await runButton("Select agents")).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Pull request" }));
    expect(screen.getByRole("button", { name: /#482 · Add refunds/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /#479 · Fix typo/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /#480/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /#482 · Add refunds/ }));

    for (const id of ["a1", "a2", "a3"]) {
      expect(screen.getByRole("checkbox", { name: `Agent ${id}` })).toHaveAttribute("aria-checked", "true");
    }
    expect(screen.queryByText("Pick a pull request first")).not.toBeInTheDocument();
    expect(await runButton("Run multi-agent review (3)")).toBeEnabled();
  });

  it("SPEC-06 AC-73 preselects a stale PR from ?pr", async () => {
    stubData([agent("a1")]);
    renderPage({ pr: "480" });

    expect(await screen.findByRole("button", { name: "Pull request: #480 · Old stale" })).toBeInTheDocument();
    expect(await screen.findByRole("checkbox", { name: "Agent a1" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-74 shows a notice and selects nothing when ?pr is not in the repo", async () => {
    stubData([agent("a1")]);
    renderPage({ pr: "999" });

    expect(await screen.findByText("PR #999 is not in this repository")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pull request" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
  });

  it("SPEC-06 AC-76 AC-144 AC-146 shows one card per enabled agent with name, description, estimate and colour marker", async () => {
    stubData(
      [agent("a1"), agent("a2"), agent("a3"), agent("a4", { enabled: false })],
      [
        est("a1", { median_duration_ms: 6200, median_cost_usd: 0.0123 }),
        est("a2", { median_duration_ms: 4000, median_cost_usd: null }),
        est("a3", { sample_size: 0, median_duration_ms: null, median_cost_usd: null }),
      ],
    );
    renderPage({ pr: "482" });

    const first = await screen.findByRole("checkbox", { name: "Agent a1" });
    expect(screen.queryByRole("checkbox", { name: "Agent a4" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    const card = first.closest("label")?.parentElement as HTMLElement;
    expect(within(card).getByText("Agent a1")).toBeInTheDocument();
    expect(within(card).getByText("Does a1")).toBeInTheDocument();
    expect(within(card).getByText(`6.2s · ${formatUsd(0.0123)}`)).toBeInTheDocument();
    expect(screen.getByText("4.0s · —")).toBeInTheDocument();
    expect(screen.getByText("no estimate yet")).toBeInTheDocument();
    const dots = screen.getAllByTestId("agent-marker-dot");
    expect(dots).toHaveLength(3);
    expect(new Set(dots.map((d) => (d as HTMLElement).style.background)).size).toBe(3);
  });

  it("SPEC-06 AC-78 checks only the enabled agents listed in ?agents", async () => {
    stubData([agent("a1"), agent("a2"), agent("a3"), agent("a4", { enabled: false })]);
    renderPage({ pr: "482", agents: "a1,a3,a4" });

    expect(await screen.findByRole("checkbox", { name: "Agent a1" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: "Agent a2" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("checkbox", { name: "Agent a3" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeEnabled();
  });

  it("SPEC-06 AC-79 AC-80 Clear all and Select all drive the run button label", async () => {
    stubData([agent("a1"), agent("a2")]);
    const user = userEvent.setup();
    renderPage({ pr: "482" });

    expect(await runButton("Run multi-agent review (2)")).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByRole("button", { name: "Select agents" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Agent a1" })).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("checkbox", { name: "Agent a2" }));
    expect(screen.getByRole("button", { name: "Run 1 agent" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeEnabled();
  });

  it("SPEC-06 AC-81 five agents need ceil(5/4) = 2 rounds of the largest duration and sum the costs", async () => {
    const agents = ["a1", "a2", "a3", "a4", "a5"].map((id) => agent(id));
    stubData(agents, [
      est("a1", { median_duration_ms: 1000 }),
      est("a2", { median_duration_ms: 2000 }),
      est("a3", { median_duration_ms: 4000 }),
      est("a4", { median_duration_ms: 3000 }),
      est("a5", { median_duration_ms: 500 }),
    ]);
    renderPage({ pr: "482" });

    expect(await screen.findByText(`≈ 8.0s · ${formatUsd(0.05)} · up to 4 in parallel`)).toBeInTheDocument();
    expect(screen.queryByText(/without estimate/)).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-82 leaves agents without an estimate out of the total and counts them", async () => {
    stubData(
      [agent("a1"), agent("a2"), agent("a3")],
      [
        est("a1", { median_duration_ms: 6200, median_cost_usd: 0.0123 }),
        est("a2", { median_duration_ms: 4000, median_cost_usd: null }),
        est("a3", { sample_size: 0, median_duration_ms: null, median_cost_usd: null }),
      ],
    );
    renderPage({ pr: "482" });

    expect(
      await screen.findByText(`≈ 6.2s · ${formatUsd(0.0123)} · up to 4 in parallel + 1 without estimate`),
    ).toBeInTheDocument();
  });

  it("SPEC-06 AC-62 AC-145 blocks a ninth agent with an aria-disabled button described by the hint", async () => {
    const agents = Array.from({ length: 9 }, (_, i) => agent(`a${i + 1}`));
    stubData(agents);
    handlers["POST /pulls/p1/review"] = () => json(200, { pr_id: "p1", runs: [], multi_agent_run_id: "ma1", reviews: [] });
    const user = userEvent.setup();
    renderPage({ pr: "482" });

    const button = await runButton("Run multi-agent review (9)");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAccessibleDescription("At most 8 agents per run");
    await user.click(button);
    expect(requested.some((r) => r.key.startsWith("POST"))).toBe(false);

    await user.click(screen.getByRole("checkbox", { name: "Agent a9" }));
    const eight = screen.getByRole("button", { name: "Run multi-agent review (8)" });
    expect(eight).not.toHaveAttribute("aria-disabled");
    expect(screen.queryByText("At most 8 agents per run")).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-83 starts two agents with agentIds and opens the multi-agent run", async () => {
    stubData([agent("a1"), agent("a2")]);
    handlers["POST /pulls/p1/review"] = () => json(200, { pr_id: "p1", runs: [], multi_agent_run_id: "ma1", reviews: [] });
    const user = userEvent.setup();
    renderPage({ pr: "482" });

    await user.click(await runButton("Run multi-agent review (2)"));

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/r1/multi-agent/ma1"));
    expect(requested.find((r) => r.key === "POST /pulls/p1/review")?.body).toEqual({ agentIds: ["a1", "a2"] });
  });

  it("SPEC-06 AC-84 starts one agent and opens the PR page on the findings tab", async () => {
    stubData([agent("a1"), agent("a2")]);
    handlers["POST /pulls/p1/review"] = () => json(200, { pr_id: "p1", runs: [], multi_agent_run_id: null, reviews: [] });
    const user = userEvent.setup();
    renderPage({ pr: "482", agents: "a2" });

    await user.click(await runButton("Run 1 agent"));

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/r1/pulls/482?tab=findings"));
    expect(requested.find((r) => r.key === "POST /pulls/p1/review")?.body).toEqual({ agentIds: ["a2"] });
  });

  it("SPEC-06 AC-67 reads Running… while the request is pending and ignores a second click", async () => {
    stubData([agent("a1"), agent("a2")]);
    let release: (r: Response) => void = () => undefined;
    handlers["POST /pulls/p1/review"] = () => new Promise<Response>((resolve) => (release = resolve));
    const user = userEvent.setup();
    renderPage({ pr: "482" });

    await user.click(await runButton("Run multi-agent review (2)"));
    const pending = await screen.findByRole("button", { name: "Running…" });
    await user.click(pending);
    expect(requested.filter((r) => r.key.startsWith("POST"))).toHaveLength(1);

    release(json(200, { pr_id: "p1", runs: [], multi_agent_run_id: "ma1", reviews: [] }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
  });

  it("SPEC-06 AC-70 toasts the error message of a failed start and keeps the page", async () => {
    stubData([agent("a1"), agent("a2")]);
    handlers["POST /pulls/p1/review"] = () =>
      json(429, { error: { code: "rate_limited", message: "Too many review requests" } });
    const user = userEvent.setup();
    renderPage({ pr: "482" });

    await user.click(await runButton("Run multi-agent review (2)"));

    expect(await screen.findByText("Too many review requests")).toBeInTheDocument();
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeEnabled();
  });

  it("SPEC-06 AC-85 shows the empty state with a Go to Agents action when no agent is enabled", async () => {
    stubData([agent("a1", { enabled: false })]);
    const user = userEvent.setup();
    renderPage({ pr: "482" });

    expect(await screen.findByText("Enable agents to run reviews")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to Agents" }));
    expect(nav.push).toHaveBeenCalledWith("/agents");
  });

  it("SPEC-06 AC-86 shows the empty selector message with a link to the pull requests page", async () => {
    stubData([agent("a1")]);
    handlers["GET /repos/r1/pulls"] = () => json(200, []);
    renderPage();

    expect(await screen.findByText("No pull requests in this repository")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Pull Requests" })).toHaveAttribute("href", "/repos/r1/pulls");
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
  });

  it("SPEC-06 AC-87 shows an inline error with Retry when the PR list fails, then recovers", async () => {
    stubData([agent("a1")]);
    let failing = true;
    handlers["GET /repos/r1/pulls"] = () => (failing ? json(500, { error: { code: "boom", message: "boom" } }) : json(200, PULLS));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Could not load pull requests or agents.")).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("button", { name: "Pull request" })).toBeInTheDocument();
    expect(screen.queryByText("Could not load pull requests or agents.")).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-88 shows no estimate on every card and keeps the run button usable when estimates fail", async () => {
    stubData([agent("a1"), agent("a2")]);
    handlers["GET /agents/run-estimates"] = () => json(500, { error: { code: "boom", message: "boom" } });
    renderPage({ pr: "482" });

    expect(await runButton("Run multi-agent review (2)")).toBeEnabled();
    await waitFor(() => expect(requested.some((r) => r.key === "GET /agents/run-estimates")).toBe(true));
    expect(screen.getAllByText("no estimate yet")).toHaveLength(2);
    expect(screen.getByText(/without estimate/)).toBeInTheDocument();
  });

  it("SPEC-06 AC-147 takes the title and labels from the runs catalog", async () => {
    stubData([agent("a1")]);
    renderPage({ pr: "482" });

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(runsMessages.configure.title);
    expect(await screen.findByRole("button", { name: runsMessages.configure.runOne })).toBeInTheDocument();
  });
});
