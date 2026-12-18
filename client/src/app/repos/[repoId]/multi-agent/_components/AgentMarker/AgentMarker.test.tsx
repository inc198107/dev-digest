import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AgentMarker } from "./AgentMarker";

describe("AgentMarker", () => {
  it("SPEC-06 AC-146 AC-141 shows the agent name as text next to a hidden colour dot", () => {
    render(<AgentMarker name="Security" index={2} />);
    /** The name is text, so the colour is never the only identifier. */
    expect(screen.getByText("Security")).toBeInTheDocument();
    const dot = screen.getByTestId("agent-marker-dot");
    /** The dot is decorative and hidden from assistive technology. */
    expect(dot).toHaveAttribute("aria-hidden", "true");
    /** Position 2 selects the third palette hue (2 * 45 degrees). */
    expect(dot.style.background).toContain("90");
  });
});
