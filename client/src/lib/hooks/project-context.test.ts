import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentContext, ContextDocumentList } from "@devdigest/shared";
import {
  projectContextKeys,
  useAgentContext,
  useContextDocument,
  useContextDocuments,
  useContextRescan,
  useContextResync,
  useSaveAgentContext,
} from "./project-context";

const REPO = "11111111-1111-4111-8111-111111111111";
const AGENT = "agent-1";

const EMPTY: AgentContext = { repo_id: REPO, attached: [], inherited: [], total_tokens: 0, outline: [] };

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
    outline:
      paths.length === 0 ? [] : [{ type: "docs", heading: "Project docs", tokens: paths.length * 100, paths }],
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

const OTHER = "22222222-2222-4222-8222-222222222222";

const LIST_BEFORE: ContextDocumentList = {
  state: "ok",
  folders: ["docs"],
  truncated: false,
  total_tokens: 100,
  generated_at: "2026-12-05T09:00:00Z",
  documents: [{ path: "docs/a.md", type: "docs", tokens: 100, status: "ok", used_by_agents: 0 }],
};

const LIST_AFTER: ContextDocumentList = {
  ...LIST_BEFORE,
  total_tokens: 250,
  generated_at: "2026-12-05T12:00:00Z",
  documents: [
    ...LIST_BEFORE.documents,
    { path: "docs/new.md", type: "docs", tokens: 150, status: "ok", used_by_agents: 0 },
  ],
};

/** Seeds the cache with the list, agent, skill and document queries of one repo and the list and agent of another. */
function seedRescanCache() {
  qc.setQueryData(projectContextKeys.list(REPO), LIST_BEFORE);
  qc.setQueryData(projectContextKeys.agent(AGENT, REPO), EMPTY);
  qc.setQueryData(projectContextKeys.skill("s1", REPO), EMPTY);
  qc.setQueryData(projectContextKeys.document(REPO, "docs/a.md"), { path: "docs/a.md", type: "docs", tokens: 100, text: "x" });
  qc.setQueryData(projectContextKeys.list(OTHER), LIST_BEFORE);
  qc.setQueryData(projectContextKeys.agent(AGENT, OTHER), { ...EMPTY, repo_id: OTHER });
}

describe("useContextRescan", () => {
  it("SPEC-04 AC-14, AC-17, AC-18: posts once, stores the answer as the list and invalidates only the other keys of that repo", async () => {
    const calls = stubFetch();
    seedRescanCache();
    const { result } = renderHook(() => useContextRescan(), { wrapper });

    act(() => result.current.mutate(REPO));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url).toContain(`/repos/${REPO}/context/reindex`);
    expect(calls[0]?.body).toBeUndefined();

    await act(async () => calls[0]?.respond(200, LIST_AFTER));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(qc.getQueryData(projectContextKeys.list(REPO))).toEqual(LIST_AFTER);
    expect(calls).toHaveLength(1);
    const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated;
    expect(invalidated(projectContextKeys.agent(AGENT, REPO))).toBe(true);
    expect(invalidated(projectContextKeys.skill("s1", REPO))).toBe(true);
    expect(invalidated(projectContextKeys.document(REPO, "docs/a.md"))).toBe(true);
    expect(invalidated(projectContextKeys.list(REPO))).toBe(false);
    expect(invalidated(projectContextKeys.list(OTHER))).toBe(false);
    expect(invalidated(projectContextKeys.agent(AGENT, OTHER))).toBe(false);
  });

  it("SPEC-04 AC-23: leaves the cache untouched on 500, 404, 429 and a network error", async () => {
    seedRescanCache();
    const before = qc.getQueryData(projectContextKeys.list(REPO));
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useContextRescan(), { wrapper });

    for (const status of [500, 404, 429]) {
      const calls = stubFetch();
      act(() => result.current.mutate(REPO));
      await waitFor(() => expect(calls).toHaveLength(1));
      await act(async () => calls[0]?.respond(status, { error: { code: "x", message: `status ${status}` } }));
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(qc.getQueryData(projectContextKeys.list(REPO))).toBe(before);
    }

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    act(() => result.current.mutate(REPO));
    await waitFor(() => expect(result.current.failureReason ?? result.current.error).toBeTruthy());
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(qc.getQueryData(projectContextKeys.list(REPO))).toBe(before);
    expect(invalidate).not.toHaveBeenCalled();
    expect(qc.getQueryState(projectContextKeys.agent(AGENT, REPO))?.isInvalidated).toBe(false);
  });
});
