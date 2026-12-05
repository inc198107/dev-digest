import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBriefRecord, PrBriefState } from "@devdigest/shared";
import { usePrBrief, useGenerateBrief } from "./brief";

const PR = "pr-1";

const RECORD: PrBriefRecord = {
  pr_id: PR,
  head_sha: "abc",
  stale: false,
  generated_at: "2026-12-05T10:00:00.000Z",
  model: "m",
  tokens_in: 10,
  tokens_out: 5,
  cost_usd: null,
  missing: [],
  dropped: { risks: 0, review_focus: 0 },
  brief: { summary: "s", intent: null, blast: null, risks: { risks: [] }, review_focus: [], history: { history: [] } },
};

/**
 * Stubs `fetch` by `${method} ${pathname}`; each route answers from a mutable handler.
 * @param routes Map of route key to a function returning `[status, json]`.
 * @returns The list of recorded route keys.
 */
function stubFetch(routes: Record<string, () => [number, unknown]>): string[] {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      calls.push(key);
      const [status, json] = routes[key]?.() ?? [404, { error: { message: "nope" } }];
      return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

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

describe("usePrBrief", () => {
  it("reads with GET only and never POSTs (AC-11)", async () => {
    const calls = stubFetch({ [`GET /pulls/${PR}/brief`]: () => [200, { brief: null, generating: false }] });
    const { result } = renderHook(() => usePrBrief(PR), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ brief: null, generating: false }));
    expect(calls).toEqual([`GET /pulls/${PR}/brief`]);
  });

  it("polls every 4000 ms while generating and stops once it is false (AC-13, AC-14)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state: PrBriefState = { brief: null, generating: true };
    const calls = stubFetch({ [`GET /pulls/${PR}/brief`]: () => [200, state] });
    const { result } = renderHook(() => usePrBrief(PR), { wrapper });
    await waitFor(() => expect(result.current.data?.generating).toBe(true));
    expect(calls).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3900);
    });
    expect(calls).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await waitFor(() => expect(calls).toHaveLength(2));

    state = { brief: RECORD, generating: false };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    await waitFor(() => expect(result.current.data?.generating).toBe(false));
    const settled = calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });
    expect(calls).toHaveLength(settled);
  });
});

describe("useGenerateBrief", () => {
  it("sends one POST and writes the record into the cache (AC-6, AC-10)", async () => {
    const calls = stubFetch({ [`POST /pulls/${PR}/brief`]: () => [200, RECORD] });
    const { result } = renderHook(() => useGenerateBrief(PR, { rateLimitMessage: "slow" }), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    expect(calls).toEqual([`POST /pulls/${PR}/brief`]);
    expect(qc.getQueryData(["pr-brief", PR])).toEqual({ brief: RECORD, generating: false });
  });
});
