import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NAV, NavItem, resolveHref } from "@devdigest/ui";
import shell from "../../messages/en/shell.json";
import { activeKeyFor } from "@/components/app-shell/helpers";

/** Finds the Multi-Agent Review item and its section in the nav definition. */
function find() {
  const idx = NAV.findIndex((g) => g.items.some((i) => i.key === "multi-agent"));
  const group = NAV[idx];
  return { idx, group, item: group?.items.find((i) => i.key === "multi-agent") };
}

describe("multi-agent sidebar entry", () => {
  it("SPEC-06 AC-53 lists Multi-Agent Review in GLOBAL after SKILLS LAB", () => {
    const { idx, group, item } = find();
    /** The item sits in the GLOBAL group. */
    expect(group?.section).toBe("GLOBAL");
    /** GLOBAL comes after SKILLS LAB. */
    expect(idx).toBeGreaterThan(NAV.findIndex((g) => g.section === "SKILLS LAB"));
    /** The item uses the Users icon. */
    expect(item?.icon).toBe("Users");
    /** The localized label is "Multi-Agent Review". */
    expect(shell.nav["multi-agent"]).toBe("Multi-Agent Review");
    /** The href resolves against the active repo. */
    expect(resolveHref(item!.href, "r1")).toBe("/repos/r1/multi-agent");
  });

  it("SPEC-06 AC-54 marks the item active on the multi-agent routes", () => {
    /** The configure page activates the item. */
    expect(activeKeyFor("/repos/r1/multi-agent")).toBe("multi-agent");
    /** A results page activates the item too. */
    expect(activeKeyFor("/repos/r1/multi-agent/run-1")).toBe("multi-agent");
  });

  it("SPEC-06 AC-54 renders the active item with its label", () => {
    const { item } = find();
    render(<NavItem item={item!} active repoId="r1" label={shell.nav["multi-agent"]} />);
    /** The link points to the multi-agent page of the repo. */
    expect(screen.getByRole("link")).toHaveAttribute("href", "/repos/r1/multi-agent");
    /** The label is visible. */
    expect(screen.getByText("Multi-Agent Review")).toBeInTheDocument();
  });
});
