import { z } from 'zod';
import { Finding, Verdict } from './findings.js';
import { RunSummary } from './trace.js';
import { Intent, IntentConfidence, IntentMissingContext, IntentSource, SmartDiff } from './brief.js';

/**
 * A2 — Review-Core API surface contracts. These extend the core
 * Review/Finding/Intent/SmartDiff contracts with the persisted/transport shapes
 * the reviewer endpoints return. A2 owns this file; the barrel re-exports it.
 *
 * Distinct from `Finding` (the raw LLM-output unit): `FindingRecord` adds the
 * persisted row identity + action timestamps so the UI can render accept/dismiss
 * state and the `review_id` it belongs to.
 */

/**
 * Which agent run produced a finding. Computed on read (nothing is stored on `findings`);
 * every field is nullish so older payloads still validate.
 */
export const FindingAttribution = z.object({
  agent_id: z.string().nullish(),
  agent_name: z.string().nullish(),
  run_id: z.string().nullish(),
  multi_agent_run_id: z.string().nullish(),
  source: z.enum(["local", "ci"]).nullish(),
});
export type FindingAttribution = z.infer<typeof FindingAttribution>;

export const FindingRecord = Finding.extend(FindingAttribution.shape).extend({
  review_id: z.string(),
  accepted_at: z.string().nullable(),
  dismissed_at: z.string().nullable(),
  /** Id of the eval case created from this finding, if any (SPEC-05 AC-21). */
  eval_case_id: z.string().nullish(),
});
export type FindingRecord = z.infer<typeof FindingRecord>;

/** A persisted review with its kept findings + grounding summary. */
export const ReviewRecord = z.object({
  id: z.string(),
  pr_id: z.string(),
  agent_id: z.string().nullable(),
  run_id: z.string().nullable(),
  agent_name: z.string().nullish(),
  kind: z.enum(['summary', 'review']),
  verdict: Verdict.nullable(),
  summary: z.string().nullable(),
  score: z.number().int().nullable(),
  model: z.string().nullable(),
  grounding: z.string().nullish(),
  /** USD cost of the run that produced this review; null when unknown. */
  cost_usd: z.number().nullish(),
  created_at: z.string(),
  findings: z.array(FindingRecord),
});
export type ReviewRecord = z.infer<typeof ReviewRecord>;

/**
 * Response of `POST /pulls/:id/review`. Each requested agent produces a run that
 * streams over SSE at `/runs/:runId/events`; clients subscribe per run. The
 * persisted reviews are also returned once the (synchronous) run completes.
 */
export const ReviewRunTarget = z.object({
  run_id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
});
export type ReviewRunTarget = z.infer<typeof ReviewRunTarget>;

export const ReviewRunResponse = z.object({
  pr_id: z.string(),
  runs: z.array(ReviewRunTarget),
  /** Id of the multi-agent run created for this request; null for a single-agent run. */
  multi_agent_run_id: z.string().nullable(),
  reviews: z.array(ReviewRecord),
});
export type ReviewRunResponse = z.infer<typeof ReviewRunResponse>;

/** Intent persisted for a PR (the Intent plus the pr_id it scopes and how it was computed). */
export const PrIntentRecord = Intent.extend({
  pr_id: z.string(),
  confidence: IntentConfidence,
  sources: z.array(IntentSource),
  missing_context: z.array(IntentMissingContext),
  /** Model that produced the intent; null when unknown. */
  model: z.string().nullable(),
  /** PR head sha the intent was computed for; null when unknown. */
  head_sha: z.string().nullable(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  computed_at: z.string(),
  /** True when the stored head_sha differs from the PR's current head. */
  stale: z.boolean(),
});
export type PrIntentRecord = z.infer<typeof PrIntentRecord>;

/** Smart-diff response for a PR (the SmartDiff). */
export const SmartDiffResponse = SmartDiff;
export type SmartDiffResponse = z.infer<typeof SmartDiffResponse>;

/** Lifecycle status of a review run (`agent_runs.status`). */
export const RunStatus = z.enum(['running', 'done', 'failed', 'cancelled']);
export type RunStatus = z.infer<typeof RunStatus>;

/**
 * Response of `GET /runs/:id`: the run summary with a strict status enum, the PR it ran
 * on and the review it produced.
 */
export const RunDetail = RunSummary.omit({ status: true }).extend({
  /** Run lifecycle status. */
  status: RunStatus,
  /** Id of the reviewed pull request; null when the run has no PR. */
  pr_id: z.string().nullable(),
  /** Full name of the PR's repo; null when the run has no PR. */
  repo_full_name: z.string().nullable(),
  /** GitHub PR number; null when the run has no PR. */
  pr_number: z.number().int().nullable(),
  /** Review produced by the run; null until the run is done (or when none was saved). */
  review: ReviewRecord.nullable(),
});
export type RunDetail = z.infer<typeof RunDetail>;
