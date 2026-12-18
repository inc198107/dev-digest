import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MultiAgentRun, MultiAgentRunStatus } from "@devdigest/shared";
import { useCancelMultiAgentRun, useMultiAgentRun, useRunEstimates } from "./multi-agent";
import { useFindingAction, useRunReview } from "./reviews";

const RUN = "ma-1";
const PR = "pr-1";

/**
 * Builds a minimal multi-agent run.
 * @param status Overall run status.
 * @returns A run with no columns or groups.
 */
function makeRun(status: MultiAgentRunStatus): MultiAgentRun {
  return {
    id: RUN,
    pr_id: PR,
    repo_id: "repo-1",
    pr_number: 7,
    pr_title: "t",
    ran_at: "2026-12-18T10:00:00.000Z",
    completed_at: null,
    retry_of_id: null,
    status,
    agent_count: 2,
    wall_clock_ms: null,
    total_tokens: 0,
    total_cost_usd: null,
    columns: [],
    groups: [],
  };
}

interface Recorded {
  key: string;
  body: unknown;
}

/**
 * Stubs `fetch` by `${method} ${pathname}`; unknown routes answer 404.
 * @param routes Map of route key to a function returning `[status, json]`.
 * @returns The recorded requests.
 */
function stubFetch(routes: Record<string, () => [number, unknown]>): Recorded[] {
  const calls: Recorded[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${new URL(url).pathname}`;
      calls.push({ key, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      const [status, json] = routes[key]?.() ?? [404, { error: { message: "nope" } }];
      return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

const keysOf = (calls: Recorded[]) => calls.map((c) => c.key);

let qc: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: qc }, children);

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  qc.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useMultiAgentRun", () => {
  it.each<MultiAgentRunStatus>(["done", "partial", "failed"])(
    "SPEC-06 AC-93 polls every <= 3 s while running and stops on %s",
    async (terminal) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      let state = makeRun("running");
      const calls = stubFetch({ [`GET /multi-agent-runs/${RUN}`]: () => [200, state] });
      const { result } = renderHook(() => useMultiAgentRun(RUN), { wrapper });
      await waitFor(() => expect(result.current.data?.status).toBe("running"));
      expect(calls).toHaveLength(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2));

      state = makeRun(terminal);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      await waitFor(() => expect(result.current.data?.status).toBe(terminal));
      const settled = calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(calls).toHaveLength(settled);
    },
  );

  it("does not retry a 404", async () => {
    const calls = stubFetch({});
    const { result } = renderHook(() => useMultiAgentRun("missing"), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(keysOf(calls)).toEqual(["GET /multi-agent-runs/missing"]);
  });
});

describe("useRunEstimates", () => {
  it("reads GET /agents/run-estimates", async () => {
    const rows = [{ agent_id: "a1", model: "m", sample_size: 3, median_duration_ms: 1000, median_cost_usd: 0.01 }];
    const calls = stubFetch({ "GET /agents/run-estimates": () => [200, rows] });
    const { result } = renderHook(() => useRunEstimates(), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(rows));
    expect(keysOf(calls)).toEqual(["GET /agents/run-estimates"]);
  });
});

describe("useCancelMultiAgentRun", () => {
  it("posts the cancel and invalidates its own run key only", async () => {
    stubFetch({ [`POST /multi-agent-runs/${RUN}/cancel`]: () => [200, { cancelled: 2 }] });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useCancelMultiAgentRun(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(RUN);
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["multi-agent-run", RUN] });
  });
});

describe("useRunReview", () => {
  it("sends { agentIds, retryOf }, returns multi_agent_run_id and refreshes run lists", async () => {
    const response = { pr_id: PR, runs: [], multi_agent_run_id: "ma-9", reviews: [] };
    const calls = stubFetch({ [`POST /pulls/${PR}/review`]: () => [200, response] });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useRunReview(), { wrapper });
    let data: typeof response | undefined;
    await act(async () => {
      data = (await result.current.mutateAsync({ prId: PR, agentIds: ["a1", "a2"], retryOf: "ma-1" })) as typeof response;
    });
    expect(calls[0]?.body).toEqual({ agentIds: ["a1", "a2"], retryOf: "ma-1" });
    expect(data?.multi_agent_run_id).toBe("ma-9");
    const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["reviews", PR],
        ["pr-runs", PR],
        ["pr-active-runs", PR],
      ]),
    );
  });
});

describe("useFindingAction", () => {
  it("SPEC-06 AC-111 invalidates every multi-agent run after accept or dismiss", async () => {
    stubFetch({ "POST /findings/f1/accept": () => [200, { finding: {} }] });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useFindingAction(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ findingId: "f1", action: "accept", prId: PR });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["multi-agent-run"] });
  });
});
