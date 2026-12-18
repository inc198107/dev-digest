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
    expect(screen.getByText("Pick agents to run")).toBeInTheDocument();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes.map((b) => b.getAttribute("aria-label"))).toEqual(["Security", "Performance"]);
    boxes.forEach((b) => expect(b).toBeChecked());
    expect(screen.queryByRole("checkbox", { name: "Legacy" })).not.toBeInTheDocument();
  });

  it("SPEC-06 AC-57 keeps the selection when the picker is reopened", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("checkbox", { name: "Performance" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("checkbox", { name: "Security" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    expect(screen.getByRole("checkbox", { name: "Security" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Performance" })).not.toBeChecked();
  });

  it("SPEC-06 AC-58 AC-59 Select all / Clear toggle the selection and their own label", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    screen.getAllByRole("checkbox").forEach((b) => expect(b).not.toBeChecked());
    await user.click(screen.getByRole("button", { name: "Select all" }));
    screen.getAllByRole("checkbox").forEach((b) => expect(b).toBeChecked());
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-60 shows ~N.Ns or 'no estimate yet' per agent", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    await openPicker();
    await screen.findByText("~6.2s");
    expect(screen.getByText("no estimate yet")).toBeInTheDocument();
  });

  it("SPEC-06 AC-61 the launch button label follows the selection size", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    expect(screen.getByRole("button", { name: "Run multi-agent review (2)" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Performance" }));
    expect(screen.getByRole("button", { name: "Run Security" })).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Security" }));
    expect(screen.getByRole("button", { name: "Select an agent" })).toHaveAttribute("aria-disabled", "true");
  });

  it("SPEC-06 AC-62 AC-145 more than 8 agents blocks the launch with a described hint", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => agent(i + 1, `Agent ${i + 1}`));
    stubApi(nine, () => json(200, REVIEW_OK(9)));
    renderPicker();
    const user = await openPicker();
    const launch = screen.getByRole("button", { name: "Run multi-agent review (9)" });
    expect(launch).toHaveAttribute("aria-disabled", "true");
    expect(launch).not.toBeDisabled();
    expect(launch).toHaveAccessibleDescription("At most 8 agents per run");
    await user.click(launch);
    expect(calls.some((c) => c.key === "POST /pulls/pr1/review")).toBe(false);
  });

  it("SPEC-06 AC-63 a single agent stays on the page and reports the started runs", async () => {
    stubApi([agent(1, "Security")], () => json(200, REVIEW_OK(1)));
    const onRunStart = vi.fn();
    const onRunsStarted = vi.fn();
    renderPicker({ onRunStart, onRunsStarted });
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Run Security" }));
    await waitFor(() => expect(onRunsStarted).toHaveBeenCalledWith(["r0"]));
    expect(onRunStart).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.key === "POST /pulls/pr1/review")?.body).toEqual({ agentIds: ["a1"] });
    expect(push).not.toHaveBeenCalled();
  });

  it("SPEC-06 AC-64 two or more agents open the multi-agent results page", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(2)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Run multi-agent review (2)" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/repos/repo1/multi-agent/ma-9"));
    expect(calls.find((c) => c.key === "POST /pulls/pr1/review")?.body).toEqual({ agentIds: ["a1", "a2"] });
  });

  it("SPEC-06 AC-65 AC-66 Configure run and Configure agents navigate", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker();
    const user = await openPicker();
    await user.click(screen.getByRole("button", { name: "Configure run…" }));
    expect(push).toHaveBeenCalledWith("/repos/repo1/multi-agent?pr=42");
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    await user.click(screen.getByRole("button", { name: "Configure agents…" }));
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
    expect(calls.filter((c) => c.key === "POST /pulls/pr1/review")).toHaveLength(1);
    release(json(200, REVIEW_OK(2)));
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("SPEC-06 AC-68 without enabled agents only the open-Agents item is shown", async () => {
    stubApi([agent(3, "Legacy", false)], () => json(200, REVIEW_OK(1)));
    const user = userEvent.setup();
    renderPicker();
    await user.click(screen.getByRole("button", { name: "Run Review" }));
    const item = await screen.findByRole("button", { name: "No enabled agents — open Agents" });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Run (multi|Legacy)/ })).not.toBeInTheDocument();
    await user.click(item);
    expect(push).toHaveBeenCalledWith("/agents");
  });

  it("SPEC-06 AC-69 warns inside the picker when the PR is merged or closed", async () => {
    stubApi(THREE, () => json(200, REVIEW_OK(1)));
    renderPicker({ warnMerged: true });
    await openPicker();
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
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(within(screen.getByRole("group")).getByRole("button", { name: "Run multi-agent review (2)" })).toBeInTheDocument();
  });

  it("SPEC-06 AC-147 every picker string comes from the prReview catalog", () => {
    const keys = ["pickAgents", "selectAll", "clear", "estimate", "noEstimate", "runNone", "runOne", "runMany", "maxHint", "configureRun", "noEnabledAgents"] as const;
    keys.forEach((k) => expect(messages.runReview[k]).toBeTruthy());
    expect(messages.timeline.multiAgentRun).toBe("Multi-agent run");
  });
});
