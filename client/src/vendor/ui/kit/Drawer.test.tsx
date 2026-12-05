import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Drawer } from "./Drawer";
import { NAV, resolveHref } from "../nav";
import { Sidebar } from "../shell/Sidebar";

afterEach(cleanup);

describe("Drawer", () => {
  it("trapFocus: focuses the panel, cycles Tab, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    function Host() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>opener</button>
          {open && (
            <Drawer
              title="T"
              trapFocus
              onClose={() => {
                onClose();
                setOpen(false);
              }}
            >
              <button>inner</button>
            </Drawer>
          )}
        </>
      );
    }
    render(<Host />);
    const opener = screen.getByRole("button", { name: "opener" });
    await user.click(opener);
    expect(screen.getByRole("dialog")).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "inner" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "inner" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("without trapFocus Escape does nothing and the panel is not focused", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Drawer title="T" onClose={onClose}>
        <button>inner</button>
      </Drawer>,
    );
    expect(screen.getByRole("dialog")).not.toHaveFocus();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Sidebar Project Context item", () => {
  it("lists Project Context after Pull Requests, localized via navLabel, linking to the repo", () => {
    const workspace = NAV.find((g) => g.section === "WORKSPACE");
    expect(workspace?.items.map((i) => i.key)).toEqual(["pulls", "context"]);
    expect(workspace?.items[1]?.gKey).toBeUndefined();

    render(
      <Sidebar
        ctx={{
          repoId: "r1",
          navLabel: (k) => (k === "context" ? "Контекст" : undefined),
        }}
      />,
    );
    const link = screen.getByText("Контекст").closest("a");
    expect(link).toHaveAttribute("href", resolveHref("/repos/:repoId/context", "r1"));
    expect(screen.getByText("Pull Requests")).toBeInTheDocument();
  });
});
