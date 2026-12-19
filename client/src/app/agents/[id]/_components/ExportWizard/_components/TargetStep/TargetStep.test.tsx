/**
 * Covers: AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-132, AC-145.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useExportWizard, type ExportWizardMode } from "../../useExportWizard";
import { AGENT, Providers, apiError, repoCheck, stubFetch } from "../../test-utils";
import { TargetStep } from "./TargetStep";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * Renders the step with the real wizard hook.
 * @param props.mode How the wizard is opened.
 * @returns The step.
 */
function Harness({ mode }: { mode: ExportWizardMode }) {
  const model = useExportWizard(AGENT, mode);
  return <TargetStep model={model} />;
}

/**
 * Types a repository and confirms it with Enter.
 * @param user The user-event instance of the test.
 * @param text The repository text.
 */
async function enter(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole("textbox", { name: "Target repository" }), `${text}{Enter}`);
}

describe("TargetStep", () => {
  it("AC-7 AC-8 AC-9 AC-10 shows only GitHub Actions, rejects a bad format without a request and shows branch and visibility", async () => {
    const calls = stubFetch({ "GET /ci/repo-check": { body: repoCheck() } });
    const user = userEvent.setup();
    render(<Harness mode={{ kind: "new" }} />, { wrapper: Providers });

    /** the only target is GitHub Actions (AC-7) */
    expect(screen.getByText("GitHub Actions")).toBeInTheDocument();
    /** the target explains which events it runs on */
    expect(screen.getByText("Runs on pull_request events")).toBeInTheDocument();
    /** the repository field has the visible label "Target repository" (AC-8) */
    expect(screen.getByLabelText("Target repository")).toHaveValue("");

    await enter(user, "nope");
    /** a bad format shows an inline error and sends no request (AC-9) */
    expect(screen.getByRole("alert")).toHaveTextContent("Use owner/name");
    /** no repository check request is sent for a bad format */
    expect(calls).toHaveLength(0);

    await user.clear(screen.getByLabelText("Target repository"));
    await enter(user, "acme/api");
    /** a valid repository shows its default branch and visibility (AC-10) */
    expect(await screen.findByText("main")).toBeInTheDocument();
    /** the repository visibility is shown in text */
    expect(screen.getByText("private")).toBeInTheDocument();
  });

  it("AC-11 AC-12 AC-137 links to API keys without a token and reports an unknown repository", async () => {
    stubFetch({
      "GET /ci/repo-check": (call) =>
        call.search.includes("missing%2Frepo")
          ? apiError(404, "not_found", "Repository not found", "repo_not_found")
          : apiError(422, "validation_error", "GitHub token is not configured", "github_token_missing"),
    });
    const user = userEvent.setup();
    render(<Harness mode={{ kind: "new" }} />, { wrapper: Providers });
    await enter(user, "acme/api");

    const link = await screen.findByRole("link", { name: "Add a GitHub token in Settings → API Keys" });
    /** the missing-token message links to the API keys settings (AC-11) */
    expect(link).toHaveAttribute("href", "/settings/api-keys");

    await user.clear(screen.getByLabelText("Target repository"));
    await enter(user, "missing/repo");
    /** an unknown or inaccessible repository gets its own message (AC-12) */
    expect(await screen.findByText("Repository not found or not accessible with your GitHub token")).toBeInTheDocument();
  });

  it("AC-13 AC-14 AC-15 explains a token that cannot push, another installed agent and update mode", async () => {
    const answers = {
      "acme/nopush": repoCheck({ mode: "blocked", blocked_reason: "no_push", repo: { ...repoCheck().repo, can_push: false } }),
      "acme/taken": repoCheck({ mode: "blocked", blocked_reason: "other_agent_installed", installed_agent: { agent_id: "b2", agent_name: "Style Bot" } }),
      "acme/mine": repoCheck({ mode: "update" }),
    } as const;
    stubFetch({
      "GET /ci/repo-check": (call) => ({ body: answers[new URLSearchParams(call.search).get("repo") as keyof typeof answers] }),
    });
    const user = userEvent.setup();
    render(<Harness mode={{ kind: "new" }} />, { wrapper: Providers });

    await enter(user, "acme/nopush");
    /** a token without push access is named in the message (AC-13) */
    expect(await screen.findByText("Your GitHub token cannot push to acme/nopush")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Target repository"));
    await enter(user, "acme/taken");
    /** another installed agent is named and linked to its CI tab (AC-14) */
    expect(await screen.findByText("acme/taken already runs Style Bot")).toBeInTheDocument();
    /** the other agent's CI tab link points to that agent */
    expect(screen.getByRole("link", { name: "Open its CI tab" })).toHaveAttribute("href", "/agents/b2?tab=ci");

    await user.clear(screen.getByLabelText("Target repository"));
    await enter(user, "acme/mine");
    /** an installation of this agent switches to update mode (AC-15) */
    expect(await screen.findByText("This agent already runs in acme/mine; installing updates its CI config.")).toBeInTheDocument();
  });

  it("AC-132 AC-145 picks one of several outdated repositories and offers Retry after a 5xx", async () => {
    let attempts = 0;
    stubFetch({
      "GET /ci/repo-check": () => {
        attempts += 1;
        return attempts === 1 ? apiError(502, "external_service_error", "GitHub is down") : { body: repoCheck({ mode: "update" }) };
      },
    });
    render(<Harness mode={{ kind: "update", repos: ["acme/api", "acme/web"] }} />, { wrapper: Providers });
    const user = userEvent.setup();

    /** with several outdated repositories the field starts empty and the list offers each one (AC-132) */
    expect(screen.getByLabelText("Target repository")).toHaveValue("");
    await user.click(screen.getByRole("radio", { name: "acme/web" }));
    /** choosing a repository from the list fills the field */
    expect(screen.getByLabelText("Target repository")).toHaveValue("acme/web");

    /** a 5xx from the check is shown inline with the GitHub message */
    expect(await screen.findByText("Could not check the repository: GitHub is down")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** Retry repeats the check and a success replaces the error (AC-145) */
    await waitFor(() => expect(screen.getByText(/installing updates its CI config/)).toBeInTheDocument());
  });
});
