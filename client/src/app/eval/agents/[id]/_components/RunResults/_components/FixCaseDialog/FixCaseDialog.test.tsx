/**
 * Covers:
 * - near-miss and wrong-issue fixes propose terms or a category and save to the case (AC-105, AC-106)
 * - a save 422 shows inline (AC-141)
 * - Skip, Escape and close send no PUT, the dialog traps focus (AC-107, AC-146)
 * - focus returns to the opener when the dialog closes on Escape (AC-146)
 * - a changed case shows only the notice (AC-108)
 */
import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EvalPair } from "@devdigest/shared";
import { FixCaseDialog } from "./FixCaseDialog";
import { installFetch, json, makeCase, makeResult, renderWithProviders, stub } from "../../test-helpers";

const LIVE = "GET /eval-cases/c1";
const SAVE = "PUT /eval-cases/c1";

/**
 * @param pair The pair, with its verdict.
 * @param result Overrides of the case result.
 * @returns The close spy.
 */
function open(pair: EvalPair, result = makeResult()) {
  const onClose = vi.fn();
  renderWithProviders(<FixCaseDialog result={result} pair={pair} verdict={pair.verdict ?? "wrong_issue"} onClose={onClose} />);
  return onClose;
}

const wrong: EvalPair = { kind: "match", expectation_index: 0, finding_index: 0, verdict: "wrong_issue" };
const correct: EvalPair = { kind: "near_miss", expectation_index: 0, finding_index: 0, verdict: "actually_correct" };

beforeEach(installFetch);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FixCaseDialog", () => {
  it("SPEC-05 AC-105, AC-106, AC-141: a near-miss with another category proposes the finding's category and saves the case with its name and notes", async () => {
    const user = userEvent.setup();
    stub.handlers[LIVE] = () => json(200, makeCase({ expected_output: [{ file: "src/a.ts", start_line: 10, end_line: 12, category: "style", must_mention: [] }] }));
    stub.handlers[SAVE] = () => json(422, { error: { code: "validation_error", message: "end_line must be >= start_line" } });
    const onClose = open(correct);

    /** A near-miss in another category proposes changing the expected category to the finding's (AC-105) */
    expect(await screen.findByText("Set the expected category to bug")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save to case" }));

    /** A rejected save is shown inline in an alert with the server message (AC-141) */
    expect(await screen.findByRole("alert")).toHaveTextContent("end_line must be >= start_line");
    /** Saving sends the live case's name and notes with the corrected category, so nothing else is lost (AC-106) */
    expect(stub.calls.find((c) => c.key === SAVE)?.body).toEqual({
      name: "Null check case",
      notes: "keep me",
      expected_output: [{ file: "src/a.ts", start_line: 10, end_line: 12, category: "bug", must_mention: [] }],
    });
    /** A failed save keeps the dialog open so the user can correct and retry (AC-141) */
    expect(onClose).not.toHaveBeenCalled();
  });

  it("SPEC-05 AC-105, AC-106: a near-miss in the same category offers the finding's code spans as terms and closes after saving", async () => {
    const user = userEvent.setup();
    stub.handlers[LIVE] = () => json(200, makeCase());
    stub.handlers[SAVE] = () => json(200, makeCase());
    const onClose = open(correct);

    /** A near-miss in the same category proposes adding a must-mention term (AC-105) */
    expect(await screen.findByText("Add a must-mention term")).toBeInTheDocument();
    /** Save stays disabled until a term is chosen, so an empty fix cannot be saved (AC-106) */
    expect(screen.getByRole("button", { name: "Save to case" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "user" }));
    /** Picking a code span copies it into the editable Term field (AC-105) */
    expect(screen.getByRole("textbox", { name: "Term" })).toHaveValue("user");
    await user.click(screen.getByRole("button", { name: "Save to case" }));

    /** A successful save closes the dialog (AC-106) */
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    /** The saved expectation keeps its fields and gains the chosen term (AC-106) */
    expect((stub.calls.find((c) => c.key === SAVE)?.body as { expected_output: unknown }).expected_output).toEqual([
      { file: "src/a.ts", start_line: 10, end_line: 12, category: "bug", must_mention: ["null", "user"], title: "Missing null check" },
    ]);
  });

  it("SPEC-05 AC-105, AC-106: a wrong issue offers a typed term or another category", async () => {
    const user = userEvent.setup();
    stub.handlers[LIVE] = () => json(200, makeCase());
    stub.handlers[SAVE] = () => json(200, makeCase());
    open(wrong);

    await user.type(await screen.findByRole("textbox", { name: "Term" }), "  guard ");
    await user.click(screen.getByRole("radio", { name: "Change the expected category" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Category" }), "security");
    await user.click(screen.getByRole("button", { name: "Save to case" }));

    /** Saving sends a PUT to the case (AC-106) */
    await waitFor(() => expect(stub.calls.some((c) => c.key === SAVE)).toBe(true));
    /** The chosen alternative category is what gets saved (AC-105, AC-106) */
    expect((stub.calls.find((c) => c.key === SAVE)?.body as { expected_output: { category: string }[] }).expected_output[0]?.category).toBe("security");
  });

  it("SPEC-05 AC-107, AC-146: Skip, Escape and the close button send no PUT and the dialog traps focus", async () => {
    const user = userEvent.setup();
    stub.handlers[LIVE] = () => json(200, makeCase());
    const onClose = open(wrong);

    const dialog = await screen.findByRole("dialog", { name: "Fix the case" });
    await screen.findByRole("textbox", { name: "Term" });
    await user.tab();
    /** Focus stays inside the dialog while tabbing (AC-146) */
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    /** Escape, Skip and Close each dismiss the dialog (AC-107) */
    expect(onClose).toHaveBeenCalledTimes(3);
    /** Dismissing never writes to the case (AC-107) */
    expect(stub.calls.some((c) => c.key.startsWith("PUT"))).toBe(false);
  });

  it("SPEC-05 AC-108: a changed case shows only the notice, no edit and no live request", async () => {
    open(wrong, makeResult({ case_changed: true }));

    /** A changed case shows the notice that the case changed since the run (AC-108) */
    expect(await screen.findByText("The case changed since this run")).toBeInTheDocument();
    /** No save action is offered for a changed case (AC-108) */
    expect(screen.queryByRole("button", { name: "Save to case" })).not.toBeInTheDocument();
    /** No edit field is offered for a changed case (AC-108) */
    expect(screen.queryByRole("textbox", { name: "Term" })).not.toBeInTheDocument();
    /** No request is made for a changed case, not even to load the live one (AC-108) */
    expect(stub.calls).toHaveLength(0);
  });

  it("SPEC-05 AC-146: focus returns to the opener button when the dialog closes", async () => {
    const user = userEvent.setup();
    stub.handlers[LIVE] = () => json(200, makeCase());
    /** @returns An opener button and the dialog it toggles. */
    function Harness() {
      const [isOpen, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open fix</button>
          {isOpen && <FixCaseDialog result={makeResult()} pair={wrong} verdict="wrong_issue" onClose={() => setOpen(false)} />}
        </>
      );
    }
    renderWithProviders(<Harness />);
    const opener = screen.getByRole("button", { name: "Open fix" });
    await user.click(opener);
    await screen.findByRole("textbox", { name: "Term" });
    await user.keyboard("{Escape}");

    /** the dialog is gone and the opener has focus again */
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    /** Focus returns to the button that opened the dialog (AC-146) */
    expect(opener).toHaveFocus();
  });
});
