/**
 * Covers: AC-17, AC-19, AC-23, AC-24, AC-25, AC-27, AC-29, AC-30, AC-31, AC-163.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CiPreviewFile } from "@devdigest/shared";
import { useExportWizard } from "../../useExportWizard";
import { AGENT, Providers, previewOf, repoCheck, stubFetch } from "../../test-utils";
import { PreviewStep } from "./PreviewStep";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FILES: CiPreviewFile[] = [
  { path: ".devdigest/agents/sec.yaml", kind: "manifest", contents: "name: Sec", editable: false, size_bytes: 9, sha256: "aa" },
  { path: ".github/workflows/devdigest-review.yml", kind: "workflow", contents: "name: generated", editable: true, size_bytes: 15, sha256: "bb" },
  { path: ".devdigest/runner/index.js", kind: "runner", contents: null, editable: false, size_bytes: 2048, sha256: "deadbeef" },
];

/**
 * Renders the step with the real wizard hook.
 * @returns The step.
 */
function Harness() {
  const model = useExportWizard(AGENT, { kind: "update", repos: ["acme/api"] });
  return <PreviewStep model={model} />;
}

describe("PreviewStep", () => {
  it("AC-17 AC-19 AC-23 AC-25 AC-31 lists files in order, selects the workflow and hides runner contents", async () => {
    stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
      "POST /agents/a1/export-ci/preview": {
        body: previewOf({ files: FILES, repo: { ...repoCheck().repo, private: false } }),
      },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });

    const list = await screen.findByRole("list");
    /** files appear in the order of the response (AC-17) */
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(FILES.map((f) => f.path));
    /** the workflow is selected and editable when the step opens (AC-19) */
    expect(screen.getByRole("button", { name: FILES[1]!.path })).toHaveAttribute("aria-pressed", "true");
    /** the generated workflow is loaded into the editor */
    expect(screen.getByRole("textbox", { name: "Workflow editor" })).toHaveValue("name: generated");
    /** non-workflow files are labelled read-only */
    expect(within(list).getAllByText("read-only")).toHaveLength(2);
    /** the workflow file is labelled editable */
    expect(within(list).getByText("editable")).toBeInTheDocument();
    /** runner files show size and SHA-256 and no content (AC-23) */
    expect(screen.getByText("2.0 KB · SHA-256 deadbeef")).toBeInTheDocument();
    /** a public repository gets a warning (AC-31) */
    expect(screen.getByText(/acme\/api is public/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: FILES[0]!.path }));
    /** another file is shown read-only, never editable (AC-25) */
    expect(screen.getByLabelText(FILES[0]!.path).tagName).toBe("PRE");
    /** a read-only file offers no textbox */
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: FILES[2]!.path }));
    /** runner file contents are never shown */
    expect(screen.queryByLabelText(FILES[2]!.path)).not.toBeInTheDocument();
  });

  it("AC-24 says the runner is not built", async () => {
    stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
      "POST /agents/a1/export-ci/preview": { body: previewOf({ files: FILES, runner: { available: false, digest: null } }) },
    });
    render(<Harness />, { wrapper: Providers });
    /** the build command is spelled out (AC-24) */
    expect(await screen.findByText("Runner not built — run `cd agent-runner && pnpm build`")).toBeInTheDocument();
  });

  it("AC-27 AC-29 AC-30 shows violations, resets the edit and shows the line diff", async () => {
    stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
      "POST /agents/a1/export-ci/preview": {
        body: previewOf({
          files: FILES,
          violations: [{ rule: "pull_request_target", line: 3, message: "pull_request_target is not allowed" }],
        }),
      },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });

    const editor = await screen.findByRole("textbox", { name: "Workflow editor" });
    /** problems appear under the editor as "Line N: …" (AC-27) */
    expect(await screen.findByText("Line 3: pull_request_target is not allowed")).toBeInTheDocument();
    /** without edits there is nothing to diff */
    expect(screen.queryByRole("button", { name: "Show changes" })).not.toBeInTheDocument();

    await user.type(editor, " edited");
    /** typing updates the editor value */
    expect(editor).toHaveValue("name: generated edited");
    await user.click(screen.getByRole("button", { name: "Show changes" }));
    /** the diff marks removed and added lines with text (AC-30) */
    expect(screen.getByText("- removed")).toBeInTheDocument();
    /** added lines are marked with a plus in text */
    expect(screen.getByText("+ added")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Hide changes" }));

    await user.click(screen.getByRole("button", { name: "Reset to generated" }));
    /** reset brings back the generated workflow and hides the diff controls (AC-29) */
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Workflow editor" })).toHaveValue("name: generated"));
    /** after reset the diff controls are gone */
    expect(screen.queryByRole("button", { name: /changes/ })).not.toBeInTheDocument();
  });

  it("AC-163 warns when the workflow is longer than 20,000 characters", async () => {
    stubFetch({
      "GET /ci/repo-check": { body: repoCheck({ mode: "update" }) },
      "POST /agents/a1/export-ci/preview": { body: previewOf({ files: FILES }) },
    });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });
    const editor = await screen.findByRole("textbox", { name: "Workflow editor" });
    await user.click(editor);
    await user.paste("x".repeat(20001));
    /** the message sits under the editor and is linked to it (AC-163) */
    expect(await screen.findByText("The workflow is longer than 20,000 characters")).toBeInTheDocument();
    /** the length warning is the accessible description of the editor */
    expect(editor).toHaveAccessibleDescription("The workflow is longer than 20,000 characters");
  });
});
