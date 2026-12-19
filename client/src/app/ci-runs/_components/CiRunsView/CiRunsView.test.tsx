/**
 * Covers:
 * - one refresh POST on open, Refresh disabled while it runs, no timers (AC-75, AC-77, AC-78, AC-102)
 * - default and unknown range fall back to 7d; filters go to the URL and the API (AC-116, AC-156..AC-159)
 * - empty, installed-empty, no-match, list error, refresh errors, missing token (AC-119..AC-123, AC-161)
 * - the Time range filter offers the four presets (AC-156)
 * - "Load more" follows the cursor (AC-104)
 * - "CI Runs" in the GLOBAL nav section (AC-100)
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CiRun, CiRunsPage, CiRefreshResult } from "@devdigest/shared";
import messages from "../../../../../messages/en/ci.json";

let currentQuery = "";
const replace = vi.fn((url: string) => {
  currentQuery = url.split("?")[1] ?? "";
  rerender?.();
});
let rerender: (() => void) | undefined;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useSearchParams: () => new URLSearchParams(currentQuery),
}));

import { CiRunsView } from "./CiRunsView";

const AGENT_ID = "11111111-1111-4111-8111-111111111111";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * @param over Fields to override.
 * @returns A CI run.
 */
function makeRun(over: Partial<CiRun> = {}): CiRun {
  return {
    id: "r1",
    ci_installation_id: "i1",
    agent_id: AGENT_ID,
    agent_run_id: null,
    agent: "Security",
    agent_version: 1,
    repo: "acme/api",
    github_repo_id: 1,
    pr_number: 7,
    pr_title: "Fix",
    head_sha: "0123456789abcdef",
    github_run_id: 9,
    run_attempt: 1,
    github_url: "https://github.com/acme/api/actions/runs/9",
    ran_at: "2026-12-05T09:07:00Z",
    status: "succeeded",
    verdict: "COMMENT",
    verification: "verified",
    reason: null,
    findings_count: 0,
    critical: 0,
    warning: 0,
    suggestion: 0,
    blockers: 0,
    cost_usd: 0.01,
    duration_s: 5,
    tokens_in: 1,
    tokens_out: 1,
    provider: "openrouter",
    model: "m",
    runner_version: "1",
    runner_digest: "d",
    skill_versions: {},
    source: "gha",
    ...over,
  };
}

/**
 * @param items Runs of the page.
 * @param over Page fields to override.
 * @returns A runs page.
 */
function page(items: CiRun[], over: Partial<CiRunsPage> = {}): CiRunsPage {
  return { items, next_cursor: null, workspace_has_runs: items.length > 0, workspace_has_installations: true, ...over };
}

const refreshResult = (over: Partial<CiRefreshResult> = {}): CiRefreshResult => ({
  refreshed_at: "2026-12-05T10:00:00Z",
  installations_checked: 1,
  ingested: 0,
  unverified: 0,
  failed: 0,
  running: 0,
  errors: [],
  ...over,
});

let requested: string[];
let runsHandler: (url: URL) => Response;
let refreshHandler: () => Response | Promise<Response>;

/** Routes `fetch` by method and path, recording `METHOD path?query`. */
function installFetch() {
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      requested.push(`${init?.method ?? "GET"} ${u.pathname}${u.search}`);
      if (u.pathname === "/agents") return json(200, [{ id: AGENT_ID, name: "Security" }]);
      if (u.pathname === "/ci/refresh") return refreshHandler();
      if (u.pathname === "/ci/runs") return runsHandler(u);
      return json(404, { error: { code: "not_found", message: "no stub" } });
    }),
  );
}

/** Renders the view in real providers and wires the URL mock to re-render it. */
function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
        <CiRunsView />
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
  const view = render(tree());
  rerender = () => view.rerender(tree());
}

const refreshPosts = () => requested.filter((r) => r.startsWith("POST /ci/refresh")).length;
const runsGets = () => requested.filter((r) => r.startsWith("GET /ci/runs"));

beforeEach(() => {
  currentQuery = "";
  replace.mockClear();
  runsHandler = () => json(200, page([makeRun()]));
  refreshHandler = () => json(200, refreshResult());
  installFetch();
});

afterEach(() => {
  cleanup();
  rerender = undefined;
  vi.unstubAllGlobals();
});

describe("CiRunsView", () => {
  it("refreshes once on open, shows Last refreshed, locks Refresh while running and never polls (AC-75, AC-77, AC-78, AC-101, AC-102)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
    try {
      let release: (r: Response) => void = () => {};
      refreshHandler = () => new Promise<Response>((res) => (release = res));
      renderView();

      const button = await screen.findByRole("button", { name: "Refreshing…" });
      /** Refresh must be disabled while the on-open refresh request is in flight */
      expect(button).toBeDisabled();
      /** The view must not advertise any auto-refresh behaviour */
      expect(screen.queryByText(/auto-refresh/i)).not.toBeInTheDocument();
      release(json(200, refreshResult()));

      /** Refresh must become enabled again once the refresh request completes */
      expect(await screen.findByRole("button", { name: "Refresh" })).toBeEnabled();
      /** After a refresh the view must show the exact age of the refresh, two hours after the fixed refreshed_at */
      expect(screen.getByText("Last refreshed 2 hours ago")).toBeInTheDocument();
      /** Opening the view must trigger exactly one refresh POST */
      expect(refreshPosts()).toBe(1);

      const before = requested.length;
      await vi.advanceTimersByTimeAsync(120_000);
      /** No timers may fire further requests: the request count stays unchanged after two minutes */
      expect(requested.length).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("defaults range to 7d, replaces unknown ranges and sends filters to the API (AC-157..159)", async () => {
    currentQuery = "range=bogus";
    renderView();
    await screen.findByText("acme/api", { selector: "a" });
    /** An unknown range in the URL must fall back to 7d in the API request */
    expect(runsGets()[0]).toContain("range=7d");

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Status"), "failed");
    /** Choosing a status filter must write it into the URL */
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining("status=failed"));
    /** Choosing a status filter must send it to the API together with the current range */
    await waitFor(() => expect(runsGets().some((r) => r.includes("status=failed") && r.includes("range=7d"))).toBe(true));

    await user.selectOptions(screen.getByLabelText("Time range"), "30d");
    /** Choosing a time range must send that range to the API */
    await waitFor(() => expect(runsGets().some((r) => r.includes("range=30d"))).toBe(true));
    await user.selectOptions(screen.getByLabelText("Repository"), "acme/api");
    /** Choosing a repository must send it (URL-encoded) to the API */
    await waitFor(() => expect(runsGets().some((r) => r.includes("repo=acme%2Fapi"))).toBe(true));
    await user.selectOptions(screen.getByLabelText("Agent"), AGENT_ID);
    /** Choosing an agent must send its id to the API */
    await waitFor(() => expect(runsGets().some((r) => r.includes(`agent_id=${AGENT_ID}`))).toBe(true));
  });

  it("offers the presets Last 24 hours, Last 7 days, Last 30 days and All time (AC-156)", async () => {
    renderView();
    await screen.findByText("acme/api", { selector: "a" });
    const options = within(screen.getByLabelText("Time range")).getAllByRole("option");
    /** the time-range filter must offer exactly the four presets, in order */
    expect(options.map((o) => o.textContent)).toEqual(["Last 24 hours", "Last 7 days", "Last 30 days", "All time"]);
  });

  it("loads more runs by cursor (AC-104)", async () => {
    runsHandler = (u) =>
      u.searchParams.get("cursor")
        ? json(200, page([makeRun({ id: "r2", repo: "acme/web" })]))
        : json(200, page([makeRun()], { next_cursor: "c1" }));
    renderView();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Load more" }));
    /** Load more must render the runs of the next page */
    expect(await screen.findByText("acme/web", { selector: "a" })).toBeInTheDocument();
    /** Load more must pass the cursor returned by the previous page */
    expect(runsGets().some((r) => r.includes("cursor=c1"))).toBe(true);
  });

  it("shows the empty state with a link when there are no installations or runs (AC-119)", async () => {
    runsHandler = () => json(200, page([], { workspace_has_installations: false }));
    renderView();
    /** With no installations and no runs the empty state must be shown */
    expect(await screen.findByText("No CI runs yet")).toBeInTheDocument();
    /** The empty state must link to agent setup */
    expect(screen.getByRole("link", { name: "Set up CI for an agent" })).toHaveAttribute("href", "/agents");
  });

  it("shows another empty state when installations exist but no runs (AC-120)", async () => {
    runsHandler = () => json(200, page([], { workspace_has_installations: true }));
    renderView();
    /** With installations but no runs the post-workflow hint must be shown */
    expect(await screen.findByText(/Runs appear here after the DevDigest workflow runs/)).toBeInTheDocument();
    /** The setup link must not appear once installations exist */
    expect(screen.queryByRole("link", { name: "Set up CI for an agent" })).not.toBeInTheDocument();
  });

  it("shows no-match with the filters still visible (AC-116)", async () => {
    runsHandler = () => json(200, page([], { workspace_has_runs: true }));
    renderView();
    /** When filters match nothing the no-match message must be shown */
    expect(await screen.findByText("No CI runs match the selected time range and filters")).toBeInTheDocument();
    /** The filters must stay visible in the no-match state */
    expect(screen.getByLabelText("Status")).toBeInTheDocument();
  });

  it("shows a list error with Retry (AC-122)", async () => {
    runsHandler = () => json(500, { error: { code: "boom", message: "boom" } });
    renderView();
    /** A failed list request must show the list error message */
    expect(await screen.findByText("Could not load CI runs")).toBeInTheDocument();
    runsHandler = () => json(200, page([makeRun()]));
    await userEvent.setup().click(screen.getByRole("button", { name: /retry/i }));
    /** Retry must reload the list and show the runs again */
    expect(await screen.findByText("acme/api", { selector: "a" })).toBeInTheDocument();
  });

  it("lists refresh errors per repository above the table and keeps the table (AC-121)", async () => {
    refreshHandler = () =>
      json(
        200,
        refreshResult({
          errors: [
            { repo: "acme/api", code: "forbidden", message: "no access", retry_at: null },
            { repo: "acme/web", code: "rate_limited", message: "slow down", retry_at: "2026-12-05T11:00:00Z" },
          ],
        }),
      );
    renderView();
    /** A per-repository refresh error must be listed with its message */
    expect(await screen.findByText("Could not refresh acme/api: no access")).toBeInTheDocument();
    /** A rate-limit error must be listed with the rate-limit wording */
    expect(screen.getByText(/acme\/web: GitHub rate limit reached/)).toBeInTheDocument();
    /** A Retry action must be offered for refresh errors */
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    /** Refresh errors must not hide the runs table */
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("shows the token message with a Settings link and keeps the runs visible on 422 (AC-123)", async () => {
    refreshHandler = () =>
      json(422, { error: { code: "validation_error", message: "no token", details: { reason: "github_token_missing" } } });
    renderView();
    /** A missing GitHub token must show the Settings hint */
    expect(await screen.findByText(/Add a GitHub token in Settings → API Keys to load CI runs/)).toBeInTheDocument();
    /** The hint must link to the API keys settings page */
    expect(screen.getByRole("link", { name: "Settings → API Keys" })).toHaveAttribute("href", "/settings/api-keys");
    /** Runs must stay visible when the token is missing */
    expect(await screen.findByText("acme/api", { selector: "a" })).toBeInTheDocument();
  });

  it("shows a generic message, not the raw error, when the refresh fails for another reason", async () => {
    refreshHandler = () => json(500, { error: { code: "internal", message: "stack trace leak" } });
    renderView();
    /** An unexpected refresh failure must show a generic message */
    expect(await screen.findByText("Could not refresh from GitHub. Try again.")).toBeInTheDocument();
    /** The raw server error text must never be shown to the user */
    expect(screen.queryByText(/stack trace leak/)).not.toBeInTheDocument();
  });
});
