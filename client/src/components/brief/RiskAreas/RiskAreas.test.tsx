import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { Risk } from "@devdigest/shared";
import briefMessages from "../../../../messages/en/brief.json";
import { RiskAreas } from "./RiskAreas";
import { parseRiskRef, sortRisks } from "./helpers";

afterEach(cleanup);

/**
 * @param over - Fields overriding the defaults.
 * @returns A risk.
 */
const risk = (over: Partial<Risk>): Risk => ({
  kind: "security",
  title: "Risk",
  explanation: "why",
  severity: "high",
  file_refs: ["src/a.ts:12-18"],
  ...over,
});

/**
 * @param risks - Risks to show; null for the skeleton.
 * @param onOpen - Click handler.
 */
function renderRisks(risks: Risk[] | null, onOpen = vi.fn()) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages }}>
      <RiskAreas risks={risks} onOpen={onOpen} />
    </NextIntlClientProvider>,
  );
}

describe("parseRiskRef", () => {
  it("splits path and start line, ignoring bad suffixes", () => {
    expect(parseRiskRef("src/a.ts:12-18")).toEqual({ path: "src/a.ts", line: 12 });
    expect(parseRiskRef("src/a.ts:7")).toEqual({ path: "src/a.ts", line: 7 });
    expect(parseRiskRef("package.json")).toEqual({ path: "package.json" });
    expect(parseRiskRef("src/a.ts:0")).toEqual({ path: "src/a.ts" });
    expect(parseRiskRef("src/a.ts:x")).toEqual({ path: "src/a.ts:x" });
  });
});

describe("sortRisks", () => {
  it("orders high, medium, low and keeps model order within a severity", () => {
    const sorted = sortRisks([
      risk({ title: "l1", severity: "low" }),
      risk({ title: "h1", severity: "high" }),
      risk({ title: "m1", severity: "medium" }),
      risk({ title: "h2", severity: "high" }),
    ]);
    expect(sorted.map((r) => r.title)).toEqual(["h1", "h2", "m1", "l1"]);
  });
});

describe("RiskAreas", () => {
  it("renders icon colour, severity text and first ref, sorted, and opens the first ref", async () => {
    const onOpen = vi.fn();
    const { container } = renderRisks(
      [
        risk({ title: "Low one", severity: "low", kind: "perf", file_refs: ["src/p.ts:3"] }),
        risk({ title: "Odd one", severity: "medium", kind: "weird", file_refs: ["package.json", "other.ts:9"] }),
        risk({ title: "High one", severity: "high", kind: "security" }),
      ],
      onOpen,
    );

    expect(screen.getByText("Risk areas")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { expanded: undefined }).filter((b) => !b.hasAttribute("aria-expanded"));
    expect(buttons.map((b) => b.textContent)).toEqual([
      "High oneHighsrc/a.ts:12-18",
      "Odd oneMediumpackage.json",
      "Low oneLowsrc/p.ts:3",
    ]);

    const colour = (kind: string) => container.querySelector<HTMLElement>(`[data-kind="${kind}"]`)?.style.color;
    expect(colour("security")).toBe("var(--crit)");
    expect(colour("weird")).toBe("var(--warn)");
    expect(colour("perf")).toBe("var(--info)");
    const odd = container.querySelector(`[data-kind="weird"]`);
    const other = container.querySelector(`[data-kind="security"]`);
    expect(odd?.innerHTML).toBeTruthy();
    expect(odd?.innerHTML).not.toBe(other?.innerHTML);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /High one.*src\/a\.ts:12-18/ }));
    expect(onOpen).toHaveBeenLastCalledWith("src/a.ts", 12);
    await user.click(within(screen.getByRole("list")).getByRole("button", { name: /^Odd one/ }));
    expect(onOpen).toHaveBeenLastCalledWith("package.json", undefined);
  });

  it("expands a risk to its explanation and every file ref, collapses it, and opens a ref", async () => {
    const onOpen = vi.fn();
    renderRisks(
      [risk({ title: "Auth", explanation: "<b>plain</b> text", file_refs: ["src/a.ts:12-18", "src/b.ts"] })],
      onOpen,
    );
    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: "Show details: Auth" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("<b>plain</b> text")).not.toBeInTheDocument();

    await user.click(toggle);
    const open = screen.getByRole("button", { name: "Hide details: Auth" });
    expect(open).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("<b>plain</b> text")).toBeInTheDocument();
    expect(screen.getByText("2 files")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "src/b.ts" }));
    expect(onOpen).toHaveBeenLastCalledWith("src/b.ts", undefined);
    await user.click(screen.getAllByRole("button", { name: "src/a.ts:12-18" }).at(-1)!);
    expect(onOpen).toHaveBeenLastCalledWith("src/a.ts", 12);

    await user.click(open);
    expect(screen.getByRole("button", { name: "Show details: Auth" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("<b>plain</b> text")).not.toBeInTheDocument();
  });

  it("shows the empty text and the skeleton", () => {
    renderRisks([]);
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    cleanup();
    renderRisks(null);
    expect(screen.getByRole("status", { name: "Loading risk areas" })).toBeInTheDocument();
  });
});
