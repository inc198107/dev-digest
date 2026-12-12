import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalRunRecord } from "@devdigest/shared";
import messages from "../../../messages/en/eval.json";
import { EvalRunProgress } from "./EvalRunProgress";

const RUN: EvalRunRecord = {
  id: "r1",
  agent_id: "a1",
  status: "running",
  ran_at: "2026-12-12T10:00:00Z",
  finished_at: null,
  cases_total: 10,
  cases_done: 4,
  agent_version: 1,
  model: "m",
  config_hash: "abc",
  dataset_fingerprint: "def",
  metrics: {
    recall: null,
    precision: null,
    citation_accuracy: null,
    reviewed_recall: null,
    reviewed_precision: null,
    cases_passed: 0,
    cases_failed: 0,
    cases_error: 0,
    invalid_citations: 0,
    near_misses: 0,
    unlabelled: 0,
    pairs_total: 0,
    pairs_reviewed: 0,
    duration_ms: null,
    cost_usd: null,
  },
};

let keys: string[];

beforeEach(() => {
  keys = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const key = `${init?.method ?? "GET"} ${u.pathname}${u.search}`;
      keys.push(key);
      if (key === "POST /eval-runs/r1/cancel") {
        return new Response(JSON.stringify({ ...RUN, status: "cancelled" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ runs: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EvalRunProgress", () => {
  it("SPEC-05 AC-73 AC-75 shows k / N cases and Cancel posts the cancel route", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
          <EvalRunProgress run={RUN} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    /** The running status shows done and total cases to the user (AC-73). */
    expect(screen.getByRole("status")).toHaveTextContent("4 / 10 cases");

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    /** Clicking Cancel posts to the cancel route of this run (AC-75). */
    await waitFor(() => expect(keys).toContain("POST /eval-runs/r1/cancel"));
  });
});
