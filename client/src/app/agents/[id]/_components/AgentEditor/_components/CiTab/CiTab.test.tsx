import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentCiState, CiInstallationView, CiRun } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import ciMessages from "../../../../../../../../messages/en/ci.json";
import { ToastProvider } from "../../../../../../../lib/toast";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/agents/a1",
  useSearchParams: () => new URLSearchParams("tab=ci"),
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ repos: [], repoId: null, reposLoaded: true }),
}));

import { AgentEditor } from "../../AgentEditor";

const AGENT = {
  id: "a1",
  name: "Security Reviewer",
  description: "d",
  provider: "openrouter",
  model: "m",
  system_prompt: "p",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
} as unknown as Agent;

/** Fixed instant used for every time fixture, so no test depends on the real clock. */
const FIXED_ISO = "2026-12-18T10:00:00.000Z";

/** One recorded fetch call. */
interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

/**
 * Builds a CI run fixture.
 * @param over Fields to override.
 * @returns A CiRun.
 */
function run(over: Partial<CiRun> = {}): CiRun {
  return {
    id: "r1", ci_installation_id: "i1", agent_id: "a1", agent_run_id: null, agent: "Security Reviewer", agent_version: 1,
    repo: "acme/api", github_repo_id: 1, pr_number: 7, pr_title: "Fix auth", head_sha: "abcdef1234", github_run_id: 5,
    run_attempt: 1, github_url: "https://github.com/acme/api/actions/runs/5", ran_at: FIXED_ISO,
    status: "succeeded", verdict: "COMMENT", verification: "verified", reason: null, findings_count: 0, critical: 0,
    warning: 0, suggestion: 0, blockers: 0, cost_usd: 0.01, duration_s: 3, tokens_in: 1, tokens_out: 1, provider: "openrouter",
    model: "m", runner_version: "1", runner_digest: null, skill_versions: null, source: "gha",
    ...over,
  };
}

/**
 * Builds an installation view fixture.
 * @param over Fields to override.
 * @returns A CiInstallationView.
 */
function installation(over: Partial<CiInstallationView> = {}): CiInstallationView {
  return {
    id: "i1", agent_id: "a1", repo: "acme/api", github_repo_id: 1, target_type: "gha", base_branch: "main",
    branch: "devdigest/ci", pr_number: 3, pr_url: "https://github.com/acme/api/pull/3", status: "active", post_as: "github_review",
    triggers: ["opened"], agent_version: 1, workflow_version: 1, openrouter_secret: "set", installed_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z", last_refreshed_at: null, up_to_date: true, last_run: run(),
    ...over,
  } as CiInstallationView;
}

/**
 * Builds the agent CI state.
 * @param over Fields to override.
 * @returns An AgentCiState.
 */
function ciState(over: Partial<AgentCiState> = {}): AgentCiState {
  return {
    agent_id: "a1", agent_version: 1, workflow_version: 1, exportable: true, not_exportable_reason: null,
    runner_available: true, installations: [installation()], ...over,
  };
}

/**
 * Stubs fetch by `${method} ${pathname}`; unknown routes answer 500.
 * @param routes Route key to answer body (or `{status, body}`).
 * @returns The recorded calls.
 */
function stub(routes: Record<string, unknown>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const method = init?.method ?? "GET";
      calls.push({ method, path: u.pathname, search: u.search, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      const route = routes[`${method} ${u.pathname}`] as { status?: number; body?: unknown } | undefined;
      const status = route?.status ?? (route ? 200 : 500);
      return new Response(JSON.stringify(route ? (route.body ?? {}) : { error: { code: "x", message: "no route" } }), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}

/**
 * Default routes for a state; override per test.
 * @param state The agent CI state.
 * @param extra Extra routes.
 * @returns The routes map.
 */
function routesFor(state: AgentCiState, extra: Record<string, unknown> = {}) {
  return {
    "GET /agents/a1/ci": { body: state },
    "GET /ci/runs": { body: { items: [run()], next_cursor: null, workspace_has_runs: true, workspace_has_installations: true } },
    "POST /ci/refresh": { body: { refreshed_at: FIXED_ISO, runs_ingested: 0, errors: [] } },
    ...extra,
  };
}

/**
 * Renders the editor on the CI tab.
 * @returns The render result.
 */
function renderCi() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents: agentsMessages, ci: ciMessages }}>
        <ToastProvider>
          <AgentEditor agent={AGENT} tab="ci" onTab={() => {}} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("CiTab", () => {
  it("AC-1: the CI tab comes after Evals", async () => {
    stub(routesFor(ciState()));
    renderCi();
    const bar = screen.getByRole("button", { name: "Evals" }).parentElement as HTMLElement;
    const names = within(bar).getAllByRole("button").map((tab) => tab.textContent);
    /** The CI tab is the last tab, right after Evals. */
    expect(names.slice(-2)).toEqual(["Evals", "CI"]);
    await screen.findByText("CI deployment");
  });

  it("AC-2 and AC-3: an agent without installations shows the empty state and Add to CI opens an empty wizard", async () => {
    stub(routesFor(ciState({ installations: [] })));
    renderCi();
    /** The empty state heading and body are shown. */
    expect(await screen.findByText("Not in CI yet")).toBeInTheDocument();
    /** the empty state body explains what deploying to CI does */
    expect(screen.getByText(/Deploy this agent to run automatically/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add to CI" }));
    /** The wizard opens on the Target step with an empty repository field. */
    expect(await screen.findByLabelText("Target repository")).toHaveValue("");
  });

  it("AC-4 and AC-151: a disabled agent disables the export actions with a described reason", async () => {
    stub(routesFor(ciState({ installations: [], exportable: false, not_exportable_reason: "agent_disabled" })));
    renderCi();
    const button = await screen.findByRole("button", { name: "Add to CI" });
    /** The action is aria-disabled and described by the visible reason. */
    expect(button).toHaveAttribute("aria-disabled", "true");
    const reason = screen.getByText("Enable the agent to export it to CI");
    /** the reason element is linked to the disabled action through aria-describedby */
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
    await userEvent.click(button);
    /** Activating a disabled action does not open the wizard. */
    expect(screen.queryByLabelText("Target repository")).not.toBeInTheDocument();
  });

  it("AC-5: a provider other than openrouter disables the actions with its reason", async () => {
    stub(routesFor(ciState({ installations: [installation({ up_to_date: false })], exportable: false, not_exportable_reason: "provider_not_supported" })));
    renderCi();
    const reason = await screen.findByText("The CI runner supports OpenRouter agents only");
    /** Update CI config, Add to CI and the row Update are all aria-disabled. */
    for (const name of ["Update CI config", "Add to CI", "Update"]) {
      const b = screen.getByRole("button", { name });
      /** each export action stays aria-disabled while the provider is unsupported */
      expect(b).toHaveAttribute("aria-disabled", "true");
      /** each disabled action is described by the visible provider reason */
      expect(b.getAttribute("aria-describedby")).toBe(reason.id);
    }
  });

  it("AC-76 and AC-78: opening the tab refreshes this agent once and does not poll", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const calls = stub(routesFor(ciState()));
      renderCi();
      await screen.findByText("CI deployment");
      await vi.advanceTimersByTimeAsync(120_000);
      const refreshes = calls.filter((c) => c.path === "/ci/refresh");
      /** Exactly one refresh, scoped to the agent, even after minutes pass. */
      expect(refreshes).toHaveLength(1);
      /** the single refresh request is scoped to this agent only */
      expect(refreshes[0]?.body).toEqual({ agent_id: "a1" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("AC-77 and AC-99: Refresh re-reads GitHub and Last refreshed shows the time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(FIXED_ISO));
    const calls = stub(routesFor(ciState()));
    renderCi();
    /** the refresh time is shown as relative text */
    expect(await screen.findByText("Last refreshed just now")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    /** Refresh posts a second refresh request to GitHub */
    await waitFor(() => expect(calls.filter((c) => c.path === "/ci/refresh")).toHaveLength(2));
  });

  it("AC-121: refresh errors show per repository with Retry and keep the table", async () => {
    const calls = stub(
      routesFor(ciState(), {
        "POST /ci/refresh": {
          body: { refreshed_at: FIXED_ISO, runs_ingested: 0, errors: [{ repo: "acme/api", code: "github_error", message: "boom", retry_at: null }] },
        },
      }),
    );
    renderCi();
    /** The message names the repository and the problem. */
    expect(await screen.findByText("Could not refresh acme/api: boom")).toBeInTheDocument();
    /** The runs table is still rendered. */
    expect(screen.getByRole("columnheader", { name: "Repository" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    /** Retry posts another refresh request */
    await waitFor(() => expect(calls.filter((c) => c.path === "/ci/refresh")).toHaveLength(2));
  });

  it("AC-124, AC-127 and AC-152: the deployment shows heading, count and an installation row in text", async () => {
    stub(routesFor(ciState({ installations: [installation(), installation({ id: "i2", repo: "acme/web", status: "pending", last_run: null })] })));
    renderCi();
    /** the deployment section is headed CI deployment */
    expect(await screen.findByText("CI deployment")).toBeInTheDocument();
    /** N counts only installations with status active. */
    expect(screen.getByText("Active in 1 repo")).toBeInTheDocument();
    /** the Update CI config action is available in the deployment header */
    expect(screen.getByRole("button", { name: "Update CI config" })).toBeInTheDocument();
    /** the Add to CI action is available in the deployment header */
    expect(screen.getByRole("button", { name: "Add to CI" })).toBeInTheDocument();
    const row = within(screen.getByRole("list", { name: "CI deployment" })).getAllByRole("listitem")[0] as HTMLElement;
    /** The row shows badge, status, last run, versions and freshness as text. */
    expect(within(row).getByText("GitHub Actions")).toBeInTheDocument();
    /** the installation row shows its status as text */
    expect(within(row).getByText("Active")).toBeInTheDocument();
    /** the row shows the last run outcome as text */
    expect(within(row).getByText(/Last run: Completed,/)).toBeInTheDocument();
    /** the row shows the agent and workflow versions as text */
    expect(within(row).getByText("Agent v1 · workflow v1")).toBeInTheDocument();
    /** the row shows the freshness of the config as text */
    expect(within(row).getByText("Up to date")).toBeInTheDocument();
    /** A pending installation links its status to the pull request. */
    expect(screen.getByRole("link", { name: "Pending PR" })).toHaveAttribute("href", "https://github.com/acme/api/pull/3");
    /** an installation without runs says so in text */
    expect(screen.getByText("No runs yet")).toBeInTheDocument();
  });

  it("AC-125 and AC-126: Fail CI on is a radiogroup that saves ci_fail_on and reloads the state", async () => {
    const calls = stub(routesFor(ciState(), { "PUT /agents/a1": { body: { ...AGENT, ci_fail_on: "warning" } } }));
    renderCi();
    const group = await screen.findByRole("radiogroup", { name: "Fail CI on" });
    /** The agent's current value is selected and the help text is linked. */
    expect(within(group).getByRole("radio", { name: "Critical" })).toHaveAttribute("aria-checked", "true");
    /** the fail-on help text is shown next to the control */
    expect(screen.getByText(/Exit non-zero when a finding at or above this severity lands/)).toBeInTheDocument();
    within(group).getByRole("radio", { name: "Critical" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    /** changing the radio sends a PUT for the agent */
    await waitFor(() => expect(calls.find((c) => c.method === "PUT" && c.path === "/agents/a1")).toBeDefined());
    /** The change is saved through PUT /agents/:id as ci_fail_on. */
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ ci_fail_on: "warning" });
    const stateReads = () => calls.filter((c) => c.method === "GET" && c.path === "/agents/a1/ci").length;
    /** the CI state is re-read after the save */
    await waitFor(() => expect(stateReads()).toBeGreaterThan(1));
  });

  it("AC-128: a missing secret warns with a link to Actions secrets", async () => {
    stub(routesFor(ciState({ installations: [installation({ openrouter_secret: "not_set" })] })));
    renderCi();
    /** a missing secret is warned about in text */
    expect(await screen.findByText("OPENROUTER_API_KEY is not set in this repository's Actions secrets")).toBeInTheDocument();
    /** the warning links to the repository's Actions secrets page */
    expect(screen.getByRole("link", { name: "Open Actions secrets" })).toHaveAttribute("href", "https://github.com/acme/api/settings/secrets/actions");
  });

  it("AC-130: with no runner every row says Unknown instead of Up to date", async () => {
    stub(routesFor(ciState({ runner_available: false, installations: [installation({ up_to_date: null })] })));
    renderCi();
    /** without a runner the freshness reads Unknown in text */
    expect(await screen.findByText("Unknown — runner not built")).toBeInTheDocument();
    /** the Up to date claim is not made without a runner */
    expect(screen.queryByText("Up to date")).not.toBeInTheDocument();
  });

  it("AC-131: Update on an out-of-date row opens the wizard for that repository", async () => {
    stub(routesFor(ciState({ installations: [installation({ up_to_date: false })] }), { "GET /ci/repo-check": { status: 500 } }));
    renderCi();
    /** an out-of-date installation is labelled Out of date */
    expect(await screen.findByText("Out of date")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Update" }));
    /** The wizard opens with the repository of the row prefilled. */
    expect(await screen.findByLabelText("Target repository")).toHaveValue("acme/api");
  });

  it("AC-132: Update CI config is enabled with out-of-date repos, disabled with a reason otherwise", async () => {
    stub(routesFor(ciState({ installations: [installation({ up_to_date: false }), installation({ id: "i2", repo: "acme/web", up_to_date: false })] })));
    renderCi();
    const enabled = await screen.findByRole("button", { name: "Update CI config" });
    /** Update CI config is enabled when some repository is out of date */
    expect(enabled).not.toHaveAttribute("aria-disabled");
    await userEvent.click(enabled);
    /** The wizard opens in update mode with a choice among the repositories. */
    expect(await screen.findByText("Repository to update")).toBeInTheDocument();
    cleanup();
    vi.unstubAllGlobals();
    stub(routesFor(ciState()));
    renderCi();
    const disabled = await screen.findByRole("button", { name: "Update CI config" });
    /** with everything up to date the action is aria-disabled */
    expect(disabled).toHaveAttribute("aria-disabled", "true");
    /** the disabled action is described by the all-up-to-date reason */
    expect(disabled.getAttribute("aria-describedby")).toBe(screen.getByText("All installations are up to date").id);
  });

  it("AC-133: lists the agent's runs filtered by agent, with a link to CI Runs", async () => {
    const calls = stub(routesFor(ciState()));
    renderCi();
    const link = await screen.findByRole("link", { name: "Open in CI Runs" });
    /** the tab links to the full CI Runs page filtered by this agent */
    expect(link).toHaveAttribute("href", "/ci-runs?agent=a1");
    /** the tab requests the runs list from the API */
    await waitFor(() => expect(calls.some((c) => c.path === "/ci/runs")).toBe(true));
    const query = new URLSearchParams(calls.find((c) => c.path === "/ci/runs")?.search);
    /** The list is filtered to this agent and has no range filter. */
    expect(query.get("agent_id")).toBe("a1");
    /** the list does not restrict the time range */
    expect(query.has("range")).toBe(false);
    /** a run of this agent is listed with its pull request title */
    expect(await screen.findByText("Fix auth", { exact: false })).toBeInTheDocument();
  });

  it("AC-134: shows the note about stopping CI and links the workflow file of each row", async () => {
    stub(routesFor(ciState()));
    renderCi();
    /** the note says that disabling or deleting the agent does not stop CI */
    expect(await screen.findByText(/Disabling or deleting this agent in DevDigest does not stop CI/)).toBeInTheDocument();
    /** each row links to the workflow file in the repository */
    expect(screen.getByRole("link", { name: "Workflow file" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/blob/main/.github/workflows/devdigest-review.yml",
    );
  });
});
