import { describe, it, expect } from "vitest";
import { agentColor, AGENT_PALETTE_SIZE } from "./agent-palette";

describe("agent palette", () => {
  it("SPEC-06 AC-146 gives 8 distinct colours by position", () => {
    const colours = Array.from({ length: AGENT_PALETTE_SIZE }, (_, i) => agentColor(i));
    /** The palette has eight entries. */
    expect(AGENT_PALETTE_SIZE).toBe(8);
    /** Every position gets a different colour. */
    expect(new Set(colours).size).toBe(8);
  });

  it("SPEC-06 AC-146 wraps after the eighth position and has no colour literal", () => {
    /** Position 8 reuses the colour of position 0. */
    expect(agentColor(8)).toBe(agentColor(0));
    /** The colour derives from the theme accent, not from a hex literal. */
    expect(agentColor(3)).toMatch(/var\(--accent\)/);
    /** The colour derives from the theme accent, never from a hex literal (AC-146). */
    expect(agentColor(3)).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});
