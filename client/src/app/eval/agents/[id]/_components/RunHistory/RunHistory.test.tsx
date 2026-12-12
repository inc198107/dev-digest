import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clearClients, compare, installFetch, json, metrics, renderWithProviders, run, stub } from "../test-helpers";
import { RunHistory } from "./RunHistory";

beforeEach(installFetch);
afterEach(() => {
  cleanup();
  clearClients();
  vi.unstubAllGlobals();
});

const RUNS = [
  run({ id: "r1", ran_at: "2026-12-01T12:00:00Z", agent_version: 1 }),
  run({ id: "r3", ran_at: "2026-12-03T12:00:00Z", agent_version: 3, status: "failed", metrics: metrics({ cases_error: 2, near_misses: 1, invalid_citations: 4, cost_usd: null, recall: null }) }),
  run({ id: "r2", ran_at: "2026-12-02T12:00:00Z", agent_version: 2, metrics: metrics({ pairs_total: 4, pairs_reviewed: 3, reviewed_recall: 0.5, reviewed_precision: 1 }) }),
  run({ id: "r4", ran_at: "2026-12-04T12:00:00Z", agent_version: 4, status: "running", cases_done: 2 }),
];

describe("RunHistory", () => {
  it("SPEC-05 AC-109 AC-110 AC-104 AC-145 lists runs newest first with every column, reviewed values and icon-plus-text statuses", () => {
    renderWithProviders(<RunHistory runs={RUNS} openRunId={null} onOpen={vi.fn()} />);

    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getByRole("button", { name: /^Open run started/ }).getAttribute("aria-label"))).toEqual(
      ["Dec 4", "Dec 3", "Dec 2", "Dec 1"].map((d) => expect.stringContaining(d)),
    );

    const failed = rows[1]!;
    expect(within(failed).getByText("failed")).toBeInTheDocument();
    expect(failed.querySelector("svg")).not.toBeNull();
    expect(within(failed).getByText("v3 · gpt-x · cfg abcdef")).toBeInTheDocument();
    expect(within(failed).getByText("ds feed01 · 9 cases")).toBeInTheDocument();
    expect(within(failed).getByText("7 / 9")).toBeInTheDocument();
    expect(within(failed).getByText("4")).toBeInTheDocument();
    expect(within(failed).getByText("2")).toBeInTheDocument();
    expect(within(failed).getByText("1")).toBeInTheDocument();
    expect(within(failed).getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(within(failed).queryByText(/Reviewed/)).not.toBeInTheDocument();

    const reviewed = rows[2]!;
    expect(within(reviewed).getByText("Reviewed · 3 of 4 pairs")).toBeInTheDocument();
    expect(within(reviewed).getByText("Reviewed 50%")).toBeInTheDocument();
    expect(within(reviewed).getByText("Reviewed 100%")).toBeInTheDocument();
  });

  it("SPEC-05 AC-111 the open action reports the run and names its start time", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderWithProviders(<RunHistory runs={RUNS} openRunId={null} onOpen={onOpen} />);

    await user.click(screen.getAllByRole("button", { name: /^Open run started .*Dec 2/ })[0]!);
    expect(onOpen).toHaveBeenCalledWith("r2");
  });

  it("SPEC-05 AC-112 AC-113 AC-114 only finished runs get a named checkbox, a third pick drops the earlier one and Compare needs exactly two", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RunHistory runs={RUNS} openRunId={null} onOpen={vi.fn()} />);

    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    const box = (day: string) => screen.getByRole("checkbox", { name: new RegExp(`Select run started .*Dec ${day}.*, v`) });
    expect(box("1")).toHaveAccessibleName(/, v1$/);

    const compareBtn = screen.getByRole("button", { name: "Compare" });
    expect(compareBtn).toBeDisabled();
    await user.click(box("1"));
    expect(compareBtn).toBeDisabled();
    await user.click(box("2"));
    expect(compareBtn).toBeEnabled();

    await user.click(box("3"));
    expect(box("1")).toHaveAttribute("aria-checked", "false");
    expect(box("2")).toHaveAttribute("aria-checked", "true");
    expect(box("3")).toHaveAttribute("aria-checked", "true");
    expect(compareBtn).toBeEnabled();

    await user.click(box("3"));
    expect(compareBtn).toBeDisabled();
  });

  it("SPEC-05 AC-115 AC-146 Compare opens the modal with the earlier-started run as old and returns focus on Escape", async () => {
    const user = userEvent.setup();
    stub.handlers["GET /eval-runs/compare?old=r1&new=r2"] = () => json(200, compare());
    renderWithProviders(<RunHistory runs={RUNS} openRunId={null} onOpen={vi.fn()} />);

    await user.click(screen.getByRole("checkbox", { name: /Dec 2.*, v2/ }));
    await user.click(screen.getByRole("checkbox", { name: /Dec 1.*, v1/ }));
    const compareBtn = screen.getByRole("button", { name: "Compare" });
    await user.click(compareBtn);

    expect(await screen.findByRole("dialog", { name: "Compare runs" })).toBeInTheDocument();
    expect(stub.calls).toContain("GET /eval-runs/compare?old=r1&new=r2");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(compareBtn).toHaveFocus();
  });

  it("SPEC-05 AC-134 without runs the history shows the empty state", () => {
    renderWithProviders(<RunHistory runs={[]} openRunId={null} onOpen={vi.fn()} />);

    expect(screen.getByText("No eval runs yet")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
