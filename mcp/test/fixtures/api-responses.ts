import type {
  ActiveRunView,
  AgentView,
  ConventionView,
  FindingView,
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
