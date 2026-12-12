import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, act, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider, useToast } from "./toast";

/**
 * Button that raises a toast with two actions.
 * @param props `onUndo` and `onOpen` are the action callbacks.
 */
function Raiser({ onUndo, onOpen }: { onUndo: () => void; onOpen: () => void }) {
  const t = useToast();
  return (
    <button
      onClick={() =>
        t.info("Case removed", {
          actions: [
            { label: "Undo", onClick: onUndo },
            { label: "Open list", onClick: onOpen },
          ],
        })
      }
    >
      raise
    </button>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("toast actions", () => {
  it("SPEC-05 AC-5 shows both actions, runs the callback on click and removes the toast", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onUndo = vi.fn();
    const onOpen = vi.fn();
    render(
      <ToastProvider>
        <Raiser onUndo={onUndo} onOpen={onOpen} />
      </ToastProvider>,
    );
    await user.click(screen.getByRole("button", { name: "raise" }));
    /** Both action buttons are rendered next to the message. */
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    /** The second action button is rendered too. */
    expect(screen.getByRole("button", { name: "Open list" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    /** Clicking an action runs its callback once and dismisses the toast. */
    expect(onUndo).toHaveBeenCalledTimes(1);
    /** The action that was not clicked does not run. */
    expect(onOpen).not.toHaveBeenCalled();
    /** The toast is gone from the screen after the action. */
    expect(screen.queryByText("Case removed")).toBeNull();
  });

  it("SPEC-05 AC-5 a toast with actions lives 8 s and pauses while hovered", async () => {
    render(
      <ToastProvider>
        <Raiser onUndo={vi.fn()} onOpen={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "raise" }));
    const toast = screen.getByText("Case removed").parentElement as HTMLElement;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    /** Still visible past the default 4 s. */
    expect(screen.getByText("Case removed")).toBeInTheDocument();

    fireEvent.mouseEnter(toast);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    /** Hover pauses the timer, so the toast is still there. */
    expect(screen.getByText("Case removed")).toBeInTheDocument();

    fireEvent.mouseLeave(toast);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    /** After leaving, the remaining ~3 s run out and the toast goes away. */
    expect(screen.queryByText("Case removed")).toBeNull();
  });
});
