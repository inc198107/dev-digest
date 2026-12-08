import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextOutlineGroup } from "@devdigest/shared";
import messages from "../../../../messages/en/context.json";
import { SerializesAsPreview } from "./SerializesAsPreview";

afterEach(cleanup);

const OUTLINE: ContextOutlineGroup[] = [
  { type: "docs", heading: "Project docs", tokens: 1250, paths: ["docs/b.md", "docs/a.md"] },
  { type: "adr", heading: "Project adr", tokens: 40, paths: ["adr/0001.md"] },
];

/**
 * @param outline Groups to show.
 * @returns The render result.
 */
function renderPreview(outline: ContextOutlineGroup[]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context: messages }}>
      <SerializesAsPreview outline={outline} />
    </NextIntlClientProvider>,
  );
}

describe("SerializesAsPreview", () => {
  it("SPEC-03 AC-29 AC-30 AC-31 AC-38 AC-39: one named region with one pre, plain lines, subtotal beside the heading, API text as sent", () => {
    renderPreview(OUTLINE);
    const region = screen.getByRole("region", { name: "Serializes as" });
    const pres = region.querySelectorAll("pre");
    expect(pres).toHaveLength(1);
    const pre = pres[0] as HTMLElement;

    const lines = Array.from(pre.children).map((line) => line.firstElementChild?.textContent ?? line.textContent);
    expect(lines).toEqual([
      "## Project context",
      "### Project docs",
      "- docs/b.md",
      "- docs/a.md",
      "### Project adr",
      "- adr/0001.md",
    ]);

    const headingLine = within(pre).getByText("### Project docs");
    expect(headingLine.textContent).toBe("### Project docs");
    expect(headingLine.nextElementSibling).toHaveTextContent("≈ 1.3K tokens");
    expect(within(pre).getByText("### Project adr").nextElementSibling).toHaveTextContent("≈ 40 tokens");
    expect(pre.textContent).not.toContain("team's project rules");
    expect(pre.querySelector("a, code, strong, em")).toBeNull();
  });

  it("SPEC-03 AC-32: renders nothing for an empty outline", () => {
    const { container } = renderPreview([]);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("region", { name: "Serializes as" })).not.toBeInTheDocument();
  });
});
