/* BriefShowcase — the PR Brief components of the Overview, rendered offline from fixed data. */
"use client";

import React from "react";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefRecord, ReviewRecord } from "@devdigest/shared";
import { BriefSection, FileNotInDiffNotice, ReviewFocusCard, RiskAreas } from "@/components/brief";
import briefMessages from "../../../messages/en/brief.json";
import prReviewMessages from "../../../messages/en/prReview.json";
import { s } from "./styles";

const RECORD: PrBriefRecord = {
  pr_id: "showcase-pr",
  head_sha: "abc1234",
  stale: true,
  generated_at: "2026-12-05T10:00:00Z",
  model: "gpt-4.1",
  tokens_in: 8200,
  tokens_out: 1300,
  cost_usd: 0.014,
  missing: ["No linked issue was found."],
  dropped: { risks: 1, review_focus: 0 },
  brief: {
    summary: "Adds rate limiting to the public API so unauthenticated clients cannot flood it.",
    intent: null,
    blast: null,
    risks: {
      risks: [
        { kind: "perf", title: "Adds a Redis round-trip per request", explanation: "", severity: "low", file_refs: ["src/middleware/ratelimit.ts:40-52"] },
        { kind: "security", title: "Auth surface touched", explanation: "", severity: "high", file_refs: ["src/middleware/ratelimit.ts:12-18"] },
        { kind: "mystery", title: "Unknown kind", explanation: "", severity: "medium", file_refs: ["package.json"] },
      ],
    },
    review_focus: [
      { file: "src/config.ts", line: 12, reason: "live Stripe key committed in plaintext" },
      { file: "src/middleware/ratelimit.ts", line: 52, reason: "429 branch omits the Retry-After header" },
    ],
    history: { history: [] },
  },
};

const REVIEW: ReviewRecord = {
  id: "showcase-review",
  pr_id: "showcase-pr",
  agent_id: "agent-1",
  run_id: "run-1",
  agent_name: "Security Reviewer",
  kind: "review",
  verdict: "request_changes",
  summary: "Hardcoded secret introduced.",
  score: 42,
  model: "gpt-4.1",
  grounding: null,
  cost_usd: 0.02,
  created_at: "2026-12-05T10:05:00Z",
  findings: [],
};

const noop = () => undefined;

/** Brief components in the states of the design: ready, empty, generating and the slot blocks. */
export function BriefShowcase() {
  return (
    <NextIntlClientProvider locale="en" messages={{ brief: briefMessages, prReview: prReviewMessages }}>
      <div style={s.briefColumn}>
        <BriefSection record={RECORD} isLoading={false} isError={false} generating={false} onGenerate={noop} onRetry={noop} />
        <BriefSection record={RECORD} review={REVIEW} isLoading={false} isError={false} generating={false} onGenerate={noop} onRetry={noop} />
        <BriefSection record={null} isLoading={false} isError={false} generating={false} onGenerate={noop} onRetry={noop} />
        <BriefSection record={null} isLoading={false} isError={false} generating onGenerate={noop} onRetry={noop} />
        <RiskAreas risks={RECORD.brief.risks.risks} onOpen={noop} />
        <RiskAreas risks={RECORD.brief.risks.risks.map((r) => ({ ...r, explanation: "Shown as plain text once expanded." }))} onOpen={noop} initiallyExpanded />
        <FileNotInDiffNotice onClose={noop} repoFullName="acme/payments-api" sha="abc1234" path="src/gone.ts" line={3} />
        <ReviewFocusCard items={RECORD.brief.review_focus} onOpen={noop} />
        <ReviewFocusCard items={null} onOpen={noop} />
      </div>
    </NextIntlClientProvider>
  );
}
