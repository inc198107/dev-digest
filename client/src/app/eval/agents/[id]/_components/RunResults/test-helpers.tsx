import React from "react";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalCase, EvalCaseResult, EvalRunDetail } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/eval.json";

/** A recorded request of the stubbed `fetch`. */
export interface Call {
  key: string;
  body: unknown;
}

/** Stubbed route handlers by `${METHOD} ${pathname}` and the requests seen so far. */
export const stub = { calls: [] as Call[], handlers: {} as Record<string, () => Response> };

/**
 * @param status HTTP status.
 * @param body Response body.
 * @returns A JSON response.
 */
export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Installs the `fetch` stub and clears the recorded calls and handlers. */
export function installFetch() {
  stub.calls = [];
  stub.handlers = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      stub.calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return stub.handlers[key]?.() ?? json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
}

/**
 * @param ui The element to mount.
 * @returns Nothing; mounts inside a fresh QueryClient and the eval messages.
 */
export function renderWithProviders(ui: React.ReactElement): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/**
 * @param over Fields to override.
 * @returns A case result with one expectation, one finding and one match pair.
 */
export function makeResult(over: Partial<EvalCaseResult> = {}): EvalCaseResult {
  return {
    id: "res1",
    position: 0,
    case_id: "c1",
    case_name: "Null check case",
    case_type: "must_find",
    expectations: [
      { file: "src/a.ts", start_line: 10, end_line: 12, category: "bug", must_mention: ["null"], title: "Missing null check" },
    ],
    status: "passed",
    error: null,
    findings: [
      {
        id: "f1",
        category: "bug",
        title: "Unchecked <b>value</b>",
        file: "src/a.ts",
        start_line: 11,
        end_line: 11,
        rationale: "The `user` may be **null** here.",
        suggestion: null,
      } as EvalCaseResult["findings"][number],
    ],
    returned_count: 1,
    dropped_count: 2,
    pairs: [{ kind: "match", expectation_index: 0, finding_index: 0, verdict: null }],
    unlabelled_count: 3,
    near_miss_count: 0,
    duration_ms: 1500,
    cost_usd: 0.0123,
    case_changed: false,
    ...over,
  };
}

/**
 * @param results The case results of the run.
 * @param reviewed How many pairs carry a verdict.
 * @returns A done run with its aggregates.
 */
export function makeRun(results: EvalCaseResult[], reviewed = 0): EvalRunDetail {
  return {
    id: "r1",
    agent_id: "a1",
    status: "done",
    ran_at: "2026-12-01T10:00:00Z",
    finished_at: "2026-12-01T10:01:00Z",
    cases_total: results.length,
    cases_done: results.length,
    agent_version: 4,
    model: "gpt-x",
    config_hash: "abcdef123456",
    dataset_fingerprint: "ffff00001111",
    metrics: {
      recall: 0.5,
      precision: 0.75,
      citation_accuracy: 0.9,
      reviewed_recall: reviewed > 0 ? 0.25 : null,
      reviewed_precision: reviewed > 0 ? 0.5 : null,
      cases_passed: 1,
      cases_failed: 0,
      cases_error: 1,
      invalid_citations: 2,
      near_misses: 1,
      unlabelled: 3,
      pairs_total: 2,
      pairs_reviewed: reviewed,
      duration_ms: 2000,
      cost_usd: 0.02,
    },
    config_snapshot: { agent_version: 4, provider: "openrouter", model: "gpt-x", strategy: "single-pass", system_prompt: "p", skills: [] },
    results,
  } as EvalRunDetail;
}

/**
 * @param over Fields to override.
 * @returns A live case with one expectation.
 */
export function makeCase(over: Partial<EvalCase> = {}): EvalCase {
  return {
    id: "c1",
    owner_kind: "agent",
    owner_id: "a1",
    agent_id: "a1",
    name: "Null check case",
    type: "must_find",
    status: "active",
    input_diff: "",
    input_files: [],
    input_meta: { number: 1, repo_full_name: "o/r", title: "t", body: "", head_sha: "abc" },
    expected_output: [
      { file: "src/a.ts", start_line: 10, end_line: 12, category: "bug", must_mention: ["null"], title: "Missing null check" },
    ],
    notes: "keep me",
    source_finding_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: null,
    ...over,
  } as EvalCase;
}
