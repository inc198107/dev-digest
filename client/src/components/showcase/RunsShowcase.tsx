/* RunsShowcase.tsx — the shared multi-agent components (SPEC-06): FindingCard variants, AgentMarker and RunStatusLabel, rendered offline. */
"use client";

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { FindingRecord, MultiAgentColumnStatus } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
import { AgentMarker } from "@/components/agent-marker";
import { RunStatusLabel } from "@/components/run-status-label";
import prReviewMessages from "../../../messages/en/prReview.json";
import evalMessages from "../../../messages/en/eval.json";
import runsMessages from "../../../messages/en/runs.json";
import { s } from "./styles";

const BASE_FINDING: FindingRecord = {
  id: "showcase-finding",
  severity: "WARNING",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A live Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.9,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "showcase-review",
  accepted_at: null,
  dismissed_at: null,
};

const DECIDED_FINDING: FindingRecord = {
  ...BASE_FINDING,
  id: "showcase-finding-decided",
  accepted_at: "2026-12-18T10:00:00Z",
};

/** Palette indexes 0..8: the last one wraps around, so the first colour appears twice. */
const AGENT_MARKER_INDEXES = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Every status one agent run can show in the multi-agent results. */
const RUN_STATUSES: MultiAgentColumnStatus[] = ["queued", "running", "done", "failed", "cancelled"];

/** Router stub: the eval action links only to routes the gallery never follows. */
const ROUTER = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  prefetch: () => undefined,
} as AppRouterInstance;

/** @returns A client that never refetches, so nothing reaches the network. */
function createClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
}

/**
 * Finding cards in their three forms (plain, decided, Learn action unavailable), the agent marker
 * across the palette and the run status label in every status.
 * The run trace drawer is a portal overlay and is not mounted here.
 * @returns The demo block with its own query client, intl provider and router stub.
 */
export function RunsShowcase() {
  const [qc] = React.useState(createClient);
  return (
    <QueryClientProvider client={qc}>
      <AppRouterContext.Provider value={ROUTER}>
        <NextIntlClientProvider
          locale="en"
          messages={{ prReview: prReviewMessages, eval: evalMessages, runs: runsMessages }}
        >
          <div style={s.contextRows}>
            <FindingCard f={BASE_FINDING} defaultExpanded />
            <FindingCard f={DECIDED_FINDING} defaultExpanded />
            <FindingCard f={{ ...BASE_FINDING, id: "showcase-finding-learn" }} defaultExpanded learn="unavailable" />
            <div style={s.contextRows}>
              {AGENT_MARKER_INDEXES.map((index) => (
                <AgentMarker key={index} name={`Agent ${index + 1}`} index={index} />
              ))}
            </div>
            <div style={s.contextRows}>
              {RUN_STATUSES.map((status) => (
                <RunStatusLabel key={status} status={status} />
              ))}
            </div>
          </div>
        </NextIntlClientProvider>
      </AppRouterContext.Provider>
    </QueryClientProvider>
  );
}
