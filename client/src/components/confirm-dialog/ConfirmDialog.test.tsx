/**
 * Covers:
 * - confirm, inline action error, pending disables, Escape cancels (AC-29, AC-146)
 * - focus returns to the opener when the dialog closes on Escape (AC-146)
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmDialog } from "./ConfirmDialog";

afterEach(cleanup);

describe("ConfirmDialog", () => {
  it("SPEC-05 AC-29 AC-146 confirms, shows the action error inline, disables while pending and cancels on Escape", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(
      <ConfirmDialog
        title="Delete eval case"
        body="Delete this case?"
        confirmLabel="Delete"
        cancelLabel="Keep"
        onConfirm={onConfirm}
        onCancel={onCancel}
        error="Case not found"
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Delete eval case" });
    /** the dialog shows the question the user is asked to confirm (AC-29) */
    expect(dialog).toHaveTextContent("Delete this case?");
    /** an action error is shown inline in an alert inside the dialog */
    expect(screen.getByRole("alert")).toHaveTextContent("Case not found");

    await user.click(screen.getByRole("button", { name: "Delete" }));
    /** clicking the confirm button reports the confirmation exactly once (AC-29) */
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await user.keyboard("{Escape}");
    /** Escape closes the dialog by reporting a cancel (AC-146) */
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmDialog
        title="Delete eval case"
        body="Delete this case?"
        confirmLabel="Delete"
        cancelLabel="Keep"
        onConfirm={onConfirm}
        onCancel={onCancel}
        pending
      />,
    );
    /** while the action is pending the confirm button is disabled so it cannot fire twice */
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    /** without an error the alert is not shown */
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep" }));
    /** the cancel button still works while the action is pending */
    expect(onCancel).toHaveBeenCalledTimes(2);

  });

  it("SPEC-05 AC-146 focus returns to the opener button when the dialog closes", async () => {
    const user = userEvent.setup();
    /** @returns An opener button and the dialog it toggles. */
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open dialog</button>
          {open && (
            <ConfirmDialog
              title="Delete eval case"
              body="Delete this case?"
              confirmLabel="Delete"
              cancelLabel="Keep"
              onConfirm={vi.fn()}
              onCancel={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open dialog" });
    await user.click(opener);
    await screen.findByRole("dialog", { name: "Delete eval case" });
    await user.keyboard("{Escape}");

    /** the dialog is gone and the opener has focus again */
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    /** after the dialog closes, focus returns to the button that opened it (AC-146) */
    expect(opener).toHaveFocus();
  });
});
