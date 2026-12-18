import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MultiAgentColumnStatus } from "@devdigest/shared";
import runs from "../../../../../../../messages/en/runs.json";
import { RunStatusLabel } from "./RunStatusLabel";

const CASES: [MultiAgentColumnStatus, string][] = [
  ["queued", "Queued"],
  ["running", "Running"],
  ["done", "Done"],
  ["failed", "Failed"],
  ["cancelled", "Cancelled"],
];

describe("RunStatusLabel", () => {
  it.each(CASES)("SPEC-06 AC-141 AC-99 shows the %s status as text", (status, text) => {
    render(
      <NextIntlClientProvider locale="en" messages={{ runs }}>
        <RunStatusLabel status={status} />
      </NextIntlClientProvider>,
    );
    /** The status is readable as text, not only through an icon. */
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
