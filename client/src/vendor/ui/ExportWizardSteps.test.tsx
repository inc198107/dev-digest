import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ExportWizardSteps } from "./ExportWizardSteps";

const LABELS = ["Target", "Preview", "Configure", "Install"];

describe("ExportWizardSteps", () => {
  it("marks exactly the current step with aria-current=step (AC-150)", () => {
    render(<ExportWizardSteps step={2} labels={LABELS} />);

    /** Behavioural contract: the steps are list items and only the current one is marked. */
    const items = screen.getAllByRole("listitem");
    const current = items.filter((li) => li.getAttribute("aria-current") === "step");
    /** exactly one step is marked current */
    expect(current).toHaveLength(1);
    /** the marked step is the requested one */
    expect(current[0]).toHaveTextContent("Configure");
  });

  it("keeps every label text for completed and upcoming steps", () => {
    render(<ExportWizardSteps step={1} labels={LABELS} />);

    /** Behavioural contract: a checkmark or number never replaces the label text. */
    for (const label of LABELS) expect(screen.getByText(label)).toBeInTheDocument();
  });
});
