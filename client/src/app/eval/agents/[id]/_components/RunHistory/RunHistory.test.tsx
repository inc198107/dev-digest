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
    /** runs are listed newest first by start time, with every run's start time in its open action (AC-109) */
    expect(rows.map((r) => within(r).getByRole("button", { name: /^Open run started/ }).getAttribute("aria-label"))).toEqual(
      ["Dec 4", "Dec 3", "Dec 2", "Dec 1"].map((d) => expect.stringContaining(d)),
    );

    const failed = rows[1]!;
    /** a failed run's status is a text label, not only an icon (AC-145) */
    expect(within(failed).getByText("failed")).toBeInTheDocument();
    /** the status label is accompanied by an icon (AC-145) */
    expect(failed.querySelector("svg")).not.toBeNull();
    /** the row shows version, model and config hash prefix (AC-110) */
    expect(within(failed).getByText("v3 · gpt-x · cfg abcdef")).toBeInTheDocument();
    /** the row shows the dataset fingerprint prefix and case count (AC-110) */
    expect(within(failed).getByText("ds feed01 · 9 cases")).toBeInTheDocument();
    /** the row shows cases passed as "p / s" (AC-110) */
    expect(within(failed).getByText("7 / 9")).toBeInTheDocument();
    /** the row shows the invalid citation count (AC-110) */
    expect(within(failed).getByText("4")).toBeInTheDocument();
    /** the row shows the error count (AC-110) */
    expect(within(failed).getByText("2")).toBeInTheDocument();
    /** the row shows the near-miss count (AC-110) */
    expect(within(failed).getByText("1")).toBeInTheDocument();
    /** metrics a run does not have (recall, cost) render as a dash (AC-110) */
    expect(within(failed).getAllByText("—").length).toBeGreaterThanOrEqual(2);
    /** a run without verdicts shows no reviewed values (AC-104) */
    expect(within(failed).queryByText(/Reviewed/)).not.toBeInTheDocument();

    const reviewed = rows[2]!;
    /** a run with verdicts shows the "Reviewed · k of n pairs" label (AC-104) */
    expect(within(reviewed).getByText("Reviewed · 3 of 4 pairs")).toBeInTheDocument();
    /** the row shows reviewed recall next to the mechanical value (AC-104) */
    expect(within(reviewed).getByText("Reviewed 50%")).toBeInTheDocument();
    /** the row shows reviewed precision next to the mechanical value (AC-104) */
    expect(within(reviewed).getByText("Reviewed 100%")).toBeInTheDocument();
  });

  it("SPEC-05 AC-111 the open action reports the run and names its start time", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderWithProviders(<RunHistory runs={RUNS} openRunId={null} onOpen={onOpen} />);

    await user.click(screen.getAllByRole("button", { name: /^Open run started .*Dec 2/ })[0]!);
    /** opening a history row reports that run's id to the page (AC-111) */
    expect(onOpen).toHaveBeenCalledWith("r2");
  });

  it("SPEC-05 AC-112 AC-113 AC-114 only finished runs get a named checkbox, a third pick drops the earlier one and Compare needs exactly two", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RunHistory runs={RUNS} openRunId={null} onOpen={vi.fn()} />);

    /** only the three runs in a terminal status get a selection checkbox (AC-112) */
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    const box = (day: string) => screen.getByRole("checkbox", { name: new RegExp(`Select run started .*Dec ${day}.*, v`) });
    /** a checkbox's accessible name carries the run's start time and agent version (AC-112) */
    expect(box("1")).toHaveAccessibleName(/, v1$/);

    const compareBtn = screen.getByRole("button", { name: "Compare" });
    /** Compare is disabled while no run is selected (AC-114) */
    expect(compareBtn).toBeDisabled();
    await user.click(box("1"));
    /** Compare stays disabled with a single run selected (AC-114) */
    expect(compareBtn).toBeDisabled();
    await user.click(box("2"));
    /** Compare is enabled once exactly two runs are selected (AC-114) */
    expect(compareBtn).toBeEnabled();

    await user.click(box("3"));
    /** selecting a third run drops the earlier selection (AC-113) */
    expect(box("1")).toHaveAttribute("aria-checked", "false");
    /** the second selection is kept (AC-113) */
    expect(box("2")).toHaveAttribute("aria-checked", "true");
    /** the newly selected run is kept (AC-113) */
    expect(box("3")).toHaveAttribute("aria-checked", "true");
    /** Compare stays enabled with two runs selected (AC-114) */
    expect(compareBtn).toBeEnabled();

    await user.click(box("3"));
    /** deselecting one of the two runs disables Compare again (AC-114) */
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

    /** activating Compare opens the Compare modal (AC-115) */
    expect(await screen.findByRole("dialog", { name: "Compare runs" })).toBeInTheDocument();
    /** the earlier-started run is requested as old and the later one as new (AC-115) */
    expect(stub.calls).toContain("GET /eval-runs/compare?old=r1&new=r2");

    await user.keyboard("{Escape}");
    /** Escape closes the Compare modal (AC-146) */
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    /** closing the modal returns focus to the Compare button that opened it (AC-146) */
    expect(compareBtn).toHaveFocus();
  });

  it("SPEC-05 AC-134 without runs the history shows the empty state", () => {
    renderWithProviders(<RunHistory runs={[]} openRunId={null} onOpen={vi.fn()} />);

    /** a history without runs shows the empty state (AC-134) */
    expect(screen.getByText("No eval runs yet")).toBeInTheDocument();
    /** the empty state replaces the runs table (AC-134) */
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
