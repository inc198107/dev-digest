import { describe, it, expect } from "vitest";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

describe("app-shell nav", () => {
  it("SPEC-05 AC-124 activeKeyFor maps /eval routes to eval and keeps /agents on agents", () => {
    /** The dashboard and its nested routes highlight the Eval item. */
    expect(activeKeyFor("/eval")).toBe("eval");
    expect(activeKeyFor("/eval/agents/x")).toBe("eval");
    /** The agent editor is not captured by the eval prefix. */
    expect(activeKeyFor("/agents/x")).toBe("agents");
  });

  it("SPEC-05 AC-123 SKILLS LAB lists eval right after conventions, linking to /eval", () => {
    const group = NAV.find((g) => g.section === "SKILLS LAB")!;
    const keys = group.items.map((i) => i.key);
    /** The eval item follows conventions directly. */
    expect(keys[keys.indexOf("conventions") + 1]).toBe("eval");
    expect(group.items.find((i) => i.key === "eval")?.href).toBe("/eval");
  });
});
