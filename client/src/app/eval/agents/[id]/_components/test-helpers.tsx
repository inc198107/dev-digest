import React from "react";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, EvalCaseSummary, EvalCompare, EvalConfigSnapshot, EvalRun, EvalRunHistory, EvalRunRecord, EvalTrendPoint } from "@devdigest/shared";
import messages from "../../../../../../messages/en/eval.json";

/** Stubbed route handlers by `METHOD pathname?query` and the requests seen so far. */
export const stub = { calls: [] as string[], handlers: {} as Record<string, () => Response> };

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
      stub.calls.push(key);
      return stub.handlers[key]?.() ?? json(404, { error: { code: "not_found", message: `no stub for ${key}` } });
    }),
  );
}

/** QueryClients created by `renderWithProviders`, cleared by `clearClients`. */
const clients: QueryClient[] = [];

/** Clears every QueryClient created since the last call. */
export function clearClients() {
  for (const qc of clients.splice(0)) qc.clear();
}

/**
 * @param ui The element to mount.
 * @returns Nothing; mounts inside a fresh QueryClient and the eval messages.
 */
export function renderWithProviders(ui: React.ReactElement): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(qc);
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/**
 * @param patch Fields to override.
 * @returns Run metrics.
 */
export function metrics(patch: Partial<EvalRun> = {}): EvalRun {
  return {
    recall: 0.8,
    precision: 0.75,
    citation_accuracy: 1,
    reviewed_recall: null,
    reviewed_precision: null,
    cases_passed: 7,
    cases_failed: 2,
    cases_error: 0,
    invalid_citations: 0,
    near_misses: 0,
    unlabelled: 0,
    pairs_total: 0,
    pairs_reviewed: 0,
    duration_ms: 1000,
    cost_usd: 0.01,
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A finished run record.
 */
export function run(patch: Partial<EvalRunRecord> = {}): EvalRunRecord {
  return {
    id: "run1",
    agent_id: "a1",
    status: "done",
    ran_at: "2026-12-05T12:00:00Z",
    finished_at: "2026-12-05T12:01:00Z",
    cases_total: 9,
    cases_done: 9,
    agent_version: 3,
    model: "gpt-x",
    config_hash: "abcdef123456",
    dataset_fingerprint: "feed0123",
    metrics: metrics(),
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A trend point.
 */
export function point(patch: Partial<EvalTrendPoint> = {}): EvalTrendPoint {
  return {
    run_id: "run1",
    ran_at: "2026-12-05T12:00:00Z",
    agent_version: 3,
    recall: 0.8,
    precision: 0.75,
    citation_accuracy: 1,
    pass_rate: 0.78,
    cost_usd: 0.01,
    dataset_fingerprint: "feed0123",
    dataset_changed: false,
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A run history with one run.
 */
export function history(patch: Partial<EvalRunHistory> = {}): EvalRunHistory {
  return {
    runs: [run()],
    headline: metrics(),
    previous: null,
    deltas: null,
    trend: [point()],
    last_known_cost_usd: 0.01,
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns An agent.
 */
export function agent(patch: Partial<Agent> = {}): Agent {
  return {
    id: "a1",
    name: "Security",
    description: "",
    provider: "openrouter",
    model: "gpt-x",
    system_prompt: "p",
    enabled: true,
    version: 3,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A case list row.
 */
export function caseSummary(patch: Partial<EvalCaseSummary> = {}): EvalCaseSummary {
  return {
    id: "c1",
    owner_kind: "agent",
    owner_id: "a1",
    agent_id: "a1",
    name: "Case one",
    type: "must_find",
    status: "active",
    expected_output: [],
    notes: null,
    source_finding_id: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_result: null,
    ...patch,
  };
}

/**
 * @param patch Fields to override.
 * @returns A frozen configuration.
 */
export function config(patch: Partial<EvalConfigSnapshot> = {}): EvalConfigSnapshot {
  return { agent_version: 3, provider: "openrouter", model: "gpt-x", strategy: "single-pass", system_prompt: "line a\nline b", skills: [], ...patch };
}

/**
 * @param patch Fields to override.
 * @returns A comparison of two runs over the same dataset and configuration.
 */
export function compare(patch: Partial<EvalCompare> = {}): EvalCompare {
  const value = (o: number | null, n: number | null, d: number | null) => ({ old: o, new: n, delta: d });
  const block = {
    recall: value(0.5, 0.75, 25),
    precision: value(0.6, 0.6, 0),
    citation_accuracy: value(1, 0.9, -10),
    pass_rate: value(0.5, 0.7, 20),
    cost_usd: value(0.01, 0.03, 0.02),
  };
  return {
    old: { ...run({ id: "old1", agent_version: 2 }), config_snapshot: config({ agent_version: 2 }) },
    new: { ...run({ id: "new1", agent_version: 3, ran_at: "2026-12-06T12:00:00Z" }), config_snapshot: config() },
    comparable_cases: 4,
    mechanical: block,
    reviewed: {
      recall: value(0.4, 0.45, 5),
      precision: value(null, null, null),
      citation_accuracy: value(1, 1, 0),
      pass_rate: value(0.5, 0.5, 0),
      cost_usd: value(0.01, 0.03, 0.02),
    },
    dataset: { same: true, added: 0, removed: 0, edited: 0 },
    config: { same: true, skills_added: [], skills_removed: [], skills_changed: [] },
    flips: [],
    not_comparable: [],
    ...patch,
  };
}
