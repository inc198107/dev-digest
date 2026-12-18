import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import messages from "../../../../messages/en/ci.json";
import { CiRunsTable } from "./CiRunsTable";

afterEach(cleanup);

const RAN_AT = new Date(2026, 11, 5, 9, 7, 0);

function makeRun(over: Partial<CiRun> = {}): CiRun {
  return {
    id: "r1",
    ci_installation_id: "i1",
    agent_id: "a1",
    agent_run_id: null,
    agent: "Security Reviewer",
    agent_version: 3,
    repo: "acme/api",
    github_repo_id: 1,
    pr_number: 42,
    pr_title: "Fix the very long title of the payment retry logic that goes on and on",
    head_sha: "0123456789abcdef",
    github_run_id: 99,
    run_attempt: 1,
    github_url: "https://github.com/acme/api/actions/runs/99",
    ran_at: RAN_AT.toISOString(),
    status: "succeeded",
    verdict: "REQUEST_CHANGES",
    verification: "verified",
    reason: null,
    findings_count: 3,
    critical: 2,
    warning: 1,
    suggestion: 0,
    blockers: 1,
    cost_usd: 0.0123,
    duration_s: 12.34,
    tokens_in: 100,
    tokens_out: 50,
    provider: "openrouter",
    model: "m",
    runner_version: "1.0.0",
    runner_digest: "sha256:abc",
    skill_versions: { sec: 2 },
    source: "gha",
    ...over,
  };
}

function renderTable(runs: CiRun[], props: Partial<React.ComponentProps<typeof CiRunsTable>> = {}) {
  const onOpen = vi.fn();
  const onLoadMore = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
      <CiRunsTable
        runs={runs}
        loading={false}
        hasMore={false}
        loadingMore={false}
        onLoadMore={onLoadMore}
        onOpen={onOpen}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { onOpen, onLoadMore };
}

describe("CiRunsTable", () => {
  it("renders 11 columns and a fully populated row (AC-103, 105-112, 115)", () => {
    renderTable([makeRun()]);

    /** Behavioural contract: columns are in AC-103 order and each cell shows its formatted value. */
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual([
      "Time", "Repository", "Pull request", "Commit", "Agent", "Verdict", "Findings", "Cost", "Duration", "Status", "Job",
    ]);
    expect(screen.getByText("2026-12-05 09:07")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "acme/api" })).toHaveAttribute("href", "https://github.com/acme/api");
    expect(screen.getByRole("link", { name: "0123456" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/commit/0123456789abcdef",
    );
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("Changes requested")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "2 critical, 1 warning, 0 suggestion" })).toBeInTheDocument();
    expect(screen.getByText("$0.012")).toBeInTheDocument();
    expect(screen.getByText("12.3s")).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    const job = screen.getByRole("link", { name: "Job" });
    expect(job).toHaveAttribute("target", "_blank");
    expect(job).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("keeps the pull request on one line with a full-title tooltip and name (AC-107)", () => {
    const run = makeRun();
    renderTable([run]);

    /** Behavioural contract: link is display:block, title and accessible name are the full title. */
    const full = `#42 ${run.pr_title}`;
    const link = screen.getByRole("link", { name: full });
    expect(link).toHaveAttribute("title", full);
    expect(link).toHaveAttribute("href", "https://github.com/acme/api/pull/42");
    expect(link).toHaveStyle({ display: "block", whiteSpace: "nowrap", textOverflow: "ellipsis" });
  });

  it("shows dashes, deleted agent and status reasons (AC-108, 109, 110, 111, 114)", () => {
    renderTable([
      makeRun({
        id: "r2",
        head_sha: null,
        agent_id: null,
        agent: "Old Agent",
        verdict: null,
        findings_count: 0,
        critical: 0,
        warning: 0,
        suggestion: 0,
        cost_usd: null,
        duration_s: null,
        status: "failed",
        reason: "Result file expired (kept 30 days)",
        github_url: null,
      }),
      makeRun({ id: "r3", verification: "unverified", reason: "Invalid result file" }),
    ]);

    /** Behavioural contract: missing values render the dash; Failed/Unverified show their reason. */
    const [, failedRow] = screen.getAllByRole("row");
    expect(within(failedRow as HTMLElement).getByText("Old Agent (deleted)")).toBeInTheDocument();
    expect(within(failedRow as HTMLElement).getAllByText("—").length).toBeGreaterThanOrEqual(5);
    expect(within(failedRow as HTMLElement).queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Result file expired (kept 30 days)")).toBeInTheDocument();
    expect(screen.getByText("Unverified")).toBeInTheDocument();
    expect(screen.getByText("Invalid result file")).toBeInTheDocument();
  });

  it("opens details on button click, Enter and row click (AC-117)", async () => {
    const user = userEvent.setup();
    const run = makeRun();
    const { onOpen } = renderTable([run]);

    /** Behavioural contract: keyboard and mouse both activate; link clicks do not. */
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(run);
    await user.click(screen.getByText("Security Reviewer"));
    expect(onOpen).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole("link", { name: "acme/api" }));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("shows skeleton rows while loading (AC-118) and Load more (AC-104)", async () => {
    const user = userEvent.setup();
    renderTable([], { loading: true });

    /** Behavioural contract: skeleton rows replace data rows and no Load more shows while loading. */
    expect(screen.getAllByTestId("ci-run-skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    cleanup();

    const { onLoadMore } = renderTable([makeRun()], { hasMore: true });
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
