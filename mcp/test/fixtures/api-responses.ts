import type {
  ActiveRunView,
  AgentView,
  BlastRadiusView,
  ConventionView,
  FindingView,
  PrBriefRecordView,
  PrBriefStateView,
  PullLookupView,
  RepoView,
  ReviewView,
  RunView,
} from '../../src/application/ports.js';
import type { Severity } from '../../src/domain/severity.js';

/** Realistic API response builders; every builder accepts overrides. */

export function agent(over: Partial<AgentView> = {}): AgentView {
  return {
    id: 'agent-1',
    name: 'Security Reviewer',
    description: 'Looks for injection, auth and secret-handling bugs in changed code.',
    model: 'anthropic/claude-sonnet-4.5',
    enabled: true,
    ...over,
  };
}

export function repo(over: Partial<RepoView> = {}): RepoView {
  return { id: 'repo-1', full_name: 'acme/payments-api', ...over };
}

export function pull(over: Partial<PullLookupView> = {}): PullLookupView {
  return {
    repo_id: 'repo-1',
    repo_full_name: 'acme/payments-api',
    pr_id: 'pr-482',
    number: 482,
    title: 'Add idempotency keys to charge endpoint',
    status: 'needs_review',
    head_sha: 'abc1234',
    updated_at: '2026-11-20T10:00:00.000Z',
    ...over,
  };
}

export function activeRun(over: Partial<ActiveRunView> = {}): ActiveRunView {
  return { run_id: 'run-1', agent_id: 'agent-1', agent_name: 'Security Reviewer', ...over };
}

export function finding(over: Partial<FindingView> = {}): FindingView {
  return {
    id: 'finding-1',
    severity: 'WARNING',
    category: 'bug',
    title: 'Possible null dereference when the charge has no customer',
    file: 'src/payments/charge.ts',
    start_line: 42,
    end_line: 47,
    rationale: 'The customer relation is optional but is dereferenced without a check.',
    suggestion: 'Guard with `if (!charge.customer) return`.',
    confidence: 0.8123,
    dismissed_at: null,
    ...over,
  };
}

export function review(over: Partial<ReviewView> = {}): ReviewView {
  return {
    id: 'review-1',
    pr_id: 'pr-482',
    agent_name: 'Security Reviewer',
    run_id: 'run-1',
    kind: 'review',
    verdict: 'request_changes',
    summary: 'Two issues need attention before merge.',
    score: 72,
    created_at: '2026-11-20T10:05:00.000Z',
    findings: [finding()],
    ...over,
  };
}

export function run(over: Partial<RunView> = {}): RunView {
  return {
    run_id: 'run-1',
    agent_id: 'agent-1',
    agent_name: 'Security Reviewer',
    status: 'done',
    error: null,
    pr_id: 'pr-482',
    repo_full_name: 'acme/payments-api',
    pr_number: 482,
    review: review(),
    ...over,
  };
}

export function convention(over: Partial<ConventionView> = {}): ConventionView {
  return {
    id: 'conv-1',
    rule: 'Use the Result type instead of throwing in domain code.',
    evidence_path: 'src/domain/result.ts',
    confidence: 0.91234,
    accepted: true,
    ...over,
  };
}

/**
 * A two-symbol blast map: `chargeCard` has 2 callers, an endpoint and a cron; `formatMoney` has
 * 1 caller; `legacyHelper` is changed but has no callers.
 * @param over Overrides.
 * @returns the map
 */
export function blast(over: Partial<BlastRadiusView> = {}): BlastRadiusView {
  return {
    changed_symbols: [
      { name: 'chargeCard', file: 'src/payments/charge.ts', kind: 'function' },
      { name: 'formatMoney', file: 'src/payments/money.ts', kind: 'function' },
      { name: 'legacyHelper', file: 'src/payments/legacy.ts', kind: 'function' },
    ],
    downstream: [
      {
        symbol: 'chargeCard',
        file: 'src/payments/charge.ts',
        callers: [
          { name: 'postCharge', file: 'src/routes/charge.ts', line: 34 },
          { name: 'retryCharge', file: 'src/jobs/retry.ts', line: 12 },
        ],
        total_callers: 2,
        endpoints_affected: ['POST /charges'],
        crons_affected: ['nightly-retry'],
      },
      {
        symbol: 'formatMoney',
        file: 'src/payments/money.ts',
        callers: [{ name: 'renderReceipt', file: 'src/routes/receipt.ts', line: 8 }],
        total_callers: 1,
        endpoints_affected: ['GET /receipts/:id'],
        crons_affected: [],
      },
    ],
    summary: '3 changed symbols · 3 callers · 2 endpoints · 1 cron/jobs',
    totals: { symbols: 3, callers: 3, endpoints: 2, crons: 1 },
    degraded: false,
    reason: null,
    indexed_sha: 'abc1234def5678',
    limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    ...over,
  };
}

const SEVERITY_CYCLE: readonly Severity[] = ['CRITICAL', 'WARNING', 'SUGGESTION'];

/**
 * A review with `count` findings whose text fields sit at the caps: 120-char titles, 50-char
 * paths, 400-char summary, rationale and suggestion of 900 characters (above the 800 cap).
 * @param count Number of findings.
 * @returns the review
 */
export function maxedReview(count = 20): ReviewView {
  const findings = Array.from({ length: count }, (_, i) =>
    finding({
      id: `finding-${i}`,
      severity: SEVERITY_CYCLE[i % 3] as Severity,
      title: `T${i}-`.padEnd(120, 't'),
      file: `src/${String(i).padStart(2, '0')}/`.padEnd(50, 'f'),
      start_line: 10 + i,
      end_line: 20 + i,
      rationale: 'r'.repeat(900),
      suggestion: 's'.repeat(900),
    }),
  );
  return review({ summary: 'S'.repeat(400), findings });
}

/**
 * A stored brief record with two risks, two review focus items, an intent snapshot and a reduced
 * blast snapshot.
 * @param over Overrides of the record fields.
 * @returns the record
 */
export function briefRecord(over: Partial<PrBriefRecordView> = {}): PrBriefRecordView {
  return {
    pr_id: 'pr-482',
    head_sha: 'abc1234',
    stale: false,
    generated_at: '2026-12-01T10:00:00.000Z',
    model: 'deepseek/deepseek-v4-flash',
    tokens_in: 5200,
    tokens_out: 640,
    cost_usd: 0.0012,
    missing: ['Blast radius callers: 0 of 3 sent (8,000-token budget)'],
    dropped: { risks: 1, review_focus: 0 },
    brief: {
      summary: 'Adds idempotency keys to the charge endpoint so retries do not double charge.',
      intent: { intent: 'Make charges idempotent', in_scope: ['charge endpoint'], out_of_scope: ['refunds'] },
      blast: { summary: '3 changed symbols · 3 callers', degraded: false, reason: null },
      risks: {
        risks: [
          {
            kind: 'db_migration',
            title: 'New unique index on charges',
            explanation: 'The migration locks the table while the index builds.',
            severity: 'high',
            file_refs: ['src/db/migrations/0042_idem.sql'],
          },
          {
            kind: 'breaking_api',
            title: 'Header required',
            explanation: 'Clients must now send Idempotency-Key.',
            severity: 'medium',
            file_refs: ['src/routes/charge.ts'],
          },
        ],
      },
      review_focus: [
        { file: 'src/payments/charge.ts', line: 42, reason: 'Key lookup races with the insert' },
        { file: 'src/routes/charge.ts', line: 10, reason: 'Header parsing' },
      ],
      history: { history: [] },
    },
    ...over,
  };
}

/**
 * A `GET /pulls/:id/brief` response.
 * @param over Overrides.
 * @returns the state
 */
export function briefState(over: Partial<PrBriefStateView> = {}): PrBriefStateView {
  return { brief: briefRecord(), generating: false, ...over };
}
