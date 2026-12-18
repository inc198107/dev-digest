import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { EvalCase, FindingRecord } from "@devdigest/shared";
import evalMessages from "../../../../../../../../../../messages/en/eval.json";
import prMessages from "../../../../../../../../../../messages/en/prReview.json";
import { api } from "@/lib/api";
import { ToastProvider, notify } from "@/lib/toast";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { FindingCard } from "../../FindingCard";

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A live key is committed.",
  suggestion: null,
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: "2026-12-12T09:00:00Z",
  dismissed_at: null,
  eval_case_id: null,
};

const CASE: EvalCase = {
  id: "c1",
  owner_kind: "agent",
  owner_id: "a1",
  agent_id: "a1",
  name: "Hardcoded Stripe secret key",
  type: "must_find",
  status: "active",
  input_diff: "+x",
  input_files: ["src/config.ts"],
  input_meta: { number: 1, repo_full_name: "acme/api", title: "t", body: "b", head_sha: "abc" },
  expected_output: [{ file: "src/config.ts", start_line: 11, end_line: 11, category: "security", must_mention: [] }],
  notes: null,
  source_finding_id: "f1",
  created_at: "2026-12-12T09:00:00Z",
  updated_at: "2026-12-12T09:00:00Z",
  last_result: null,
};

let calls: string[];
let handlers: Record<string, () => Response | Promise<Response>>;
let stored: FindingRecord;

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  stored = FINDING;
  push.mockClear();
  handlers = {
    "GET /harness": () => json(200, stored),
    "GET /agents/a1/eval-runs": () =>
      json(200, { runs: [], headline: null, previous: null, deltas: null, trend: [], last_known_cost_usd: null }),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      calls.push(key);
      return handlers[key]?.() ?? json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/**
 * Re-reads the finding from the stubbed "reviews" query, as the PR page does after a mutation.
 * @param props.agentId The agent id passed to the card.
 * @returns The card, or nothing while loading.
 */
function Harness({ agentId }: { agentId?: string | null }) {
  const { data } = useQuery({ queryKey: ["reviews", "pr1"], queryFn: () => api.get<FindingRecord>("/harness") });
  return data ? <FindingCard f={data} defaultExpanded agentId={agentId} /> : null;
}

/**
 * @param agentId Agent id for the card; `undefined` renders the card without an agent.
 * @returns The user-event instance.
 */
function mount(agentId: string | null | undefined = "a1") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: new MutationCache({
      onError: (err, _v, _c, mutation) => {
        if (mutation.meta?.skipToast?.(err)) return;
        notify.error(err instanceof Error ? err.message : "Something went wrong");
      },
    }),
  });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <NextIntlClientProvider locale="en" messages={{ eval: evalMessages, prReview: prMessages }}>
          <Harness agentId={agentId} />
        </NextIntlClientProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe("EvalCaseAction", () => {
  /** SPEC-05 AC-1 and AC-2: shown only when the review has an agent. */
  it("SPEC-05 AC-1, AC-2: shows the action with an agent and hides it without one", async () => {
    mount("a1");
    /** with an agent the finding offers a Turn into eval case action (AC-1) */
    expect(await screen.findByRole("button", { name: "Turn into eval case" })).toBeInTheDocument();
    cleanup();
    mount(null);
    await screen.findByText("Hardcoded Stripe secret key");
    /** without an agent the action is not offered (AC-2) */
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
  });

  /** SPEC-05 AC-3: an undecided finding gets an aria-disabled, described, inert button. */
  it("SPEC-05 AC-3: blocks an undecided finding with aria-disabled and a description", async () => {
    stored = { ...FINDING, accepted_at: null };
    const user = mount();
    const btn = await screen.findByRole("button", { name: "Turn into eval case" });
    /** an undecided finding cannot be turned into a case, so the button is aria-disabled (AC-3) */
    expect(btn).toHaveAttribute("aria-disabled", "true");
    /** assistive technology is told to accept or dismiss the finding first (AC-3) */
    expect(btn).toHaveAccessibleDescription("Accept or dismiss this finding first");
    /** the same reason is available as a tooltip (AC-3) */
    expect(btn).toHaveAttribute("title", "Accept or dismiss this finding first");
    await user.click(btn);
    /** clicking the blocked button creates no eval case (AC-3) */
    expect(calls).not.toContain("POST /findings/f1/eval-case");
  });

  /** SPEC-05 AC-5, AC-17: the toast offers Open and Undo; Open navigates to the case. */
  it("SPEC-05 AC-5, AC-17: toasts Open and Undo and Open navigates to the case", async () => {
    handlers["POST /findings/f1/eval-case"] = () => json(201, CASE);
    const user = mount();
    await user.click(await screen.findByRole("button", { name: "Turn into eval case" }));
    /** a successful creation is confirmed with a toast (AC-5) */
    expect(await screen.findByText("Eval case created")).toBeInTheDocument();
    /** the toast offers Undo (AC-5) */
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open" }));
    /** Open takes the user to the new case in the agent Evals tab (AC-17) */
    expect(push).toHaveBeenCalledWith("/agents/a1?tab=evals&case=c1");
  });

  /** SPEC-05 AC-18, AC-19: Undo deletes the case and the action comes back after the refetch. */
  it("SPEC-05 AC-18, AC-19: Undo sends DELETE and the action returns", async () => {
    handlers["POST /findings/f1/eval-case"] = () => {
      stored = { ...FINDING, eval_case_id: "c1" };
      return json(201, CASE);
    };
    handlers["DELETE /eval-cases/c1"] = () => {
      stored = FINDING;
      return new Response(null, { status: 204 });
    };
    const user = mount();
    await user.click(await screen.findByRole("button", { name: "Turn into eval case" }));
    /** a successful creation is confirmed with a toast (AC-18) */
    expect(await screen.findByText("Eval case created")).toBeInTheDocument();
    /** once created, the finding shows an In eval set link instead of the action (AC-18) */
    expect(await screen.findByRole("link", { name: "In eval set" })).toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Undo" }));
    /** Undo deletes the created case (AC-18) */
    await waitFor(() => expect(calls).toContain("DELETE /eval-cases/c1"));
    /** after Undo the Turn into eval case action is available again (AC-19) */
    expect(await screen.findByRole("button", { name: "Turn into eval case" })).toBeInTheDocument();
  });

  /** SPEC-05 AC-7: a draft opens the editor with Confirm. */
  it("SPEC-05 AC-7: a draft case opens the case editor with Confirm", async () => {
    stored = { ...FINDING, accepted_at: null, dismissed_at: "2026-12-12T09:00:00Z" };
    const draft = { ...CASE, type: "must_not_flag", status: "draft" } as EvalCase;
    handlers["POST /findings/f1/eval-case"] = () => json(201, draft);
    handlers["GET /eval-cases/c1"] = () => json(200, draft);
    const user = mount();
    await user.click(await screen.findByRole("button", { name: "Turn into eval case" }));
    const dialog = await screen.findByRole("dialog");
    /** a draft case opens the case editor, where it can be confirmed (AC-7) */
    expect(await within(dialog).findByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  /** SPEC-05 AC-15: while the POST is in flight the button is disabled and a second click sends nothing. */
  it("SPEC-05 AC-15: keeps the button disabled while the request is in flight", async () => {
    let release: (r: Response) => void = () => {};
    handlers["POST /findings/f1/eval-case"] = () => new Promise<Response>((res) => (release = res));
    const user = mount();
    await user.click(await screen.findByRole("button", { name: "Turn into eval case" }));
    const busy = await screen.findByRole("button", { name: "Creating…" });
    /** while the request is in flight the button is disabled (AC-15) */
    expect(busy).toBeDisabled();
    await user.click(busy);
    /** a second click while in flight sends no duplicate request (AC-15) */
    expect(calls.filter((c) => c === "POST /findings/f1/eval-case")).toHaveLength(1);
    release(json(201, CASE));
  });

  /** SPEC-05 AC-16, AC-17: an existing case replaces the button with a link to it. */
  it("SPEC-05 AC-16, AC-17: shows In eval set as a link to the case", async () => {
    stored = { ...FINDING, eval_case_id: "c9" };
    mount();
    const link = await screen.findByRole("link", { name: "In eval set" });
    /** an existing case is shown as a link to it in the Evals tab (AC-16) */
    expect(link).toHaveAttribute("href", "/agents/a1?tab=evals&case=c9");
    /** an existing case replaces the create button, so no duplicate can be made (AC-17) */
    expect(screen.queryByRole("button", { name: "Turn into eval case" })).not.toBeInTheDocument();
  });

  /** SPEC-05 AC-141: a 422 shows the envelope message inline, without a toast. */
  it("SPEC-05 AC-141: shows a 422 message inline under the button", async () => {
    handlers["POST /findings/f1/eval-case"] = () =>
      json(422, { error: { code: "validation_error", message: "The stored diff is empty" } });
    const user = mount();
    await user.click(await screen.findByRole("button", { name: "Turn into eval case" }));
    /** a 422 is shown inline under the button with the server message (AC-141) */
    expect(await screen.findByRole("alert")).toHaveTextContent("The stored diff is empty");
  });

  /** SPEC-05 AC-150: a 404 goes to the global toast and is not repeated inline. */
  it("SPEC-05 AC-150: a 404 shows an error toast with the envelope message and no inline message", async () => {
    handlers["POST /findings/f1/eval-case"] = () =>
      json(404, { error: { code: "not_found", message: "Agent not found" } });
    const user = mount();
    await user.click(await screen.findByRole("button", { name: "Turn into eval case" }));
    /** a 404 shows the server message in an error toast (AC-150) */
    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
    /** a 404 is not repeated as an inline message (AC-150) */
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
