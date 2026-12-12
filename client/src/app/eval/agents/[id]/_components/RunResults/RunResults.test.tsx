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
    expect(items.length).toBeGreaterThan(0);
    const first = (await screen.findByText("Null check case")).closest("li") as HTMLElement;

    /** Expected and actual titles with both locations; the actual title with markup stays text. */
    expect(within(first).getByText("Missing null check")).toBeInTheDocument();
    expect(within(first).getByText("Unchecked <b>value</b>")).toBeInTheDocument();
    expect(first.querySelector("b")).toBeNull();
    expect(within(first).getByText("src/a.ts:10–12")).toBeInTheDocument();
    expect(within(first).getByText("src/a.ts:11–11")).toBeInTheDocument();
    expect(within(first).getByText("passed")).toBeInTheDocument();
    expect(within(first).getByText("3 unlabelled findings")).toBeInTheDocument();
    expect(within(first).getByText("2 invalid citations")).toBeInTheDocument();
    expect(within(first).getByText(/1\.5 s/)).toBeInTheDocument();
    expect(within(first).getByText(/\$0\.01/)).toBeInTheDocument();

    /** Rationale is Markdown: **null** becomes <strong>. */
    expect(within(first).getByText("null").tagName).toBe("STRONG");

    const near = screen.getByText("Near miss case").closest("li") as HTMLElement;
    expect(within(near).getByText("location matched, topic did not")).toBeInTheDocument();
    expect(within(near).getByText("failed")).toBeInTheDocument();

    const err = screen.getByText("Errored case").closest("li") as HTMLElement;
    expect(within(err).getByText("Error: model <i>timeout</i>")).toBeInTheDocument();
    expect(within(err).getByText("error")).toBeInTheDocument();
    expect(err.querySelector("i")).toBeNull();
  });

  it("SPEC-05 AC-98, AC-99, AC-100, AC-104: stores and undoes verdicts and shows reviewed metrics only once one exists", async () => {
    const user = userEvent.setup();
    const cases = twoCases();
    stub.handlers[RUN] = () => json(200, makeRun(cases));
    renderWithProviders(<RunResults runId="r1" />);

    const first = (await screen.findByText("Null check case")).closest("li") as HTMLElement;
    const near = screen.getByText("Near miss case").closest("li") as HTMLElement;
    expect(screen.queryByText(/Reviewed ·/)).not.toBeInTheDocument();
    expect(within(first).queryByRole("button", { name: "Actually correct" })).not.toBeInTheDocument();
    expect(within(near).getByRole("button", { name: "Actually correct" })).toBeInTheDocument();

    const marked = makeRun(
      [makeResult({ pairs: [{ kind: "match", expectation_index: 0, finding_index: 0, verdict: "wrong_issue" }] }), ...cases.slice(1)],
      1,
    );
    stub.handlers[VERDICT] = () => json(200, marked);
    await user.click(within(first).getByRole("button", { name: "Wrong issue" }));

    expect(stub.calls.find((c) => c.key === VERDICT)?.body).toEqual({ result_id: "res1", pair_index: 0, verdict: "wrong_issue" });
    expect(await screen.findAllByText("Reviewed · 1 of 2 pairs")).toHaveLength(2);
    expect(screen.getByText("Reviewed Recall")).toBeInTheDocument();
    expect(within(first).getByRole("button", { name: "Fix the case" })).toBeInTheDocument();

    stub.handlers[VERDICT] = () => json(200, makeRun(cases, 0));
    await user.click(within(first).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(stub.calls.filter((c) => c.key === VERDICT)).toHaveLength(2));
    expect(stub.calls.filter((c) => c.key === VERDICT)[1]?.body).toEqual({ result_id: "res1", pair_index: 0, verdict: null });
    await waitFor(() => expect(screen.queryByText(/Reviewed ·/)).not.toBeInTheDocument());
  });

  it("SPEC-05 AC-99, AC-141: a rejected verdict stays inline in the row", async () => {
    const user = userEvent.setup();
    stub.handlers[RUN] = () => json(200, makeRun(twoCases()));
    stub.handlers[VERDICT] = () => json(422, { error: { code: "validation_error", message: "Pair index out of range" } });
    renderWithProviders(<RunResults runId="r1" />);

    const first = (await screen.findByText("Null check case")).closest("li") as HTMLElement;
    await user.click(within(first).getByRole("button", { name: "Wrong issue" }));

    expect(await within(first).findByRole("alert")).toHaveTextContent("Pair index out of range");
  });
});
