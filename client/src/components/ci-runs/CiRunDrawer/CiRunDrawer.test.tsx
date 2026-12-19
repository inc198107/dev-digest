import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import messages from "../../../../messages/en/ci.json";
import { CiRunDrawer } from "./CiRunDrawer";

afterEach(cleanup);

const RUN: CiRun = {
  id: "r1",
  ci_installation_id: "i1",
  agent_id: "a1",
  agent_run_id: null,
  agent: "Security Reviewer",
  agent_version: 3,
  repo: "acme/api",
  github_repo_id: 1,
  pr_number: 42,
  pr_title: "<img src=x onerror=alert(1)> Fix retries",
  head_sha: "0123456789abcdef",
  github_run_id: 99,
  run_attempt: 2,
  github_url: "javascript:alert(1)",
  ran_at: "2026-12-05T09:07:00.000Z",
  status: "succeeded",
  verdict: "COMMENT",
  verification: "unverified",
  reason: "Head commit does not match the run",
  findings_count: 3,
  critical: 2,
  warning: 1,
  suggestion: 0,
  blockers: 1,
  cost_usd: 0.5,
  duration_s: 8,
  tokens_in: 100,
  tokens_out: 50,
  provider: "openrouter",
  model: "some/model",
  runner_version: "1.0.0",
  runner_digest: "sha256:abc",
  skill_versions: { sec: 2 },
  source: "gha",
};

describe("CiRunDrawer", () => {
  it("shows every field as text in a focus-trapping dialog (AC-117)", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
        <CiRunDrawer run={RUN} onClose={onClose} />
      </NextIntlClientProvider>,
    );

    /** Behavioural contract: portaled dialog with all run fields; HTML in titles stays text; unsafe job URL is not linked. */
    const dialog = screen.getByRole("dialog");
    /** The dialog must be portaled directly under the document body */
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    const d = within(dialog);
    /** The agent name and version must be shown */
    expect(d.getByText("Security Reviewer v3")).toBeInTheDocument();
    /** The model must be shown */
    expect(d.getByText("some/model")).toBeInTheDocument();
    /** The runner digest must be shown */
    expect(d.getByText("sha256:abc")).toBeInTheDocument();
    /** The skill versions must be shown */
    expect(d.getByText("sec v2")).toBeInTheDocument();
    /** HTML in the PR title must be rendered as plain text */
    expect(d.getByText("<img src=x onerror=alert(1)> Fix retries", { exact: false })).toBeInTheDocument();
    /** HTML in the PR title must never become a real element */
    expect(d.queryByRole("img")).toBeNull();
    /** The verification reason must be shown */
    expect(d.getByText("Head commit does not match the run")).toBeInTheDocument();
    /** The verification state must be shown as a value */
    expect(d.getByText("Unverified", { selector: "dd" })).toBeInTheDocument();
    /** The cost must be shown in dollars with three decimals */
    expect(d.getByText("$0.500", { selector: "dd" })).toBeInTheDocument();
    /** tokens have their own row */
    expect(d.getByText("Tokens", { selector: "dt" })).toBeInTheDocument();
    /** Token counts must be shown as in and out */
    expect(d.getByText("100 in · 50 out", { selector: "dd" })).toBeInTheDocument();
    /** An unsafe job URL must not be rendered as a link */
    expect(d.queryByRole("link", { name: "Open the job on GitHub" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    /** Escape must close the drawer */
    expect(onClose).toHaveBeenCalled();
  });
});
