import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentContext } from "@devdigest/shared";
import {
  projectContextKeys,
  useAgentContext,
  useContextDocument,
  useContextDocuments,
  useContextResync,
  useSaveAgentContext,
} from "./project-context";

const REPO = "11111111-1111-4111-8111-111111111111";
const AGENT = "agent-1";

const EMPTY: AgentContext = { repo_id: REPO, attached: [], inherited: [], total_tokens: 0 };

/**
 * @param paths Attached paths.
 * @returns An agent context whose attachments are all readable at 100 tokens.
 */
function contextOf(paths: string[]): AgentContext {
  return {
    repo_id: REPO,
    attached: paths.map((path) => ({ path, type: "docs", tokens: 100, status: "ok" as const })),
    inherited: [],
    total_tokens: paths.length * 100,
  };
}

interface Call {
  url: string;
  method: string;
  body: unknown;
  respond: (status: number, json: unknown) => void;
}

/**
 * Replaces `fetch` with a stub whose responses the test releases by hand.
 * @returns The recorded calls, in order.
 */
function stubFetch(): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      return new Promise<Response>((resolve) => {
        calls.push({
          url,
          method: init?.method ?? "GET",
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
          respond: (status, json) =>
            resolve(new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } })),
        });
      });
    }),
  );
  return calls;
}

let qc: QueryClient;

/**
 * @param props.children The hook under test.
 * @returns A provider over the shared test client.
 */
function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => vi.unstubAllGlobals());

describe("project context hooks", () => {
  it("loads the agent context from the repo-scoped route", async () => {
    const calls = stubFetch();
    const { result } = renderHook(() => useAgentContext(AGENT, REPO), { wrapper });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toContain(`/agents/${AGENT}/context?repo_id=${REPO}`);
    calls[0]?.respond(200, contextOf(["docs/a.md"]));
    await waitFor(() => expect(result.current.data?.attached[0]?.path).toBe("docs/a.md"));
  });

  it("stays idle without a selected path", () => {
    const calls = stubFetch();
    renderHook(() => useContextDocument(REPO, null), { wrapper });
    expect(calls).toHaveLength(0);
  });

  it("sends saves one at a time, keeps the optimistic list and refreshes the repo list", async () => {
    const calls = stubFetch();
    qc.setQueryData(projectContextKeys.agent(AGENT, REPO), EMPTY);
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useSaveAgentContext(AGENT, REPO), { wrapper });

    act(() => result.current.mutate(["docs/a.md"]));
    act(() => result.current.mutate(["docs/a.md", "docs/b.md"]));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.method).toBe("PUT");
    expect(calls[0]?.body).toEqual({ repo_id: REPO, paths: ["docs/a.md"] });
    expect(qc.getQueryData<AgentContext>(projectContextKeys.agent(AGENT, REPO))?.attached.map((a) => a.path)).toEqual([
      "docs/a.md",
      "docs/b.md",
    ]);

    await act(async () => calls[0]?.respond(200, contextOf(["docs/a.md"])));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.body).toEqual({ repo_id: REPO, paths: ["docs/a.md", "docs/b.md"] });
    expect(qc.getQueryData<AgentContext>(projectContextKeys.agent(AGENT, REPO))?.attached).toHaveLength(2);

    await act(async () => calls[1]?.respond(200, contextOf(["docs/a.md", "docs/b.md"])));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: projectContextKeys.list(REPO) }),
    );
    expect(qc.getQueryData<AgentContext>(projectContextKeys.agent(AGENT, REPO))?.total_tokens).toBe(200);
  });

  it("restores the previous list when the save is rejected", async () => {
    const calls = stubFetch();
    qc.setQueryData(projectContextKeys.agent(AGENT, REPO), contextOf(["docs/a.md"]));
    const { result } = renderHook(() => useSaveAgentContext(AGENT, REPO), { wrapper });

    act(() => result.current.mutate(["docs/a.md", "docs/gone.md"]));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(qc.getQueryData<AgentContext>(projectContextKeys.agent(AGENT, REPO))?.attached).toHaveLength(2);

    await act(async () =>
      calls[0]?.respond(422, { error: { code: "validation_error", message: "docs/gone.md is not readable" } }),
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(qc.getQueryData<AgentContext>(projectContextKeys.agent(AGENT, REPO))?.attached.map((a) => a.path)).toEqual([
      "docs/a.md",
    ]);
  });
});

/**
 * Routes `fetch` by `METHOD path` with canned JSON and records every request.
 * @param indexUpdatedAt The `updatedAt` the index-state route reports.
 * @returns The recorded `METHOD path` strings, in order.
 */
function stubResyncApi(indexUpdatedAt: string): string[] {
  const seen: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const route = `${init?.method ?? "GET"} ${url.replace("http://localhost:3001", "")}`;
      seen.push(route);
      const body: Record<string, unknown> = {
        [`GET /repos/${REPO}/context`]: { state: "ok", folders: [], truncated: false, total_tokens: 0, generated_at: "", documents: [] },
        [`POST /repos/${REPO}/resync`]: { status: "queued" },
        [`GET /repos/${REPO}/index-state`]: { status: "full", updatedAt: indexUpdatedAt },
      };
      return new Response(JSON.stringify(body[route] ?? {}), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return seen;
}

/** @returns The resync hook together with the active document list query it must refresh. */
function useResyncWithList() {
  return { resync: useContextResync(REPO), list: useContextDocuments(REPO) };
}

describe("useContextResync", () => {
  afterEach(() => vi.useRealTimers());

  it("reloads the document list once the index state advances past the resync start (AC-56)", async () => {
    const seen = stubResyncApi("2999-01-01T00:00:00Z");
    const { result } = renderHook(useResyncWithList, { wrapper });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    const listCalls = () => seen.filter((r) => r === `GET /repos/${REPO}/context`).length;
    expect(listCalls()).toBe(1);

    act(() => result.current.resync.start());
    expect(result.current.resync.isWaiting).toBe(true);

    await waitFor(() => expect(seen).toContain(`POST /repos/${REPO}/resync`));
    await waitFor(() => expect(listCalls()).toBe(2));
    await waitFor(() => expect(result.current.resync.isWaiting).toBe(false));
    expect(result.current.resync.timedOut).toBe(false);
  });

  it("stops waiting, flags timedOut and still reloads the list after two minutes without progress (AC-56)", async () => {
    const seen = stubResyncApi("2000-01-01T00:00:00Z");
    const { result } = renderHook(useResyncWithList, { wrapper });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    const listCalls = () => seen.filter((r) => r === `GET /repos/${REPO}/context`).length;

    vi.useFakeTimers({ shouldAdvanceTime: true });
    act(() => result.current.resync.start());
    expect(result.current.resync.isWaiting).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2 * 60 * 1000 + 100);
    });
    vi.useRealTimers();

    await waitFor(() => expect(result.current.resync.timedOut).toBe(true));
    expect(result.current.resync.isWaiting).toBe(false);
    await waitFor(() => expect(listCalls()).toBeGreaterThanOrEqual(2));
  });
});
