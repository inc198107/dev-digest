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
    /** After Escape the dialog is removed from the screen. */
    expect(screen.queryByRole("dialog")).toBeNull();
    /** Focus returns to the element that opened the modal. */
    expect(opener).toHaveFocus();
  });

  it("SPEC-05 AC-146 Escape still closes the modal after the focused button becomes disabled", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    function Pending() {
      const [pending, setPending] = React.useState(false);
      return (
        <Modal title="Confirm" trapFocus onClose={onClose}>
          <button disabled={pending} onClick={() => setPending(true)}>
            confirm
          </button>
        </Modal>
      );
    }
    render(<Pending />);
    await user.click(screen.getByRole("button", { name: "confirm" }));
    /** The clicked button is now disabled, so focus is no longer on an enabled control. */
    expect(screen.getByRole("button", { name: "confirm" })).toBeDisabled();
    await user.keyboard("{Escape}");
    /** Escape reaches the document-level handler and closes the dialog anyway. */
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("SPEC-05 AC-146 Escape and Tab keep working after the focused button unmounts", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    function Swap() {
      const [done, setDone] = React.useState(false);
      return (
        <Modal title="Draft" trapFocus onClose={onClose}>
          {done ? <button key="after">after</button> : <button key="retry" onClick={() => setDone(true)}>retry</button>}
        </Modal>
      );
    }
    render(<Swap />);
    await user.click(screen.getByRole("button", { name: "retry" }));
    /** Focus fell to body when the focused button was replaced. */
    expect(document.body).toHaveFocus();
    await user.tab();
    /** Tab with focus outside the panel moves it back inside. */
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    (document.activeElement as HTMLElement).blur();
    await user.keyboard("{Escape}");
    /** Escape closes the dialog even with focus on body. */
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("SPEC-05 AC-146 with stacked traps Escape closes only the topmost dialog", async () => {
    const user = userEvent.setup();
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    render(
      <>
        <Modal title="Outer" trapFocus onClose={closeOuter}>
          <button>outer-btn</button>
        </Modal>
        <Modal title="Inner" trapFocus onClose={closeInner}>
          <button>inner-btn</button>
        </Modal>
      </>,
    );
    await user.keyboard("{Escape}");
    /** Only the topmost trap reacts. */
    expect(closeInner).toHaveBeenCalledTimes(1);
    /** The covered outer dialog is not closed by the same Escape. */
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it("SPEC-05 AC-146 without trapFocus Escape does not close the modal", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Host onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "opener" }));
    await user.keyboard("{Escape}");
    /** Default modals keep their old behaviour: no Escape handling. */
    expect(onClose).not.toHaveBeenCalled();
    /** The dialog stays open because Escape is ignored without a focus trap. */
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("SPEC-05 AC-7 AC-39 a modal opened inside a dimmed card renders in document.body, outside the card", async () => {
    const user = userEvent.setup();
    render(
      <div data-testid="dimmed-card" style={{ opacity: 0.6 }}>
        <Host trapFocus onClose={vi.fn()} />
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "opener" }));
    const dialog = screen.getByRole("dialog", { name: "Add case" });
    /** The card's opacity and stacking context must not reach the dialog, so it is not a descendant of the card. */
    expect(screen.getByTestId("dimmed-card")).not.toContainElement(dialog);
    /** The overlay is a direct child of body: nothing between it and the page root can dim or cover it. */
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    /** The focus scope still runs for a portaled panel: the panel holds focus on open. */
    expect(dialog).toHaveFocus();
  });
});
