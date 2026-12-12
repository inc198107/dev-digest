import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clearClients, compare, config, installFetch, json, renderWithProviders, stub } from "../test-helpers";
import { CompareModal } from "./CompareModal";
import { formatCostDelta } from "./helpers";

const URL_KEY = "GET /eval-runs/compare?old=old1&new=new1";

beforeEach(installFetch);
afterEach(() => {
  cleanup();
  clearClients();
  vi.unstubAllGlobals();
});

/** @returns The modal over the real compare hook. */
function open(onClose = vi.fn()) {
  renderWithProviders(<CompareModal oldId="old1" newId="new1" onClose={onClose} />);
  return onClose;
}

describe("CompareModal", () => {
  it("SPEC-05 AC-115 AC-116 AC-117 AC-118 shows old, new and delta in pp and USD over the comparable cases and switches to reviewed", async () => {
    const user = userEvent.setup();
    stub.handlers[URL_KEY] = () => json(200, compare());
    open();

    const dialog = await screen.findByRole("dialog", { name: "Compare runs" });
    await screen.findByText("Same dataset");
    /** The header names the compared versions so the user knows which runs are being diffed (AC-115) */
    expect(within(dialog).getByText("v2 → v3")).toBeInTheDocument();
    /** The number of comparable cases is stated so the user knows what the deltas are based on (AC-115) */
    expect(within(dialog).getByText("4 comparable cases")).toBeInTheDocument();

    const rowOf = (name: string) => within(screen.getByRole("row", { name: new RegExp(`^${name}`) }));
    const recall = rowOf("Recall");
    /** The old recall value is shown for the older run (AC-116) */
    expect(recall.getByText("50%")).toBeInTheDocument();
    /** The new recall value is shown for the newer run (AC-116) */
    expect(recall.getByText("75%")).toBeInTheDocument();
    /** A metric delta is shown in percentage points with an explicit sign (AC-116) */
    expect(recall.getByText("+25.0 pp")).toBeInTheDocument();
    /** A regression is shown as a negative pp delta, not hidden (AC-116) */
    expect(rowOf("Citation accuracy").getByText("-10.0 pp")).toBeInTheDocument();
    const cost = rowOf("Cost");
    /** The old cost is shown in USD (AC-116) */
    expect(cost.getByText("$0.01")).toBeInTheDocument();
    /** The new cost is shown in USD (AC-116) */
    expect(cost.getByText("$0.03")).toBeInTheDocument();
    /** The cost delta is shown in USD with an explicit sign (AC-116) */
    expect(cost.getByText("+$0.02")).toBeInTheDocument();

    /** Mechanical metrics are the default view and the toggle reflects it (AC-118) */
    expect(screen.getByRole("button", { name: "Mechanical" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Reviewed" }));
    /** After switching, the Reviewed toggle is marked active so the user knows which metrics they see (AC-118) */
    expect(screen.getByRole("button", { name: "Reviewed" })).toHaveAttribute("aria-pressed", "true");
    /** Reviewed metrics replace the mechanical ones, giving their own recall delta (AC-118) */
    expect(rowOf("Recall").getByText("+5.0 pp")).toBeInTheDocument();
    /** A metric without reviewed data shows dashes instead of fake numbers (AC-117) */
    expect(rowOf("Precision").getAllByText("—")).toHaveLength(3);
  });

  it("SPEC-05 AC-119 AC-120 shows the same dataset and the same configuration", async () => {
    stub.handlers[URL_KEY] = () => json(200, compare());
    open();

    /** Identical datasets are reported as the same dataset (AC-119) */
    expect(await screen.findByText("Same dataset")).toBeInTheDocument();
    /** Identical configurations are reported as the same configuration (AC-120) */
    expect(screen.getByText("Same configuration")).toBeInTheDocument();
    /** With no config change no diff section is rendered, to avoid noise (AC-120) */
    expect(screen.queryByText("System prompt")).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-119 AC-120 AC-121 shows the dataset counts, a scrollable prompt diff, provider, model and strategy changes and the changed skills", async () => {
    const prompt = Array.from({ length: 60 }, (_, i) => `rule ${i}`).join("\n");
    const base = compare();
    stub.handlers[URL_KEY] = () =>
      json(
        200,
        compare({
          dataset: { same: false, added: 2, removed: 1, edited: 3 },
          old: { ...base.old, config_snapshot: config({ system_prompt: prompt, model: "m1", strategy: "single-pass", skills: [{ name: "sec", version: 1, text: "" }, { name: "gone", version: 1, text: "" }] }) },
          new: {
            ...base.new,
            config_snapshot: config({
              system_prompt: prompt.replace("rule 30", "rule thirty"),
              model: "m2",
              provider: "anthropic",
              strategy: "multi-agent" as never,
              skills: [{ name: "sec", version: 2, text: "" }, { name: "fresh", version: 1, text: "" }],
            }),
          },
          config: { same: false, skills_added: ["fresh"], skills_removed: ["gone"], skills_changed: ["sec"] },
        }),
      );
    open();

    /** A dataset change is summarised with added, removed and edited counts (AC-119) */
    expect(await screen.findByText("Dataset changed: +2 / −1 / 3 edited")).toBeInTheDocument();
    /** The same-configuration note disappears once anything differs (AC-120) */
    expect(screen.queryByText("Same configuration")).not.toBeInTheDocument();
    /** A model change is listed so the user knows why metrics moved (AC-120) */
    expect(screen.getByText("Model: m1 → m2")).toBeInTheDocument();
    /** A provider change is listed so the user knows why metrics moved (AC-120) */
    expect(screen.getByText("Provider: openrouter → anthropic")).toBeInTheDocument();
    /** A strategy change is listed so the user knows why metrics moved (AC-120) */
    expect(screen.getByText("Strategy: single-pass → multi-agent")).toBeInTheDocument();

    const diff = screen.getByRole("region", { name: "System prompt" });
    /** A long prompt diff scrolls inside its own region instead of stretching the modal (AC-121) */
    expect(diff).toHaveStyle({ overflow: "auto" });
    /** The added prompt line is visible in the diff (AC-121) */
    expect(within(diff).getByText("rule thirty")).toBeInTheDocument();
    /** The removed prompt line is visible in the diff (AC-121) */
    expect(within(diff).getByText("rule 30")).toBeInTheDocument();
    /** Unchanged lines far from the change are collapsed out of view (AC-121) */
    expect(within(diff).queryByText("rule 0")).not.toBeInTheDocument();
    /** Collapsed runs are announced as unchanged lines so the user knows content was elided (AC-121) */
    expect(within(diff).getAllByText(/unchanged lines?/).length).toBeGreaterThan(0);

    /** Skills added between the runs are listed (AC-121) */
    expect(screen.getByText("Skills added").nextElementSibling).toHaveTextContent("fresh");
    /** Skills removed between the runs are listed (AC-121) */
    expect(screen.getByText("Skills removed").nextElementSibling).toHaveTextContent("gone");
    /** A skill whose version changed shows its old and new version (AC-121) */
    expect(screen.getByText("Skills with a changed version").nextElementSibling).toHaveTextContent("sec: v1 → v2");
  });

  it("SPEC-05 AC-122 AC-151 lists flips and non-comparable cases separately, each with an icon-and-text status on both sides", async () => {
    stub.handlers[URL_KEY] = () =>
      json(
        200,
        compare({
          flips: [{ case_id: "c1", case_name: "Flipped case", old: "passed", new: "failed" }],
          not_comparable: [{ case_id: "c2", case_name: "Broken case", old: "failed", new: "error" }, { case_id: null, case_name: "Gone case", old: "passed", new: "not_executed" }],
        }),
      );
    open();

    const flips = (await screen.findByRole("heading", { name: "Status changes" })).closest("section")!;
    const flip = within(flips).getByText("Flipped case").closest("li")!;
    /** The previous status is shown as text so state is not conveyed by color alone (AC-122, AC-151) */
    expect(within(flip).getByText("passed")).toBeInTheDocument();
    /** The new status is shown as text so state is not conveyed by color alone (AC-122, AC-151) */
    expect(within(flip).getByText("failed")).toBeInTheDocument();
    /** Each side of a flip also carries an icon, one per status (AC-151) */
    expect(flip.querySelectorAll("svg").length).toBe(2);
    /** A non-comparable case does not appear among the status changes (AC-122) */
    expect(within(flips).queryByText("Broken case")).not.toBeInTheDocument();

    const nc = screen.getByRole("heading", { name: "Not comparable" }).closest("section")!;
    const broken = within(nc).getByText("Broken case").closest("li")!;
    /** The old status of a non-comparable case is shown as text (AC-122, AC-151) */
    expect(within(broken).getByText("failed")).toBeInTheDocument();
    /** The new status of a non-comparable case is shown as text (AC-122, AC-151) */
    expect(within(broken).getByText("error")).toBeInTheDocument();
    /** A case missing from one run is labelled as not executed (AC-122) */
    expect(within(nc).getByText("not executed")).toBeInTheDocument();
  });

  it("SPEC-05 AC-117 AC-151 without comparable cases the table shows dashes and the note, and an empty not-comparable list is hidden", async () => {
    const nil = { old: null, new: null, delta: null };
    const empty = { recall: nil, precision: nil, citation_accuracy: nil, pass_rate: nil, cost_usd: nil };
    stub.handlers[URL_KEY] = () => json(200, compare({ comparable_cases: 0, mechanical: empty, reviewed: empty }));
    open();

    /** With no comparable cases the user is told why the table is empty (AC-117) */
    expect(await screen.findByText("No case was scored in both runs")).toBeInTheDocument();
    /** With no flips the user is told that no case changed its status (AC-122) */
    expect(screen.getByText("No case changed its status")).toBeInTheDocument();
    /** An empty not-comparable list is hidden instead of rendered as an empty section (AC-122) */
    expect(screen.queryByRole("heading", { name: "Not comparable" })).not.toBeInTheDocument();
    /** Metrics without comparable cases show dashes for old, new and delta (AC-117) */
    expect(within(screen.getByRole("row", { name: /^Recall/ })).getAllByText("—")).toHaveLength(3);
  });

  it("SPEC-05 AC-146 AC-136 the modal shows loading, then an inline error with Retry that recovers", async () => {
    const user = userEvent.setup();
    let fail = true;
    stub.handlers[URL_KEY] = () =>
      fail ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, compare());
    open();

    /** While the comparison loads the user sees a loading message (AC-146) */
    expect(screen.getByText("Loading comparison…")).toBeInTheDocument();
    /** A failed load is reported inline in an alert rather than a toast (AC-136) */
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the comparison");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    /** Retry recovers and shows the comparison once the request succeeds (AC-136) */
    expect(await screen.findByText("Same dataset")).toBeInTheDocument();
  });

  it("SPEC-05 AC-146 the dialog traps focus and Escape closes it", async () => {
    const user = userEvent.setup();
    stub.handlers[URL_KEY] = () => json(200, compare());
    const onClose = open();

    const dialog = await screen.findByRole("dialog", { name: "Compare runs" });
    await screen.findByText("Same dataset");
    /** The dialog is exposed as modal so assistive tech confines the user to it (AC-146) */
    expect(dialog).toHaveAttribute("aria-modal", "true");
    /** Focus moves into the dialog when it opens (AC-146) */
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");
    /** Escape closes the dialog by calling onClose (AC-146) */
    expect(onClose).toHaveBeenCalled();
  });
});

describe("formatCostDelta", () => {
  it("SPEC-05 AC-116 a cost delta under $0.0001 keeps its sign and digits instead of rounding to -$0.0000", () => {
    /** Two runs of one cheap case differ by fractions of a cent; the delta must still be readable. */
    expect(formatCostDelta(-0.000035)).toBe("-$0.000035");
    /** Larger deltas keep the existing four- and two-decimal formats. */
    expect(formatCostDelta(-0.01)).toBe("-$0.01");
    /** A positive delta is signed with a plus and keeps four decimals (AC-116) */
    expect(formatCostDelta(0.0012)).toBe("+$0.0012");
    /** A zero delta is unsigned. */
    expect(formatCostDelta(0)).toBe("$0.00");
  });
});
