/* RunsShowcase.tsx — the shared FindingCard variants of the multi-agent pages (SPEC-06), rendered offline. */
"use client";

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { FindingRecord } from "@devdigest/shared";
import { FindingCard } from "@/components/finding-card";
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
 * Finding cards in their three forms: plain, decided, and with the Learn action unavailable.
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
          </div>
        </NextIntlClientProvider>
      </AppRouterContext.Provider>
    </QueryClientProvider>
  );
}
