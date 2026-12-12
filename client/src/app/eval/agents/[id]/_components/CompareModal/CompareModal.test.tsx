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
    expect(within(dialog).getByText("v2 → v3")).toBeInTheDocument();
    expect(within(dialog).getByText("4 comparable cases")).toBeInTheDocument();

    const rowOf = (name: string) => within(screen.getByRole("row", { name: new RegExp(`^${name}`) }));
    const recall = rowOf("Recall");
    expect(recall.getByText("50%")).toBeInTheDocument();
    expect(recall.getByText("75%")).toBeInTheDocument();
    expect(recall.getByText("+25.0 pp")).toBeInTheDocument();
    expect(rowOf("Citation accuracy").getByText("-10.0 pp")).toBeInTheDocument();
    const cost = rowOf("Cost");
    expect(cost.getByText("$0.01")).toBeInTheDocument();
    expect(cost.getByText("$0.03")).toBeInTheDocument();
    expect(cost.getByText("+$0.02")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Mechanical" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Reviewed" }));
    expect(screen.getByRole("button", { name: "Reviewed" })).toHaveAttribute("aria-pressed", "true");
    expect(rowOf("Recall").getByText("+5.0 pp")).toBeInTheDocument();
    expect(rowOf("Precision").getAllByText("—")).toHaveLength(3);
  });

  it("SPEC-05 AC-119 AC-120 shows the same dataset and the same configuration", async () => {
    stub.handlers[URL_KEY] = () => json(200, compare());
    open();

    expect(await screen.findByText("Same dataset")).toBeInTheDocument();
    expect(screen.getByText("Same configuration")).toBeInTheDocument();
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

    expect(await screen.findByText("Dataset changed: +2 / −1 / 3 edited")).toBeInTheDocument();
    expect(screen.queryByText("Same configuration")).not.toBeInTheDocument();
    expect(screen.getByText("Model: m1 → m2")).toBeInTheDocument();
    expect(screen.getByText("Provider: openrouter → anthropic")).toBeInTheDocument();
    expect(screen.getByText("Strategy: single-pass → multi-agent")).toBeInTheDocument();

    const diff = screen.getByRole("region", { name: "System prompt" });
    expect(diff).toHaveStyle({ overflow: "auto" });
    expect(within(diff).getByText("rule thirty")).toBeInTheDocument();
    expect(within(diff).getByText("rule 30")).toBeInTheDocument();
    expect(within(diff).queryByText("rule 0")).not.toBeInTheDocument();
    expect(within(diff).getAllByText(/unchanged lines?/).length).toBeGreaterThan(0);

    expect(screen.getByText("Skills added").nextElementSibling).toHaveTextContent("fresh");
    expect(screen.getByText("Skills removed").nextElementSibling).toHaveTextContent("gone");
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
    expect(within(flip).getByText("passed")).toBeInTheDocument();
    expect(within(flip).getByText("failed")).toBeInTheDocument();
    expect(flip.querySelectorAll("svg").length).toBe(2);
    expect(within(flips).queryByText("Broken case")).not.toBeInTheDocument();

    const nc = screen.getByRole("heading", { name: "Not comparable" }).closest("section")!;
    const broken = within(nc).getByText("Broken case").closest("li")!;
    expect(within(broken).getByText("failed")).toBeInTheDocument();
    expect(within(broken).getByText("error")).toBeInTheDocument();
    expect(within(nc).getByText("not executed")).toBeInTheDocument();
  });

  it("SPEC-05 AC-117 AC-151 without comparable cases the table shows dashes and the note, and an empty not-comparable list is hidden", async () => {
    const nil = { old: null, new: null, delta: null };
    const empty = { recall: nil, precision: nil, citation_accuracy: nil, pass_rate: nil, cost_usd: nil };
    stub.handlers[URL_KEY] = () => json(200, compare({ comparable_cases: 0, mechanical: empty, reviewed: empty }));
    open();

    expect(await screen.findByText("No case was scored in both runs")).toBeInTheDocument();
    expect(screen.getByText("No case changed its status")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Not comparable" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /^Recall/ })).getAllByText("—")).toHaveLength(3);
  });

  it("SPEC-05 AC-146 AC-136 the modal shows loading, then an inline error with Retry that recovers", async () => {
    const user = userEvent.setup();
    let fail = true;
    stub.handlers[URL_KEY] = () =>
      fail ? json(500, { error: { code: "internal", message: "boom" } }) : json(200, compare());
    open();

    expect(screen.getByText("Loading comparison…")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the comparison");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Same dataset")).toBeInTheDocument();
  });

  it("SPEC-05 AC-146 the dialog traps focus and Escape closes it", async () => {
    const user = userEvent.setup();
    stub.handlers[URL_KEY] = () => json(200, compare());
    const onClose = open();

    const dialog = await screen.findByRole("dialog", { name: "Compare runs" });
    await screen.findByText("Same dataset");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("formatCostDelta", () => {
  it("SPEC-05 AC-116 a cost delta under $0.0001 keeps its sign and digits instead of rounding to -$0.0000", () => {
    /** Two runs of one cheap case differ by fractions of a cent; the delta must still be readable. */
    expect(formatCostDelta(-0.000035)).toBe("-$0.000035");
    /** Larger deltas keep the existing four- and two-decimal formats. */
    expect(formatCostDelta(-0.01)).toBe("-$0.01");
    expect(formatCostDelta(0.0012)).toBe("+$0.0012");
    /** A zero delta is unsigned. */
    expect(formatCostDelta(0)).toBe("$0.00");
  });
});
