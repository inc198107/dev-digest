import React, { StrictMode } from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CiPreviewFile, CiRunsPage, CiRun } from "@devdigest/shared";
import { ciZipSlug, useCiRefreshOnMount, useCiRuns, useCiZipDownload } from "./ci";

const REFRESH_RESULT = {
  refreshed_at: "2026-12-18T10:00:00.000Z",
  installations_checked: 1,
  ingested: 0,
  unverified: 0,
  failed: 0,
  running: 0,
  errors: [],
};

/**
 * Builds a minimal CI run row.
 * @param id Row id.
 * @returns A CiRun.
 */
function run(id: string): CiRun {
  return { id, repo: "acme/api", status: "succeeded" } as CiRun;
}

/**
 * Builds one page of runs.
 * @param ids Row ids.
 * @param next Cursor of the next page.
 * @returns A CiRunsPage.
 */
function page(ids: string[], next: string | null): CiRunsPage {
  return { items: ids.map(run), next_cursor: next, workspace_has_runs: true, workspace_has_installations: true };
}

/**
 * Stubs `fetch` by `${method} ${pathname}${search}`.
 * @param routes Map of route key to a function returning a Response.
 * @returns The recorded route keys.
 */
function stubFetch(routes: Record<string, () => Response>): string[] {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      calls.push(key);
      return routes[key]?.() ?? new Response(JSON.stringify({ error: { message: "nope" } }), { status: 404 });
    }),
  );
  return calls;
}

/**
 * JSON response helper.
 * @param body Response body.
 * @returns A 200 JSON Response.
 */
function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

let qc: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: qc }, children);
const strictWrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(StrictMode, null, React.createElement(QueryClientProvider, { client: qc }, children));

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  qc.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restoreUrlBlobs();
});

/** The URL blob helpers as they were before any test, restored after every test. */
const URL_ORIGINALS = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

/**
 * Defines the URL blob helpers (jsdom has none) so they can be restored afterwards.
 * @param createObjectURL Stub for URL.createObjectURL.
 * @param revokeObjectURL Stub for URL.revokeObjectURL.
 */
function stubUrlBlobs(createObjectURL: (blob: Blob) => string, revokeObjectURL: (url: string) => void) {
  Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true, writable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true, writable: true });
}

/** Puts the URL blob helpers back to their original state (or removes them when jsdom had none). */
function restoreUrlBlobs() {
  for (const key of ["createObjectURL", "revokeObjectURL"] as const) {
    const original = URL_ORIGINALS[key];
    if (original === undefined) delete (URL as unknown as Record<string, unknown>)[key];
    else Object.defineProperty(URL, key, { value: original, configurable: true, writable: true });
  }
}

describe("useCiRefreshOnMount", () => {
  it("posts the refresh exactly once under StrictMode and never again on a timer (AC-75, AC-76, AC-78)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = stubFetch({ "POST /ci/refresh": () => json(REFRESH_RESULT) });
    const { result } = renderHook(() => useCiRefreshOnMount(), { wrapper: strictWrapper });

    /** Behavioural contract: the mount refresh finishes and exposes the server result. */
    await waitFor(() => expect(result.current.result?.installations_checked).toBe(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });

    /** Behavioural contract: one POST for the whole mount (StrictMode double effect included), nothing on a timer. */
    expect(calls).toEqual(["POST /ci/refresh"]);

    await act(async () => {
      result.current.refresh();
    });
    /** Behavioural contract: the Refresh button posts again. */
    await waitFor(() => expect(calls).toHaveLength(2));
  });

  it("sends the agent id when the refresh is scoped", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(init?.body);
        return json(REFRESH_RESULT);
      }),
    );
    const { result } = renderHook(() => useCiRefreshOnMount("a-1"), { wrapper });
    /** the scoped refresh finishes with a result */
    await waitFor(() => expect(result.current.result).not.toBeNull());

    /** Behavioural contract: a scoped refresh posts `{ agent_id }`. */
    expect(bodies).toEqual([JSON.stringify({ agent_id: "a-1" })]);
  });
});

describe("useCiRuns", () => {
  it("fetches the next page by cursor with limit 50 (AC-104)", async () => {
    const calls = stubFetch({
      "GET /ci/runs?range=7d&limit=50": () => json(page(["r1", "r2"], "c1")),
      "GET /ci/runs?range=7d&limit=50&cursor=c1": () => json(page(["r3"], null)),
    });
    const { result } = renderHook(() => useCiRuns({ range: "7d" }), { wrapper });
    /** the first page of runs loads */
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(1));

    /** Behavioural contract: a next cursor means another page can be loaded. */
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => {
      await result.current.fetchNextPage();
    });

    /** Behavioural contract: the second page is requested with the cursor and the pages concatenate. */
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    /** the cursor of the first page is sent with the second request */
    expect(calls[1]).toBe("GET /ci/runs?range=7d&limit=50&cursor=c1");
    /** all rows of both pages appear in order */
    expect(result.current.data?.pages.flatMap((p) => p.items.map((i) => i.id))).toEqual(["r1", "r2", "r3"]);
    /** with no next cursor no further page can be loaded */
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe("useCiZipDownload", () => {
  it("downloads devdigest-ci-<slug>.zip from the manifest path (AC-51)", async () => {
    const blob = new Blob(["zip"], { type: "application/zip" });
    stubFetch({ "POST /agents/a-1/export-ci/zip": () => new Response(blob, { status: 200 }) });
    const createObjectURL = vi.fn((_blob: Blob) => "blob:mock");
    const revokeObjectURL = vi.fn();
    stubUrlBlobs(createObjectURL, revokeObjectURL);
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download);
      });

    const files = [
      { path: ".devdigest/agents/security-reviewer.yaml", kind: "manifest" },
      { path: ".github/workflows/devdigest-review.yml", kind: "workflow" },
    ] as CiPreviewFile[];
    const { result } = renderHook(() => useCiZipDownload("a-1"), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ input: { repo: "acme/api" }, files });
    });

    /** Behavioural contract: the response blob is turned into an object URL, which is revoked after the click. */
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    /** the blob passed to the object URL is the downloaded zip */
    expect(createObjectURL.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
    /** the object URL is released after use */
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");
    /** Behavioural contract: the saved file is named after the manifest slug. */
    expect(downloads).toEqual(["devdigest-ci-security-reviewer.zip"]);
  });

  it("falls back to a generic slug without a manifest", () => {
    /** Behavioural contract: no manifest in the preview still yields a valid file name slug. */
    expect(ciZipSlug([])).toBe("agent");
  });
});
