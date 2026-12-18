import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCase, EvalRunHistory, EvalRunRecord } from "@devdigest/shared";
import { ApiError } from "../api";
import {
  evalKeys,
  useCreateEvalCase,
  useDeleteEvalCase,
  useEvalRuns,
  useStartEvalRun,
  useUpdateEvalCase,
} from "./eval";

const AGENT = "agent-1";
const PR = "pr-1";
const CASE_ID = "22222222-2222-4222-8222-222222222222";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

/**
 * Replaces `fetch` with a stub that answers every call through `answer`.
 * @param answer Maps a recorded call to `[status, json]`.
 * @returns The recorded calls, in order.
 */
function stubFetch(answer: (call: Call, index: number) => [number, unknown]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call: Call = {
        url,
        method: init?.method ?? "GET",
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: init?.body ? String(init.body) : undefined,
      };
      calls.push(call);
      const [status, json] = answer(call, calls.length - 1);
      return new Response(status === 204 ? null : JSON.stringify(json), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}

/**
 * @param status Run status.
 * @returns A minimal run record.
 */
function runRecord(status: EvalRunRecord["status"]): EvalRunRecord {
  return { id: "run-1", agent_id: AGENT, status } as EvalRunRecord;
}

/**
 * @param status Status of the single run.
 * @returns A minimal history holding one run.
 */
function history(status: EvalRunRecord["status"]): EvalRunHistory {
  return { runs: [runRecord(status)], headline: null, previous: null, deltas: null, trend: [], last_known_cost_usd: null };
}

/**
 * @returns A minimal case of the test agent.
 */
function evalCase(): EvalCase {
  return { id: CASE_ID, agent_id: AGENT } as EvalCase;
}

let qc: QueryClient;

/**
 * @param props.children The hook under test.
 * @returns A provider over the shared test client.
 */
function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: qc }, children);
}

/**
 * @param keys Query keys to seed with empty data.
 */
function seed(...keys: (readonly unknown[])[]) {
  for (const k of keys) qc.setQueryData(k, []);
}

/**
 * @param key Query key.
 * @returns Whether the cached query is marked invalidated.
 */
function isInvalidated(key: readonly unknown[]): boolean {
  return qc.getQueryState(key)?.isInvalidated === true;
}

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("eval hooks", () => {
  it("SPEC-05 AC-54 Run all posts without a body and without a content-type", async () => {
    const calls = stubFetch(() => [202, runRecord("running")]);
    const { result } = renderHook(() => useStartEvalRun(AGENT), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({});
    });

    /** Run all targets the agent's eval-runs endpoint (AC-54) */
    expect(calls[0]?.url).toContain(`/agents/${AGENT}/eval-runs`);
    /** starting a run is a POST (AC-54) */
    expect(calls[0]?.method).toBe("POST");
    /** Run all sends no body so every active case runs (AC-54) */
    expect(calls[0]?.body).toBeUndefined();
    /** with no body no content-type is sent, so the API does not reject an empty JSON body (AC-54) */
    expect(calls[0]?.headers["content-type"]).toBeUndefined();
  });

  it("SPEC-05 AC-55 a single-case run posts case_ids with that id", async () => {
    const calls = stubFetch(() => [202, runRecord("running")]);
    const { result } = renderHook(() => useStartEvalRun(AGENT), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ caseIds: [CASE_ID] });
    });

    /** a single-case run sends only that case id (AC-55) */
    expect(JSON.parse(calls[0]?.body ?? "null")).toEqual({ case_ids: [CASE_ID] });
  });

  it("SPEC-05 AC-73 polls every 3 s while a run is running and stops after done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = stubFetch((_c, i) => [200, history(i === 0 ? "running" : "done")]);
    renderHook(() => useEvalRuns(AGENT), { wrapper });

    /** the first history fetch happens on mount (AC-73) */
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    /** a running run is polled again after about 3 s (AC-73) */
    await waitFor(() => expect(calls).toHaveLength(2));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    /** once the run is done polling stops and no further requests are made (AC-73) */
    expect(calls).toHaveLength(2);
  });

  it("SPEC-05 AC-26 AC-52 when a polled run finishes, the case list, the open case and the dashboard are invalidated", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = stubFetch((_c, i) => [200, history(i === 0 ? "running" : "done")]);
    seed(evalKeys.cases(AGENT), evalKeys.case("case-1"), evalKeys.dashboard());
    renderHook(() => useEvalRuns(AGENT), { wrapper });

    /** the initial fetch reports the run as running (AC-26) */
    await waitFor(() => expect(calls).toHaveLength(1));
    /** While the run is still running, the last results are not refetched yet. */
    expect(isInvalidated(evalKeys.cases(AGENT))).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    /** the second poll fires after the run was running (AC-52) */
    await waitFor(() => expect(calls).toHaveLength(2));
    /** The run reached `done`: every query that shows a case's last result is stale now. */
    await waitFor(() => expect(isInvalidated(evalKeys.cases(AGENT))).toBe(true));
    /** the open case is refetched so its last result is fresh (AC-26) */
    expect(isInvalidated(evalKeys.case("case-1"))).toBe(true);
    /** the dashboard is refetched so its aggregates are fresh (AC-52) */
    expect(isInvalidated(evalKeys.dashboard())).toBe(true);
  });

  it("SPEC-05 AC-19 create and delete mark the PR reviews and the case list invalidated", async () => {
    stubFetch((c) => (c.method === "DELETE" ? [204, null] : [201, evalCase()]));
    seed(["reviews", PR], evalKeys.cases(AGENT));
    const create = renderHook(() => useCreateEvalCase(), { wrapper });

    await act(async () => {
      await create.result.current.mutateAsync("finding-1");
    });
    /** creating a case marks the PR reviews stale so the finding shows its case (AC-19) */
    expect(isInvalidated(["reviews", PR])).toBe(true);
    /** creating a case marks the agent's case list stale (AC-19) */
    expect(isInvalidated(evalKeys.cases(AGENT))).toBe(true);

    seed(["reviews", PR], evalKeys.cases(AGENT));
    /** the reseeded queries start fresh before the delete (AC-19) */
    expect(isInvalidated(["reviews", PR])).toBe(false);
    const del = renderHook(() => useDeleteEvalCase(), { wrapper });
    await act(async () => {
      await del.result.current.mutateAsync({ id: CASE_ID, agentId: AGENT });
    });
    /** deleting a case marks the PR reviews stale again (AC-19) */
    expect(isInvalidated(["reviews", PR])).toBe(true);
    /** deleting a case marks the agent's case list stale (AC-19) */
    expect(isInvalidated(evalKeys.cases(AGENT))).toBe(true);
  });

  it("SPEC-05 AC-47 a save caches the case and invalidates the agent's case list", async () => {
    stubFetch(() => [200, evalCase()]);
    seed(evalKeys.cases(AGENT));
    const { result } = renderHook(() => useUpdateEvalCase(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        id: CASE_ID,
        input: { name: "n", notes: null, expected_output: [] },
      });
    });

    /** a save marks the agent's case list stale so the list shows the edit (AC-47) */
    expect(isInvalidated(evalKeys.cases(AGENT))).toBe(true);
    /** the saved case is cached so the editor shows it without a refetch (AC-47) */
    expect(qc.getQueryData(evalKeys.case(CASE_ID))).toEqual(evalCase());
  });

  it("SPEC-05 AC-141 4xx and config_error stay inline, a create 404 still toasts", async () => {
    const start = renderHook(() => useStartEvalRun(AGENT), { wrapper });
    const create = renderHook(() => useCreateEvalCase(), { wrapper });

    stubFetch(() => [422, { error: { code: "validation_error", message: "bad" } }]);
    await act(async () => {
      await start.result.current.mutateAsync({}).catch(() => undefined);
      await create.result.current.mutateAsync("f").catch(() => undefined);
    });
    const metas = qc
      .getMutationCache()
      .getAll()
      .map((m) => m.meta?.skipToast);
    const [startSkipFn, createSkipFn] = metas;

    /** a 422 on starting a run stays inline with no toast (AC-141) */
    expect(startSkipFn?.(new ApiError("x", 422))).toBe(true);
    /** a config_error on starting a run stays inline with no toast (AC-141) */
    expect(startSkipFn?.(new ApiError("x", 400, "config_error"))).toBe(true);
    /** a 5xx on starting a run still toasts (AC-141) */
    expect(startSkipFn?.(new ApiError("x", 500))).toBe(false);
    /** a 422 on creating a case stays inline with no toast (AC-141) */
    expect(createSkipFn?.(new ApiError("x", 422))).toBe(true);
    /** a 404 on creating a case still toasts (AC-141) */
    expect(createSkipFn?.(new ApiError("x", 404, "not_found"))).toBe(false);
  });
});
