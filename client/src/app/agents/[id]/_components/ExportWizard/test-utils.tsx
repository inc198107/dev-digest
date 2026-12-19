import React from "react";
import { vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, CiExportPreview, CiRepoCheck } from "@devdigest/shared";
import messages from "../../../../../../messages/en/ci.json";

/** Agent used by the wizard tests. */
export const AGENT = { id: "a1", name: "Security Reviewer", ci_fail_on: "critical" } as unknown as Agent;

/**
 * Builds a repository check answer.
 * @param over Fields to override.
 * @returns A CiRepoCheck.
 */
export function repoCheck(over: Partial<CiRepoCheck> = {}): CiRepoCheck {
  return {
    repo: { full_name: "acme/api", github_repo_id: 1, default_branch: "main", private: true, can_push: true },
    mode: "install",
    blocked_reason: null,
    installed_agent: null,
    openrouter_secret: "unknown",
    ...over,
  };
}

/**
 * Builds a preview answer.
 * @param over Fields to override.
 * @returns A CiExportPreview.
 */
export function previewOf(over: Partial<CiExportPreview> = {}): CiExportPreview {
  return {
    repo: repoCheck().repo,
    mode: "install",
    base_branch: "main",
    branch: "devdigest/ci",
    check_name: "devdigest-review",
    workflow_version: 1,
    generated_workflow: "name: generated",
    files: [],
    runner: { available: true, digest: null },
    violations: [],
    openrouter_secret: "unknown",
    ...over,
  };
}

/** One stubbed answer. */
export interface Answer {
  status?: number;
  body?: unknown;
}

/** A recorded call. */
export interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

/**
 * Stubs `fetch` by `${method} ${pathname}`; an unknown route answers 500.
 * @param routes Map of route key to an answer or a function returning one.
 * @returns The recorded calls.
 */
export function stubFetch(routes: Record<string, Answer | ((call: Call) => Answer)>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const method = init?.method ?? "GET";
      const call: Call = {
        method,
        path: u.pathname,
        search: u.search,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const route = routes[`${method} ${u.pathname}`];
      const answer = typeof route === "function" ? route(call) : (route ?? { status: 500, body: { error: { code: "x", message: "no route" } } });
      return new Response(JSON.stringify(answer.body ?? {}), {
        status: answer.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}

/**
 * Error envelope of the API.
 * @param status HTTP status.
 * @param code Error code.
 * @param message Error message.
 * @param reason Optional `details.reason`.
 * @returns An answer.
 */
export function apiError(status: number, code: string, message: string, reason?: string): Answer {
  return { status, body: { error: { code, message, details: reason ? { reason } : undefined } } };
}

/**
 * Providers shared by the wizard tests.
 * @param props.children The tree under test.
 * @returns The tree inside a fresh QueryClient and the `ci` messages.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = React.useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ ci: messages }}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}
