import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Modal } from "./Modal";

afterEach(cleanup);

/**
 * Opener button plus a Modal that mounts on click.
 * @param props `trapFocus` forwarded to the Modal, `onClose` spy called on close.
 */
function Host({ trapFocus, onClose }: { trapFocus?: boolean; onClose: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      {open && (
        <Modal
          title="Add case"
          trapFocus={trapFocus}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        >
          <button>first</button>
          <button>last</button>
        </Modal>
      )}
    </>
  );
}

describe("Modal", () => {
  it("SPEC-05 AC-146 trapFocus focuses the panel, cycles Tab, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Host trapFocus onClose={onClose} />);
    const opener = screen.getByRole("button", { name: "opener" });
    await user.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Add case" });
    /** The panel takes focus when the modal opens. */
    expect(dialog).toHaveFocus();

    await user.tab();
    /** Tab moves to the first focusable inside the modal. */
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab();
    await user.tab();
    /** The last focusable is reached. */
    expect(screen.getByRole("button", { name: "last" })).toHaveFocus();
    await user.tab();
    /** Tab from the last element wraps to the first instead of leaving the modal. */
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab({ shift: true });
    /** Shift+Tab from the first element wraps to the last. */
    expect(screen.getByRole("button", { name: "last" })).toHaveFocus();

    await user.keyboard("{Escape}");
    /** Escape calls onClose. */
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    /** Focus returns to the element that opened the modal. */
    expect(opener).toHaveFocus();
  });

  it("SPEC-05 AC-146 without trapFocus Escape does not close the modal", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Host onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "opener" }));
    await user.keyboard("{Escape}");
    /** Default modals keep their old behaviour: no Escape handling. */
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
