/**
 * Covers: AC-32, AC-33, AC-34, AC-35, AC-36, AC-152.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useExportWizard } from "../../useExportWizard";
import { AGENT, Providers, previewOf, repoCheck, stubFetch } from "../../test-utils";
import { ConfigureStep } from "./ConfigureStep";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * Renders the step with the real wizard hook, already past the Target step.
 * @returns The step.
 */
function Harness() {
  const model = useExportWizard(AGENT, { kind: "update", repos: ["acme/api"] });
  return <ConfigureStep model={model} />;
}

describe("ConfigureStep", () => {
  it("AC-32 AC-33 AC-34 AC-35 AC-152 shows triggers, post-as options and secret states as text", async () => {
    const calls = stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
      "POST /agents/a1/export-ci/preview": { body: previewOf({ openrouter_secret: "unknown" }) },
    });
    render(<Harness />, { wrapper: Providers });
    const user = userEvent.setup();

    /** opened and synchronize are always on, reopened is off by default (AC-32) */
    expect(screen.getByText("opened · always on")).toBeInTheDocument();
    expect(screen.getByText("synchronize · always on")).toBeInTheDocument();
    const reopened = screen.getByRole("checkbox", { name: "reopened" });
    expect(reopened).not.toBeChecked();
    await user.click(reopened);
    expect(reopened).toBeChecked();
    await waitFor(() => expect(calls.filter((c) => c.path.endsWith("/preview")).length).toBe(2));

    const group = screen.getByRole("group", { name: "Post results as" });
    const radios = within(group).getAllByRole("radio");
    /** three options, the first one recommended and selected (AC-33) */
    expect(radios).toHaveLength(3);
    expect(radios[0]).toBeChecked();
    expect(within(group).getByText("recommended")).toBeInTheDocument();
    await user.click(within(group).getByRole("radio", { name: "PR comment" }));
    expect(within(group).getByRole("radio", { name: "PR comment" })).toBeChecked();

    /** the OpenRouter secret is shown as the word "unknown" with a hint (AC-34, AC-35, AC-152) */
    expect(await screen.findByText("unknown")).toBeInTheDocument();
    expect(screen.getByText(/cannot read this repository's secret names/)).toBeInTheDocument();
    /** the GitHub token is auto-provided and ready (AC-34) */
    expect(screen.getByText("Auto-provided by Actions")).toBeInTheDocument();
    expect(screen.getByText("ready")).toBeInTheDocument();
  });

  it("AC-34 AC-152 shows a known secret state as text", async () => {
    stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update", openrouter_secret: "not_set" }) },
      "POST /agents/a1/export-ci/preview": { body: previewOf({ openrouter_secret: "not_set" }) },
    });
    render(<Harness />, { wrapper: Providers });
    /** "not set" is spelled out and no unknown-hint appears (AC-34, AC-152) */
    expect(await screen.findByText("not set")).toBeInTheDocument();
    expect(screen.queryByText(/cannot read this repository's secret names/)).not.toBeInTheDocument();
  });

  it("AC-36 explains blocking merges and copies the check name", async () => {
    stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
      "POST /agents/a1/export-ci/preview": { body: previewOf() },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });

    /** the note shows the current fail-on policy and that rulesets are not configured (AC-36) */
    expect(screen.getByText("Fail CI on: Critical")).toBeInTheDocument();
    expect(screen.getByText("DevDigest does not configure rulesets.")).toBeInTheDocument();
    expect(screen.getByText("devdigest-review")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy" }));
    /** Copy puts the check name on the clipboard and confirms (AC-36) */
    expect(await navigator.clipboard.readText()).toBe("devdigest-review");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });
});
