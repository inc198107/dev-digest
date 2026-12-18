/**
 * Covers: AC-3, AC-6, AC-7, AC-8, AC-16, AC-37, AC-38, AC-148, AC-149, AC-151, AC-153.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExportWizard } from "./ExportWizard";
import { AGENT, Providers, apiError, previewOf, repoCheck, stubFetch } from "./test-utils";
import type { WizardModel } from "./useExportWizard";

vi.mock("./_components/PreviewStep", () => ({
  PreviewStep: ({ model }: { model: WizardModel }) => (
    <textarea
      aria-label="Workflow editor"
      value={model.workflowDraft ?? model.preview.data?.generated_workflow ?? ""}
      onChange={(e) => model.setWorkflowDraft(e.target.value)}
    />
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * Opens the wizard from a button, as the CI tab does.
 * @param props.onClosed Called after the wizard asked to close.
 * @returns The opener and the wizard.
 */
function Harness({ onClosed }: { onClosed?: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Add to CI</button>
      <ExportWizard
        agent={AGENT}
        open={open}
        mode={{ kind: "new" }}
        onClose={() => {
          setOpen(false);
          onClosed?.();
        }}
      />
    </>
  );
}

const OK_ROUTES = {
  "GET /ci/repo-check": { body: repoCheck() },
  "POST /agents/a1/export-ci/preview": { body: previewOf() },
};

/**
 * Confirms a repository and moves to the next step.
 * @param user The user-event instance.
 * @param repo Repository text.
 */
async function pickRepoAndContinue(user: ReturnType<typeof userEvent.setup>, repo: string) {
  await user.type(screen.getByRole("textbox", { name: "Target repository" }), `${repo}{Enter}`);
  await screen.findByText("main");
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

describe("ExportWizard", () => {
  it("AC-3 AC-6 AC-7 AC-8 AC-148 opens on an empty Target step, keeps focus inside and returns it to the opener", async () => {
    stubFetch(OK_ROUTES);
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });
    const opener = screen.getByRole("button", { name: "Add to CI" });
    await user.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Export to CI" });
    /** the modal is titled, names the agent and lists four steps with the first current (AC-6) */
    expect(within(dialog).getByText("Run Security Reviewer automatically on pull requests")).toBeInTheDocument();
    const steps = within(dialog).getAllByRole("listitem").filter((li) => !li.hasAttribute("aria-hidden"));
    expect(steps.map((li) => li.textContent)).toEqual(["1Target", "2Preview", "3Configure", "4Install"]);
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    /** GitHub Actions is the only target and the repository field is empty (AC-3, AC-7, AC-8) */
    expect(within(dialog).getByText("GitHub Actions")).toBeInTheDocument();
    const field = within(dialog).getByRole("textbox", { name: "Target repository" });
    expect(field).toHaveValue("");
    /** focus lands on the first control of the step (AC-148) */
    expect(field).toHaveFocus();

    for (let i = 0; i < 6; i += 1) await user.tab();
    /** Tab never leaves the dialog (AC-148) */
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard("{Escape}");
    /** after closing, focus is back on the button that opened the wizard (AC-148) */
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("AC-16 AC-151 keeps Continue blocked with a visible reason until the repository is usable", async () => {
    stubFetch({ "GET /ci/repo-check": apiError(404, "not_found", "nope", "repo_not_found") });
    const user = userEvent.setup();
    render(<Harness />, { wrapper: Providers });
    await user.click(screen.getByRole("button", { name: "Add to CI" }));

    const next = screen.getByRole("button", { name: "Continue" });
    /** an empty field blocks Continue with an accessible reason (AC-16, AC-151) */
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).toHaveAccessibleDescription("Fix the repository problems above to continue");

    await user.type(screen.getByRole("textbox", { name: "Target repository" }), "acme/gone{Enter}");
    await screen.findByText("Repository not found or not accessible with your GitHub token");
    await user.click(next);
    /** a click on the blocked button stays on the Target step (AC-16) */
    expect(screen.getByRole("textbox", { name: "Target repository" })).toBeInTheDocument();
  });

  it("AC-149 AC-153 AC-37 AC-38 confirms before losing edits on close and on an option change", async () => {
    stubFetch(OK_ROUTES);
    const onClosed = vi.fn();
    const user = userEvent.setup();
    render(<Harness onClosed={onClosed} />, { wrapper: Providers });
    await user.click(screen.getByRole("button", { name: "Add to CI" }));
    await pickRepoAndContinue(user, "acme/api");

    const editor = await screen.findByRole("textbox", { name: "Workflow editor" });
    await user.type(editor, " edited");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.click(screen.getByRole("checkbox", { name: "reopened" }));

    const regenerate = await screen.findByRole("dialog", { name: "Regenerate the workflow and lose your edits?" });
    /** the confirmation explains that manual edits are discarded */
    expect(within(regenerate).getByText("Regenerating the workflow discards your manual edits to it.")).toBeInTheDocument();
    /** an option change with edits asks first (AC-37, AC-38) */
    expect(regenerate).toBeInTheDocument();
    await user.click(within(regenerate).getByRole("button", { name: "Cancel" }));
    /** cancel keeps the old option (AC-153) */
    expect(screen.getByRole("checkbox", { name: "reopened" })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Back" }));
    /** and keeps the draft (AC-153) */
    expect(screen.getByRole("textbox", { name: "Workflow editor" })).toHaveValue("name: generated edited");

    await user.keyboard("{Escape}");
    const discard = await screen.findByRole("dialog", { name: "Discard your workflow edits?" });
    /** closing with edits shows a confirmation instead of closing (AC-149) */
    expect(onClosed).not.toHaveBeenCalled();
    await user.click(within(discard).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("dialog", { name: "Discard your workflow edits?" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Discard and close" }));
    /** confirming the discard closes the wizard (AC-149) */
    expect(onClosed).toHaveBeenCalledTimes(1);
  });
});
