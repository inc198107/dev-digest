/* CiRunsShowcase.tsx — the shared CI runs table and details drawer (SPEC-07), rendered offline over fixtures. */
"use client";

import React from "react";
import { NextIntlClientProvider } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import { CiRunDrawer, CiRunsTable } from "@/components/ci-runs";
import ciMessages from "../../../messages/en/ci.json";
import { s } from "./styles";

const BASE_RUN: CiRun = {
  id: "showcase-ci-run-1",
  ci_installation_id: "showcase-installation",
  agent_id: "showcase-agent",
  agent_run_id: null,
  agent: "Security Reviewer",
  agent_version: 3,
  repo: "acme/payments-api",
  github_repo_id: 1,
  pr_number: 482,
  pr_title: "Retry failed payment captures",
  head_sha: "0123456789abcdef0123456789abcdef01234567",
  github_run_id: 9001,
  run_attempt: 1,
  github_url: "https://github.com/acme/payments-api/actions/runs/9001",
  ran_at: "2026-12-12T09:07:00Z",
  status: "succeeded",
  verdict: "REQUEST_CHANGES",
  verification: "verified",
  reason: null,
  findings_count: 3,
  critical: 1,
  warning: 1,
  suggestion: 1,
  blockers: 1,
  cost_usd: 0.0123,
  duration_s: 12.3,
  tokens_in: 1200,
  tokens_out: 340,
  provider: "openrouter",
  model: "gpt-4.1",
  runner_version: "1.0.0",
  runner_digest: "sha256:abc123",
  skill_versions: { "security-review": 2 },
  source: "gha",
};

const RUNS: CiRun[] = [
  BASE_RUN,
  { ...BASE_RUN, id: "showcase-ci-run-2", github_run_id: 9002, status: "no_findings", verdict: "APPROVE", findings_count: 0, critical: 0, warning: 0, suggestion: 0, blockers: 0 },
  { ...BASE_RUN, id: "showcase-ci-run-3", github_run_id: 9003, status: "failed", verdict: null, verification: null, reason: "github_token_missing", findings_count: null, critical: null, warning: null, suggestion: null, blockers: null, cost_usd: null },
  { ...BASE_RUN, id: "showcase-ci-run-4", github_run_id: 9004, status: "running", verdict: null, verification: null, findings_count: null, critical: null, warning: null, suggestion: null, blockers: null, cost_usd: null, duration_s: null },
];

const NOOP = () => undefined;

/**
 * The CI runs table (data, loading and "load more" states) and the details drawer, over local
 * fixtures and an intl provider; nothing reaches the network.
 * @returns The demo block.
 */
export function CiRunsShowcase() {
  const [open, setOpen] = React.useState<CiRun | null>(null);

  return (
    <NextIntlClientProvider locale="en" messages={{ ci: ciMessages }}>
      <div style={s.contextRows}>
        <CiRunsTable runs={RUNS} loading={false} hasMore loadingMore={false} onLoadMore={NOOP} onOpen={setOpen} />
        <CiRunsTable runs={[]} loading hasMore={false} loadingMore={false} onLoadMore={NOOP} onOpen={NOOP} />
      </div>
      {open && <CiRunDrawer run={open} onClose={() => setOpen(null)} />}
    </NextIntlClientProvider>
  );
}
