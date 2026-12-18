/* EvalShowcase.tsx — the shared eval components (SPEC-05), rendered offline over a pre-seeded cache. */
"use client";

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { EvalCase, EvalRun, EvalRunHistory, EvalRunRecord } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EvalCaseEditorModal } from "@/components/eval-case-editor";
import { EvalKpiCards, EvalRunConfirmDialog, EvalRunProgress, EvalStatusLabel, type EvalStatusKey } from "@/components/eval-run";
import { evalKeys } from "@/lib/hooks/eval";
import evalMessages from "../../../messages/en/eval.json";
import { s } from "./styles";

const AGENT_ID = "showcase-agent";
const CASE_ID = "showcase-case";

const STATUSES: EvalStatusKey[] = [
  "passed",
  "failed",
  "error",
  "draft",
  "never_run",
  "not_executed",
  "running",
  "done",
  "cancelled",
  "interrupted",
];

const METRICS: EvalRun = {
  recall: 0.8,
  precision: 0.75,
  citation_accuracy: 0.95,
  reviewed_recall: 0.7,
  reviewed_precision: 0.9,
  cases_passed: 7,
  cases_failed: 2,
  cases_error: 1,
  invalid_citations: 1,
  near_misses: 1,
  unlabelled: 2,
  pairs_total: 10,
  pairs_reviewed: 4,
  duration_ms: 42000,
  cost_usd: 0.12,
};

const RUN: EvalRunRecord = {
  id: "showcase-run",
  agent_id: AGENT_ID,
  status: "running",
  ran_at: "2026-12-12T10:00:00Z",
  finished_at: null,
  cases_total: 10,
  cases_done: 4,
  agent_version: 3,
  model: "gpt-4.1",
  config_hash: "a1b2c3d4",
  dataset_fingerprint: "e5f6a7b8",
  metrics: METRICS,
};

const HISTORY: EvalRunHistory = {
  runs: [RUN],
  headline: METRICS,
  previous: { ...METRICS, recall: 0.77 },
  deltas: { recall: 3, precision: -1.5, citation_accuracy: 0, pass_rate: 5 },
  trend: [0.6, 0.7, 0.77, 0.8].map((recall, i) => ({
    run_id: `r${i}`,
    ran_at: "2026-12-12T10:00:00Z",
    agent_version: 1,
    recall,
    precision: 0.7,
    citation_accuracy: 0.9,
    pass_rate: 0.6 + i * 0.05,
    cost_usd: 0.1,
    dataset_fingerprint: "e5f6a7",
    dataset_changed: false,
  })),
  last_known_cost_usd: 0.12,
};

const CASE: EvalCase = {
  id: CASE_ID,
  owner_kind: "agent",
  owner_id: AGENT_ID,
  agent_id: AGENT_ID,
  name: "stripe-key-leak",
  type: "must_find",
  status: "active",
  input_diff: "--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,6 +10,7 @@\n+  stripeKey: \"sk_live_x\",",
  input_files: ["src/config.ts"],
  input_meta: { number: 482, repo_full_name: "acme/payments-api", title: "Add Stripe", body: "Wire up payments.", head_sha: "abc1234" },
  expected_output: [
    { file: "src/config.ts", start_line: 12, end_line: 12, category: "security", must_mention: ["secret"] },
  ],
  notes: null,
  source_finding_id: null,
  created_at: "2026-12-12T09:00:00Z",
  updated_at: "2026-12-12T09:00:00Z",
  last_result: {
    run_id: "r0",
    ran_at: "2026-12-12T09:30:00Z",
    status: "passed",
    expected: 1,
    matched: 1,
    near_misses: 0,
    duration_ms: 1800,
    cost_usd: 0.02,
  },
};

/** Router stub: the dialogs only link to settings, which the gallery never follows. */
const ROUTER = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  prefetch: () => undefined,
} as AppRouterInstance;

/** @returns A client whose cache is pre-seeded and never refetches, so nothing reaches the network. */
function createSeededClient(): QueryClient {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(evalKeys.runs(AGENT_ID), HISTORY);
  qc.setQueryData(evalKeys.case(CASE_ID), CASE);
  return qc;
}

type Open = "editor" | "run" | "delete" | null;

/**
 * Status labels, KPI cards, run progress and the three dialogs (case editor, run confirm, generic
 * confirm) over a pre-seeded local query client, intl provider and router stub.
 * @returns The demo block.
 */
export function EvalShowcase() {
  const [qc] = React.useState(createSeededClient);
  const [open, setOpen] = React.useState<Open>(null);
  const close = () => setOpen(null);

  return (
    <QueryClientProvider client={qc}>
      <AppRouterContext.Provider value={ROUTER}>
        <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
          <div style={s.contextRows}>
            <div style={s.groupRow}>
              {STATUSES.map((st) => (
                <EvalStatusLabel key={st} status={st} />
              ))}
              <EvalStatusLabel status="failed" scope="run" />
            </div>
            <EvalKpiCards history={HISTORY} withTrend />
            <EvalKpiCards history={{ ...HISTORY, headline: null, previous: null, deltas: null, trend: [] }} />
            <EvalRunProgress run={RUN} />
          </div>
          <div style={s.groupRow}>
            <Button kind="ghost" onClick={() => setOpen("editor")}>
              Open eval case editor
            </Button>
            <Button kind="ghost" onClick={() => setOpen("run")}>
              Open run confirm
            </Button>
            <Button kind="ghost" onClick={() => setOpen("delete")}>
              Open delete confirm
            </Button>
          </div>
          {open === "editor" && <EvalCaseEditorModal caseId={CASE_ID} agentId={AGENT_ID} onClose={close} />}
          {open === "run" && (
            <EvalRunConfirmDialog agentId={AGENT_ID} activeCount={9} lastKnownCostUsd={0.12} onClose={close} />
          )}
          {open === "delete" && (
            <ConfirmDialog
              title="Delete eval case"
              body="Delete this case? Earlier runs keep their frozen copy."
              confirmLabel="Delete"
              cancelLabel="Cancel"
              confirmKind="danger"
              onConfirm={close}
              onCancel={close}
            />
          )}
        </NextIntlClientProvider>
      </AppRouterContext.Provider>
    </QueryClientProvider>
  );
}
