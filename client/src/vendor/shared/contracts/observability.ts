import { z } from 'zod';
import { Severity } from './findings.js';
import { FindingRecord } from './review-api.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of GET /multi-agent-runs/:id
 *   - MultiAgentRunSummary one row of GET /pulls/:id/multi-agent-runs
 *   - MultiAgentCancelResult  the response of POST /multi-agent-runs/:id/cancel
 *   - AgentRunEstimate     one row of GET /agents/run-estimates
 *   - AgentColumn          one agent's column in the multi-agent view
 *   - FindingGroup / GroupTake  findings of several agents on the same place
 *   - AgentStats           per-agent quality aggregates (GET /agents/:id/stats)
 *   - CuratorResult        the cross-session memory curator outcome
 *
 * The multi-agent run is started by POST /pulls/:id/review (RunRequest.agentIds);
 * the routes are POST /pulls/:id/review, GET /multi-agent-runs/:id,
 * GET /pulls/:id/multi-agent-runs, POST /multi-agent-runs/:id/cancel and
 * GET /agents/run-estimates.
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

/** Status of one agent run (one column) inside a multi-agent run. */
export const MultiAgentColumnStatus = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);
export type MultiAgentColumnStatus = z.infer<typeof MultiAgentColumnStatus>;

/** One agent's result column in the multi-agent review. */
export const AgentColumn = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: MultiAgentColumnStatus,
  error: z.string().nullable(),
  verdict: z.string().nullable(),
  summary: z.string().nullable(),
  grounding: z.string().nullable(),
  review_id: z.string().nullable(),
  score: z.number().int().nullable(),
  duration_ms: z.number().int().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  /** The column's findings, with attribution. */
  findings: z.array(FindingRecord),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** One agent run's stance on a finding group. */
export const GroupTake = z.object({
  run_id: z.string(),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  stance: z.enum(['flagged', 'did_not_flag', 'no_result']),
  finding_id: z.string().nullable(),
  severity: Severity.nullable(),
  run_status: MultiAgentColumnStatus,
});
export type GroupTake = z.infer<typeof GroupTake>;

/**
 * Findings of several agent runs on the same place. Computed on read; not stored.
 * `takes` has one entry per column, in column order.
 */
export const FindingGroup = z.object({
  /** Id of the group's first finding. */
  id: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  title: z.string(),
  max_severity: Severity,
  flagged_count: z.number().int(),
  is_conflict: z.boolean(),
  /** At most one finding per agent run. */
  findings: z.array(FindingRecord),
  takes: z.array(GroupTake),
});
export type FindingGroup = z.infer<typeof FindingGroup>;

/** Overall status of a multi-agent run. */
export const MultiAgentRunStatus = z.enum(['running', 'done', 'partial', 'failed']);
export type MultiAgentRunStatus = z.infer<typeof MultiAgentRunStatus>;

/** Response of GET /multi-agent-runs/:id. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  repo_id: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string(),
  ran_at: z.string(),
  completed_at: z.string().nullable(),
  retry_of_id: z.string().nullable(),
  status: MultiAgentRunStatus,
  agent_count: z.number().int(),
  wall_clock_ms: z.number().int().nullable(),
  total_tokens: z.number().int(),
  total_cost_usd: z.number().nullable(),
  columns: z.array(AgentColumn),
  groups: z.array(FindingGroup),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** One row of GET /pulls/:id/multi-agent-runs. */
export const MultiAgentRunSummary = z.object({
  id: z.string(),
  pr_id: z.string(),
  ran_at: z.string(),
  completed_at: z.string().nullable(),
  status: MultiAgentRunStatus,
  agent_count: z.number().int(),
  wall_clock_ms: z.number().int().nullable(),
  total_cost_usd: z.number().nullable(),
  retry_of_id: z.string().nullable(),
});
export type MultiAgentRunSummary = z.infer<typeof MultiAgentRunSummary>;

/** Response of POST /multi-agent-runs/:id/cancel. */
export const MultiAgentCancelResult = z.object({ cancelled: z.number().int() });
export type MultiAgentCancelResult = z.infer<typeof MultiAgentCancelResult>;

/** One row of GET /agents/run-estimates: medians over the agent's recent runs. */
export const AgentRunEstimate = z.object({
  agent_id: z.string(),
  model: z.string(),
  sample_size: z.number().int().min(0).max(10),
  median_duration_ms: z.number().int().nullable(),
  median_cost_usd: z.number().nullable(),
});
export type AgentRunEstimate = z.infer<typeof AgentRunEstimate>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

/** A single (date, value) point for a sparkline/trend. */
export const StatPoint = z.object({ label: z.string(), value: z.number() });
export type StatPoint = z.infer<typeof StatPoint>;

export const AgentStats = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  runs: z.number().int(),
  findings_total: z.number().int(),
  /** accept-rate is the headline quality signal. 0..1 over acted findings. */
  accepted: z.number().int(),
  dismissed: z.number().int(),
  pending: z.number().int(),
  accept_rate: z.number().nullable(),
  dismiss_rate: z.number().nullable(),
  avg_findings_per_run: z.number().nullable(),
  total_cost_usd: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  avg_latency_ms: z.number().nullable(),
  findings_by_severity: z.object({
    CRITICAL: z.number().int(),
    WARNING: z.number().int(),
    SUGGESTION: z.number().int(),
  }),
  /** recent runs for a small trend chart (oldest→newest). */
  trend: z.array(StatPoint),
});
export type AgentStats = z.infer<typeof AgentStats>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;
