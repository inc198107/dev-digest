import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunResults } from "./RunResults";
import { installFetch, json, makeResult, makeRun, renderWithProviders, stub } from "./test-helpers";

const RUN = "GET /eval-runs/r1";
const VERDICT = "PUT /eval-runs/r1/verdicts";

/**
 * @returns Two cases: a passed match case and an error case with a near-miss-free empty pair list.
 */
function twoCases() {
  const nearMiss = makeResult({
    id: "res2",
    position: 1,
    case_name: "Near miss case",
    status: "failed",
    pairs: [{ kind: "near_miss", expectation_index: 0, finding_index: 0, verdict: null }],
  });
  const errored = makeResult({
    id: "res3",
    position: 2,
    case_name: "Errored case",
    status: "error",
    error: "model <i>timeout</i>",
    findings: [],
    pairs: [],
    cost_usd: null,
    duration_ms: null,
  });
  return [makeResult(), nearMiss, errored];
}

beforeEach(installFetch);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RunResults", () => {
  it("SPEC-05 AC-96, AC-145, AC-147: shows status, pairs, counts and renders untrusted text safely", async () => {
    stub.handlers[RUN] = () => json(200, makeRun(twoCases()));
    renderWithProviders(<RunResults runId="r1" />);

    const items = await screen.findAllByRole("listitem");
    /** The run results render as a list of cases (AC-96) */
    expect(items.length).toBeGreaterThan(0);
    const first = (await screen.findByText("Null check case")).closest("li") as HTMLElement;

    /** Expected and actual titles with both locations; the actual title with markup stays text. */
    expect(within(first).getByText("Missing null check")).toBeInTheDocument();
    /** Untrusted finding text is shown verbatim as text (AC-147) */
    expect(within(first).getByText("Unchecked <b>value</b>")).toBeInTheDocument();
    /** Markup inside untrusted text is never turned into elements (AC-147) */
    expect(first.querySelector("b")).toBeNull();
    /** The expected location is shown with its line range (AC-96) */
    expect(within(first).getByText("src/a.ts:10–12")).toBeInTheDocument();
    /** The actual finding location is shown with its line range (AC-96) */
    expect(within(first).getByText("src/a.ts:11–11")).toBeInTheDocument();
    /** The case status is shown as text (AC-96) */
    expect(within(first).getByText("passed")).toBeInTheDocument();
    /** The count of unlabelled findings is shown (AC-145) */
    expect(within(first).getByText("3 unlabelled findings")).toBeInTheDocument();
    /** The count of invalid citations is shown (AC-145) */
    expect(within(first).getByText("2 invalid citations")).toBeInTheDocument();
    /** The case duration is shown (AC-96) */
    expect(within(first).getByText(/1\.5 s/)).toBeInTheDocument();
    /** The case cost is shown in USD (AC-96) */
    expect(within(first).getByText(/\$0\.01/)).toBeInTheDocument();

    /** Rationale is Markdown: **null** becomes <strong>. */
    expect(within(first).getByText("null").tagName).toBe("STRONG");

    const near = screen.getByText("Near miss case").closest("li") as HTMLElement;
    /** A near-miss pair is explained in words (AC-96) */
    expect(within(near).getByText("location matched, topic did not")).toBeInTheDocument();
    /** A near-miss case is marked as failed (AC-96) */
    expect(within(near).getByText("failed")).toBeInTheDocument();

    const err = screen.getByText("Errored case").closest("li") as HTMLElement;
    /** A case error is shown as text, never as markup (AC-147) */
    expect(within(err).getByText("Error: model <i>timeout</i>")).toBeInTheDocument();
    /** An errored case is marked as error (AC-96) */
    expect(within(err).getByText("error")).toBeInTheDocument();
    /** Markup inside an error message is never turned into elements (AC-147) */
    expect(err.querySelector("i")).toBeNull();
  });

  it("SPEC-05 AC-98, AC-99, AC-100, AC-104: stores and undoes verdicts and shows reviewed metrics only once one exists", async () => {
    const user = userEvent.setup();
    const cases = twoCases();
    stub.handlers[RUN] = () => json(200, makeRun(cases));
    renderWithProviders(<RunResults runId="r1" />);

    const first = (await screen.findByText("Null check case")).closest("li") as HTMLElement;
    const near = screen.getByText("Near miss case").closest("li") as HTMLElement;
    /** Reviewed metrics are hidden until a verdict exists (AC-104) */
    expect(screen.queryByText(/Reviewed ·/)).not.toBeInTheDocument();
    /** A pair that is not a near-miss offers no Actually correct verdict (AC-98) */
    expect(within(first).queryByRole("button", { name: "Actually correct" })).not.toBeInTheDocument();
    /** A near-miss pair offers the Actually correct verdict (AC-98) */
    expect(within(near).getByRole("button", { name: "Actually correct" })).toBeInTheDocument();

    const marked = makeRun(
      [makeResult({ pairs: [{ kind: "match", expectation_index: 0, finding_index: 0, verdict: "wrong_issue" }] }), ...cases.slice(1)],
      1,
    );
    stub.handlers[VERDICT] = () => json(200, marked);
    await user.click(within(first).getByRole("button", { name: "Wrong issue" }));

    /** Marking a pair stores its verdict by result and pair index (AC-99) */
    expect(stub.calls.find((c) => c.key === VERDICT)?.body).toEqual({ result_id: "res1", pair_index: 0, verdict: "wrong_issue" });
    /** Reviewed progress appears once a verdict exists (AC-104) */
    expect(await screen.findAllByText("Reviewed · 1 of 2 pairs")).toHaveLength(2);
    /** Reviewed metrics appear once a verdict exists (AC-104) */
    expect(screen.getByText("Reviewed Recall")).toBeInTheDocument();
    /** A pair with a verdict offers Fix the case (AC-100) */
    expect(within(first).getByRole("button", { name: "Fix the case" })).toBeInTheDocument();

    stub.handlers[VERDICT] = () => json(200, makeRun(cases, 0));
    await user.click(within(first).getByRole("button", { name: "Undo" }));
    /** Undo sends a second verdict request (AC-99) */
    await waitFor(() => expect(stub.calls.filter((c) => c.key === VERDICT)).toHaveLength(2));
    /** Undo clears the verdict by sending null (AC-99) */
    expect(stub.calls.filter((c) => c.key === VERDICT)[1]?.body).toEqual({ result_id: "res1", pair_index: 0, verdict: null });
    /** Reviewed metrics disappear again once the last verdict is undone (AC-104) */
    await waitFor(() => expect(screen.queryByText(/Reviewed ·/)).not.toBeInTheDocument());
  });

  it("SPEC-05 AC-99, AC-141: a rejected verdict stays inline in the row", async () => {
    const user = userEvent.setup();
    stub.handlers[RUN] = () => json(200, makeRun(twoCases()));
    stub.handlers[VERDICT] = () => json(422, { error: { code: "validation_error", message: "Pair index out of range" } });
    renderWithProviders(<RunResults runId="r1" />);

    const first = (await screen.findByText("Null check case")).closest("li") as HTMLElement;
    await user.click(within(first).getByRole("button", { name: "Wrong issue" }));

    /** A rejected verdict is shown inline in the row (AC-141) */
    expect(await within(first).findByRole("alert")).toHaveTextContent("Pair index out of range");
  });
});
