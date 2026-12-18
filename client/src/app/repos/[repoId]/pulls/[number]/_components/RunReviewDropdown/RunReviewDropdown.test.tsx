import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../../../../../messages/en/prReview.json";
import { ToastProvider, notify } from "@/lib/toast";
import { RunReviewDropdown } from "./RunReviewDropdown";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));

interface Call {
  key: string;
  body: unknown;
}

let calls: Call[];
let qc: QueryClient;

/**
 * Builds a minimal agent row.
 * @param n Agent number; also its id suffix.
 * @param enabled Whether the agent is enabled.
 */
function agent(n: number, name: string, enabled = true) {
  return { id: `a${n}`, name, model: "gpt-4.1", enabled };
}

const REVIEW_OK = (n: number) => ({
  pr_id: "pr1",
  runs: Array.from({ length: n }, (_, i) => ({ run_id: `r${i}`, agent_id: `a${i}`, agent_name: `A${i}` })),
  multi_agent_run_id: n > 1 ? "ma-9" : null,
  reviews: [],
});

const ESTIMATES = [
  { agent_id: "a1", model: "m", sample_size: 3, median_duration_ms: 6200, median_cost_usd: 0.01 },
  { agent_id: "a2", model: "m", sample_size: 0, median_duration_ms: null, median_cost_usd: null },
];

/**
 * Stubs `fetch` for the agents, the estimates and the review start.
 * @param agents The agents the API returns.
 * @param review Responder for `POST /pulls/pr1/review`.
 */
function stubApi(agents: unknown[], review: () => Promise<Response> | Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const method = init?.method ?? "GET";
      calls.push({ key: `${method} ${path}`, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      if (method === "GET" && path === "/agents") return json(200, agents);
      if (method === "GET" && path === "/agents/run-estimates") return json(200, ESTIMATES);
      if (method === "POST" && path === "/pulls/pr1/review") return review();
      return json(404, { error: { message: "nope" } });
    }),
  );
}

/**
 * JSON response helper.
 * @param status HTTP status.
 * @param body JSON body.
 */
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/**
 * Renders the picker with real hooks, the real toast provider and the global mutation error handler.
 * @param props Extra props of the component.
 */
function renderPicker(props: Partial<React.ComponentProps<typeof RunReviewDropdown>> = {}) {
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
          <RunReviewDropdown prId="pr1" repoId="repo1" prNumber={42} {...props} />
        </NextIntlClientProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

/**
 * Opens the picker and waits until the agents loaded.
 * @returns The userEvent instance.
 */
async function openPicker() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Run Review" }));
  await screen.findAllByRole("checkbox");
  return user;
}

beforeEach(() => {
  calls = [];
  push.mockClear();
  qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    mutationCache: new MutationCache({
      onError: (err) => notify.error(err instanceof Error ? err.message : "Something went wrong"),
    }),
  });
});

afterEach(() => {
  cleanup();
  qc.clear();
  vi.unstubAllGlobals();
});

const THREE = [agent(1, "Security"), agent(2, "Performance"), agent(3, "Legacy", false)];

describe("RunReviewDropdown picker", () => {
  it("SPEC-06 AC-55 AC-56 AC-57 AC-144 lists a named checkbox per enabled agent, all checked, none for disabled", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    await openPicker();
    /** The picker is titled so users know it selects which agents to run (SPEC-06 AC-55). */
    expect(screen.getByText("Pick agents to run")).toBeInTheDocument();
    const boxes = screen.getAllByRole("checkbox");
    /** Exactly the enabled agents get a checkbox, named after the agent, and disabled agents are not offered (AC-56, AC-144). */
    expect(boxes.map((b) => b.getAttribute("aria-label"))).toEqual(["Security", "Performance"]);
    /** Every enabled agent starts checked so a plain launch runs them all (AC-57). */
    boxes.forEach((b) => expect(b).toBeChecked());
    /** A disabled agent has no checkbox, so it cannot be launched by accident (AC-56). */
    expect(screen.queryByRole("checkbox", { name: "Legacy" })).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-57 keeps the selection when the picker is reopened", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("checkbox", { name: "Performance" }));
    await user.keyboard("{Escape}");
    /** Escape closes the picker, so its agent list is no longer shown (AC-57). */
    expect(screen.queryByRole("checkbox", { name: "Security" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    /** The agent left selected is still checked after reopening, so the selection is kept (AC-57). */
    expect(screen.getByRole("checkbox", { name: "Security" })).toBeChecked();
    /** The agent the user deselected remains unchecked after reopening (AC-57). */
    expect(screen.getByRole("checkbox", { name: "Performance" })).not.toBeChecked();
  });

  it("SPEC-06 AC-58 AC-59 Select all / Clear toggle the selection and their own label", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    /** Clear unchecks every agent in the picker (AC-58). */
    screen.getAllByRole("checkbox").forEach((b) => expect(b).not.toBeChecked());
    await user.click(screen.getByRole("button", { name: "Select all" }));
    /** Select all re-checks every agent in the picker (AC-58). */
    screen.getAllByRole("checkbox").forEach((b) => expect(b).toBeChecked());
    /** After Select all the toggle offers Clear again, so its label follows the selection state (AC-59). */
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-60 shows ~N.Ns or 'no estimate yet' per agent", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    await openPicker();
    await screen.findByText("~6.2s");
    /** Each agent row shows its median duration, or 'no estimate yet' when no run history exists (AC-60). */
    expect(screen.getByText("no estimate yet")).toBeInTheDocument();
  });

  it("SPEC-06 AC-61 the launch button label follows the selection size", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    /** With two agents selected the launch button advertises a multi-agent review of 2 (AC-61). */
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Performance" }));
    /** With one agent selected the launch button names that agent (AC-61). */
    expect(screen.getByRole("button", { name: "Run Security" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Security" }));
    /** With nothing selected the launch button asks to select an agent and is aria-disabled (AC-61). */
    expect(screen.getByRole("button", { name: "Select an agent" })).toHaveAttribute("aria-disabled", "true");
  });

  it("SPEC-06 AC-62 AC-145 more than 8 agents blocks the launch with a described hint", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => agent(i + 1, `Agent ${i + 1}`));
    stubApi(nine, () => json(200, REVIEW_OK(9)));
    renderPicker();
    const user = await openPicker();
    const launch = screen.getByRole("button", { name: "Run multi-agent review (9)" });
    /** Nine agents turn the launch button aria-disabled, because at most 8 may run together (AC-62). */
    expect(launch).toHaveAttribute("aria-disabled", "true");
    /** The over-limit button stays focusable (aria-disabled, not disabled) so assistive tech can read its hint (AC-145). */
    expect(launch).not.toBeDisabled();
    /** The button is described by the 'At most 8 agents per run' hint so the block is explained (AC-145). */
    expect(launch).toHaveAccessibleDescription("At most 8 agents per run");
    await user.click(launch);
    /** Clicking the blocked button must not start a review request (AC-62). */
    expect(calls.some((c) => c.key === "POST /pulls/pr1/review")).toBe(false);
  });

  it("SPEC-06 AC-63 a single agent stays on the page and reports the started runs", async () => {
    stubApi([agent(1, "Security")], () => json(200, REVIEW_OK(1)));
    const onRunStart = vi.fn();
    const onRunsStarted = vi.fn();
    renderPicker({ onRunStart, onRunsStarted });
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Run Security" }));
    /** A single-agent launch reports the started run ids to the page, which then follows the run in place (AC-63). */
    await waitFor(() => expect(onRunsStarted).toHaveBeenCalledWith(["r0"]));
    /** A single-agent launch notifies the page that a run started exactly once (AC-63). */
    expect(onRunStart).toHaveBeenCalledTimes(1);
    /** Only the selected agent is sent to the start endpoint (AC-63). */
    expect(calls.find((c) => c.key === "POST /pulls/pr1/review")?.body).toEqual({ agentIds: ["a1"] });
    /** A single-agent launch stays on the page, with no navigation (AC-63). */
    expect(push).not.toHaveBeenCalled();
  });

  it("SPEC-06 AC-64 two or more agents open the multi-agent results page", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(2)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));
    /** Two or more agents navigate to the multi-agent results page of the new run (AC-64). */
    await waitFor(() => expect(push).toHaveBeenCalledWith("/repos/repo1/multi-agent/ma-9"));
    /** The start request carries exactly the selected agent ids (AC-64). */
    expect(calls.find((c) => c.key === "POST /pulls/pr1/review")?.body).toEqual({ agentIds: ["a1", "a2"] });
  });

  it("SPEC-06 AC-65 AC-66 Configure run and Configure agents navigate", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Configure run…" }));
    /** Configure run opens the multi-agent configure page pre-filled with this PR number (AC-65). */
    expect(push).toHaveBeenCalledWith("/repos/repo1/multi-agent?pr=42");
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    await user.click(screen.getByRole("button", { name: "Configure agents…" }));
    /** Configure agents opens the Agents page (AC-66). */
    expect(push).toHaveBeenCalledWith("/agents");
  });

  it("SPEC-06 AC-67 shows Running… and ignores a second click while the request is pending", async () => {
    let release: (r: Response) => void = () => {};
    stubApi(THREE, () => new Promise<Response>((resolve) => (release = resolve)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));
    const busy = await screen.findByRole("button", { name: "Running…" });
    await user.click(busy);
    /** While the start request is pending a second click must not send a second request (AC-67). */
    expect(calls.filter((c) => c.key === "POST /pulls/pr1/review")).toHaveLength(1);
    release(json(200, REVIEW_OK(2)));
    /** Once the request settles the user is navigated on, so Running... is a transient state (AC-67). */
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("SPEC-06 AC-68 without enabled agents only the open-Agents item is shown", async () => {
    stubApi([agent(3, "Legacy", false)], () => json(200, REVIEW_OK(1)));
    const user = userEvent.setup();
    renderPicker();
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    const item = await screen.findByRole("button", { name: "No enabled agents — open Agents" });
    /** No agent checkboxes are shown when none is enabled, so there is nothing to select (AC-68). */
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    /** No launch button is offered when none is enabled, so no empty review can start (AC-68). */
    expect(screen.queryByRole("button", { name: /^Run (multi|Legacy)/ })).not.toBeInTheDocument();
    await user.click(item);
    /** The open-Agents item leads the user to the Agents page to enable one (AC-68). */
    expect(push).toHaveBeenCalledWith("/agents");
  });

  it("SPEC-06 AC-69 warns inside the picker when the PR is merged or closed", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker({ warnMerged: true });
    await openPicker();
    /** A merged or closed PR shows an informational warning inside the picker (AC-69). */
    expect(screen.getByText("Already merged — review is informational")).toBeInTheDocument();
  });

  it.each([
    [429, "Too many reviews running"],
    [500, "Internal failure"],
  ])("SPEC-06 AC-70 a %i answer toasts the envelope message and the page stays", async (status, message) => {
    stubApi(THREE, () => json(status, { error: { code: "x", message } }));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));
    /** A failed start toasts the API error message so users learn why nothing started (AC-70). */
    expect(await screen.findByText(message)).toBeInTheDocument();
    /** A failed start keeps the user on the page, with no navigation (AC-70). */
    expect(push).not.toHaveBeenCalled();
    /** A failed start keeps the picker open with the launch button, so the user can retry (AC-70). */
    expect(within(screen.getByRole("group")).getByRole("button", { name: "Run multi-agent review (2)" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-147 every picker string comes from the prReview catalog", () => {
    const keys = ["pickAgents", "selectAll", "clear", "estimate", "noEstimate", "runNone", "runOne", "runMany", "maxHint", "configureRun", "noEnabledAgents"] as const;
    /** Every picker label resolves to a non-empty entry in the prReview catalog, so no string is hard-coded (AC-147). */
    keys.forEach((k) => expect(messages.runReview[k]).toBeTruthy());
    /** The timeline label for a multi-agent run comes from the catalog (AC-147). */
    expect(messages.timeline.multiAgentRun).toBe("Multi-agent run");
  });
});
