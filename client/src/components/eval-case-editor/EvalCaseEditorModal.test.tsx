/**
 * Covers:
 * - fields, frozen input, last result, Escape closes (AC-39, AC-40, AC-52, AC-146, AC-147)
 * - JSON validation, skeleton, save and a Save 422 inline (AC-41..44, AC-141)
 * - a 409 or 422 on Confirm of a draft shows inline in the editor and raises no toast (AC-141)
 * - saving, draft banner and Confirm, Run case blockers (AC-47..51, AC-55, AC-74)
 * - focus returns to the opener when the editor closes on Escape (AC-146)
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCase } from "@devdigest/shared";
import messages from "../../../messages/en/eval.json";
import { Providers } from "@/lib/providers";
import { EvalCaseEditorModal } from "./EvalCaseEditorModal";

const CASE: EvalCase = {
  id: "c1",
  owner_kind: "agent",
  owner_id: "a1",
  agent_id: "a1",
  name: "stripe-key-leak",
  type: "must_find",
  status: "active",
  input_diff: "+<script>alert(1)</script>\n+<img src=x onerror=alert(2)>",
  input_files: ["src/config.ts"],
  input_meta: {
    number: 482,
    repo_full_name: "acme/payments-api",
    title: "Add <i>Stripe</i>",
    body: "Body with <b>markup</b>",
    head_sha: "abc1234",
  },
  expected_output: [{ file: "src/config.ts", start_line: 12, end_line: 12, category: "security", must_mention: ["secret"] }],
  notes: "a note",
  source_finding_id: null,
  created_at: "2026-12-12T09:00:00Z",
  updated_at: "2026-12-12T09:00:00Z",
  last_result: {
    run_id: "r0",
    ran_at: "2026-12-12T09:30:00Z",
    status: "passed",
    expected: 1,
    matched: 1,
    near_misses: 2,
    duration_ms: 1800,
    cost_usd: 0.02,
  },
};

let calls: { key: string; body: unknown }[];
let handlers: Record<string, () => Response>;

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * @param overrides Fields of the base case to change.
 * @returns The stubbed GET /eval-cases/c1 response.
 */
function serveCase(overrides: Partial<EvalCase> = {}) {
  handlers["GET /eval-cases/c1"] = () => json(200, { ...CASE, ...overrides });
}

beforeEach(() => {
  calls = [];
  handlers = {
    "GET /agents/a1/eval-runs": () =>
      json(200, { runs: [], headline: null, previous: null, deltas: null, trend: [], last_known_cost_usd: null }),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return handlers[key]?.() ?? json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** @returns The close spy and the user-event instance. */
async function renderEditor() {
  const onClose = vi.fn();
  const user = userEvent.setup();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalCaseEditorModal caseId="c1" agentId="a1" onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("dialog", { name: "Eval case · stripe-key-leak" });
  return { onClose, user };
}

/** @returns The Expected output textarea. */
const expectedBox = () => screen.getByRole("textbox", { name: "Expected output (JSON)" });

describe("EvalCaseEditorModal", () => {
  it("SPEC-05 AC-39 AC-40 AC-52 AC-147 AC-146 shows fields, type label, frozen input as text, last result and closes on Escape", async () => {
    serveCase();
    const { onClose, user } = await renderEditor();

    /** the editor shows the case name as an editable field (AC-39) */
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("stripe-key-leak");
    /** the editor shows the case notes as an editable field (AC-39) */
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("a note");
    /** expected output is shown as pretty-printed JSON the user can edit (AC-39) */
    expect(expectedBox()).toHaveValue(JSON.stringify(CASE.expected_output, null, 2));
    /** the case type is labelled so the user knows what the case asserts (AC-40) */
    expect(screen.getByText("must find")).toBeInTheDocument();

    /** HTML-like diff text is text, not markup. */
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    /** the injected markup is never rendered as an element, so the diff cannot run HTML (AC-147) */
    expect(document.querySelector("img[src='x']")).toBeNull();
    await user.click(screen.getByRole("button", { name: "PR meta" }));
    /** the PR body is shown as plain text, not markup (AC-147) */
    expect(screen.getByText("Body with <b>markup</b>")).toBeInTheDocument();
    /** the PR title is shown as plain text, not markup (AC-147) */
    expect(screen.getByText("Add <i>Stripe</i>")).toBeInTheDocument();
    /** the PR number is shown in the frozen input meta (AC-40) */
    expect(screen.getByText("482")).toBeInTheDocument();
    /** the repository full name is shown in the frozen input meta (AC-40) */
    expect(screen.getByText("acme/payments-api")).toBeInTheDocument();
    /** the head sha is shown in the frozen input meta (AC-40) */
    expect(screen.getByText("abc1234")).toBeInTheDocument();

    /** the last result status is shown (AC-52) */
    expect(screen.getByText("passed")).toBeInTheDocument();
    /** the last result shows expected versus matched counts (AC-52) */
    expect(screen.getByText("expected 1 · matched 1")).toBeInTheDocument();
    /** the last result shows the near-miss count (AC-52) */
    expect(screen.getByText("2 near-misses")).toBeInTheDocument();
    /** the last result shows the run duration (AC-52) */
    expect(screen.getByText("1.8 s")).toBeInTheDocument();
    /** the last result shows the run cost (AC-52) */
    expect(screen.getByText("$0.02")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    /** Escape closes the editor (AC-146) */
    expect(onClose).toHaveBeenCalled();
  });

  it("SPEC-05 AC-41 AC-42 AC-43 AC-44 AC-141 validates the JSON, adds a skeleton, saves and shows a 422 inline", async () => {
    serveCase();
    handlers["PUT /eval-cases/c1"] = () =>
      json(422, { error: { code: "validation_error", message: "Expectation 2: end_line must be ≥ start_line" } });
    const { user } = await renderEditor();
    const save = screen.getByRole("button", { name: "Save" });
    const skeleton = screen.getByRole("button", { name: "Finding skeleton" });

    /** Unchanged and valid: nothing to save, the skeleton is available. */
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    /** an unchanged case leaves Save disabled (AC-43) */
    expect(save).toBeDisabled();
    /** the skeleton button is available while the JSON is valid (AC-42) */
    expect(skeleton).toBeEnabled();

    fireEvent.change(expectedBox(), { target: { value: "[{" } });
    /** broken JSON is flagged to the user (AC-41) */
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    /** invalid JSON keeps Save disabled so a broken expectation is never stored (AC-41) */
    expect(save).toBeDisabled();
    /** invalid JSON disables the skeleton button because nothing can be appended (AC-42) */
    expect(skeleton).toBeDisabled();

    fireEvent.change(expectedBox(), { target: { value: "{}" } });
    /** valid JSON that is not an array also disables the skeleton button (AC-42) */
    expect(skeleton).toBeDisabled();

    fireEvent.change(expectedBox(), { target: { value: JSON.stringify(CASE.expected_output) } });
    /** restoring the original value leaves nothing to save (AC-43) */
    expect(save).toBeDisabled();

    await user.click(skeleton);
    const next = JSON.parse((expectedBox() as HTMLTextAreaElement).value) as unknown[];
    /** the skeleton appends exactly one expectation (AC-42) */
    expect(next).toHaveLength(2);
    /** the appended expectation is a blank finding the user can fill in (AC-42) */
    expect(next[1]).toEqual({ file: "", start_line: 1, end_line: 1, category: "bug", must_mention: [] });
    /** the edit makes the case dirty so Save is enabled (AC-43) */
    expect(save).toBeEnabled();

    await user.click(save);
    /** a 422 from the API is shown inline in the editor (AC-141) */
    expect(await screen.findByRole("alert")).toHaveTextContent("Expectation 2: end_line must be ≥ start_line");
    const put = calls.find((c) => c.key === "PUT /eval-cases/c1");
    /** the save sent the case's current name and notes (AC-44) */
    expect(put?.body).toMatchObject({ name: "stripe-key-leak", notes: "a note" });
  });

  it("SPEC-05 AC-47 saving an edit sends the parsed JSON and refreshes the agent's case list", async () => {
    serveCase();
    handlers["PUT /eval-cases/c1"] = () => json(200, { ...CASE, name: "renamed" });
    handlers["GET /agents/a1/eval-cases"] = () => json(200, []);
    const { user } = await renderEditor();

    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "renamed");
    await user.click(screen.getByRole("button", { name: "Save" }));

    /** saving sends a PUT for the case (AC-47) */
    await waitFor(() => expect(calls.some((c) => c.key === "PUT /eval-cases/c1")).toBe(true));
    /** the PUT carries the edited name and the parsed expected JSON (AC-47) */
    expect(calls.find((c) => c.key === "PUT /eval-cases/c1")?.body).toEqual({
      name: "renamed",
      notes: "a note",
      expected_output: CASE.expected_output,
    });
    /** the editor re-renders with the saved name (AC-47) */
    expect(await screen.findByRole("dialog", { name: "Eval case · renamed" })).toBeInTheDocument();
  });

  it("SPEC-05 AC-48 AC-49 AC-50 a draft shows its banner, blocks Run case with a described hint and Confirm activates it", async () => {
    serveCase({ status: "draft", type: "must_not_flag", expected_output: [] });
    const { user } = await renderEditor();

    /** a draft negative case shows its seeded-from-dismissed-finding banner (AC-48) */
    expect(screen.getByText("Negative case · seeded from a dismissed finding")).toBeInTheDocument();
    const run = screen.getByRole("button", { name: "Run case" });
    /** a draft blocks Run case without hiding the button (AC-49) */
    expect(run).toHaveAttribute("aria-disabled", "true");
    /** the hint tells the user to confirm the draft first (AC-49) */
    expect(run).toHaveAttribute("title", "Confirm the draft first");
    /** the same hint is exposed to assistive tech (AC-49) */
    expect(run).toHaveAccessibleDescription("Confirm the draft first");
    await user.click(run);
    /** clicking the blocked Run case starts no run (AC-49) */
    expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(false);

    handlers["POST /eval-cases/c1/confirm"] = () => json(200, { ...CASE, status: "active", expected_output: [] });
    handlers["GET /agents/a1/eval-cases"] = () => json(200, []);
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    /** confirming activates the draft so the banner disappears (AC-50) */
    await waitFor(() => expect(screen.queryByText(/seeded from a dismissed finding/)).not.toBeInTheDocument());
    /** an active case no longer offers Confirm (AC-50) */
    expect(screen.queryByRole("button", { name: "Confirm" })).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-51 AC-55 unsaved edits block Run case with 'Save first'; a clean case runs just itself", async () => {
    serveCase();
    handlers["POST /agents/a1/eval-runs"] = () => json(202, { id: "r1", agent_id: "a1" });
    const { user } = await renderEditor();
    const run = screen.getByRole("button", { name: "Run case" });
    /** a clean case can run (AC-55) */
    expect(run).not.toHaveAttribute("aria-disabled");

    const name = screen.getByRole("textbox", { name: "Name" });
    await user.type(name, "x");
    /** unsaved edits block Run case (AC-51) */
    expect(run).toHaveAttribute("aria-disabled", "true");
    /** the blocked button tells the user to save first (AC-51) */
    expect(run).toHaveAccessibleDescription("Save first");
    await user.click(run);
    /** the blocked Run case starts no run (AC-51) */
    expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(false);

    await user.type(name, "{Backspace}");
    /** undoing the edit makes the case clean and runnable again (AC-51) */
    expect(run).not.toHaveAttribute("aria-disabled");
    await user.click(run);

    /** running a clean case posts an eval run (AC-55) */
    await waitFor(() => expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(true));
    /** the run is limited to this one case (AC-55) */
    expect(calls.find((c) => c.key === "POST /agents/a1/eval-runs")?.body).toEqual({ case_ids: ["c1"] });
  });

  it("SPEC-05 AC-74 a running run of the agent blocks Run case with 'A run is in progress'", async () => {
    serveCase();
    handlers["GET /agents/a1/eval-runs"] = () =>
      json(200, {
        runs: [{ id: "r9", agent_id: "a1", status: "running", cases_total: 5, cases_done: 1 }],
        headline: null,
        previous: null,
        deltas: null,
        trend: [],
        last_known_cost_usd: null,
      });
    const { user } = await renderEditor();
    const run = screen.getByRole("button", { name: "Run case" });

    /** a running run of the agent tells the user a run is in progress (AC-74) */
    await waitFor(() => expect(run).toHaveAccessibleDescription("A run is in progress"));
    /** the running run blocks Run case (AC-74) */
    expect(run).toHaveAttribute("aria-disabled", "true");
    await user.click(run);
    /** the blocked Run case starts no second run (AC-74) */
    expect(calls.some((c) => c.key === "POST /agents/a1/eval-runs")).toBe(false);
  });

  it.each([
    [409, "conflict", "The case is already confirmed"],
    [422, "validation_error", "Expectation 1: category must not be empty"],
  ])("SPEC-05 AC-141 a %i on Confirm of a draft shows inline in the editor and raises no toast", async (status, code, message) => {
    serveCase({ status: "draft", type: "must_not_flag", expected_output: [] });
    handlers["POST /eval-cases/c1/confirm"] = () => json(status, { error: { code, message } });
    const user = userEvent.setup();
    render(
      <Providers>
        <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
          <EvalCaseEditorModal caseId="c1" agentId="a1" onClose={vi.fn()} />
        </NextIntlClientProvider>
      </Providers>,
    );
    await screen.findByRole("dialog", { name: "Eval case · stripe-key-leak" });
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    /** the message is shown once, inside the editor's alert */
    const alert = await screen.findByRole("alert");
    /** the API error message is shown to the user in the alert (AC-141) */
    expect(alert).toHaveTextContent(message);
    /** the message appears exactly once, not duplicated by a toast (AC-141) */
    expect(screen.getAllByText(message)).toHaveLength(1);
    /** and no toast (role status) carries it */
    expect(screen.queryAllByRole("status").some((el) => el.textContent?.includes(message))).toBe(false);
  });

  it("SPEC-05 AC-146 focus returns to the opener button when the editor closes", async () => {
    serveCase();
    const user = userEvent.setup();
    /** @returns An opener button and the editor it toggles. */
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open editor</button>
          {open && <EvalCaseEditorModal caseId="c1" agentId="a1" onClose={() => setOpen(false)} />}
        </>
      );
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
          <Harness />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    const opener = screen.getByRole("button", { name: "Open editor" });
    await user.click(opener);
    await screen.findByRole("dialog", { name: "Eval case · stripe-key-leak" });
    await user.keyboard("{Escape}");

    /** the dialog is gone and the opener has focus again */
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    /** focus returns to the button that opened the editor (AC-146) */
    expect(opener).toHaveFocus();
  });
});
