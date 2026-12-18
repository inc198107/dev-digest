import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import { EvalStatusLabel } from "./EvalStatusLabel";
import type { EvalStatusKey } from "./constants";

afterEach(cleanup);

const CASES: [EvalStatusKey, string][] = [
  ["passed", "passed"],
  ["failed", "failed"],
  ["error", "error"],
  ["draft", "draft"],
  ["never_run", "never run"],
  ["not_executed", "not executed"],
  ["running", "running"],
  ["done", "done"],
  ["cancelled", "cancelled"],
  ["interrupted", "interrupted"],
];

describe("EvalStatusLabel", () => {
  it("SPEC-05 AC-26 AC-145 every case and run status shows an icon together with its text", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        {CASES.map(([status]) => (
          <EvalStatusLabel key={status} status={status} />
        ))}
        <EvalStatusLabel status="failed" scope="run" />
      </NextIntlClientProvider>,
    );

    for (const [, text] of CASES.filter(([s]) => s !== "failed")) {
      /** The label is the text node's own element and it contains the icon svg. */
      expect(screen.getByText(text).querySelector("svg")).not.toBeNull();
    }
    /** "failed" appears twice: the case label and the run label. */
    const failed = screen.getAllByText("failed");
    /** Both the case label and the run label render for the same failed status. */
    expect(failed).toHaveLength(2);
    failed.forEach((el) => expect(el.querySelector("svg")).not.toBeNull());
  });
});
