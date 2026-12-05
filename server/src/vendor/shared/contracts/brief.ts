import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
 */

// ---- Intent ----
export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
});
export type Intent = z.infer<typeof Intent>;

/** How sure the classifier (after the source ceiling is applied) is about the intent. */
export const IntentConfidence = z.enum(['low', 'medium', 'high']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

/** Kind of input the intent classifier looked at. */
export const IntentSourceKind = z.enum([
  'description',
  'repo_file',
  'issue',
  'pull_request',
  'url',
  'file_list',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

/** Outcome of reading one intent source. */
export const IntentSourceStatus = z.enum(['used', 'truncated', 'unavailable', 'blocked', 'skipped']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

/** One input of the classifier: what it was, where it came from and how it went. */
export const IntentSource = z.object({
  kind: IntentSourceKind,
  /** Path, issue/PR reference or URL; a short label for description and file_list. */
  ref: z.string(),
  status: IntentSourceStatus,
  /** Characters of the source that were sent; omitted when nothing was read. */
  chars: z.number().int().optional(),
});
export type IntentSource = z.infer<typeof IntentSource>;

/**
 * Classifier output: the Intent plus the model's confidence. Flat and strict
 * (every property required) so it is usable as an OpenAI/OpenRouter strict JSON schema.
 */
export const IntentClassification = z
  .object({
    intent: z.string(),
    in_scope: z.array(z.string()),
    out_of_scope: z.array(z.string()),
    confidence: IntentConfidence,
  })
  .strict();
export type IntentClassification = z.infer<typeof IntentClassification>;

/** A human-readable note about context the classifier could not use; built by code. */
export const IntentMissingContext = z.string();
export type IntentMissingContext = z.infer<typeof IntentMissingContext>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

/** Why a blast map is incomplete; same values as the repo-intel facade's DegradedReason. */
export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

/** Aggregate counts over a blast map. */
export const BlastTotals = z.object({
  /** Number of changed symbols. */
  symbols: z.number().int().nonnegative(),
  /** Sum of total_callers over downstream (a function calling two changed symbols counts twice). */
  callers: z.number().int().nonnegative(),
  /** Number of distinct affected endpoints. */
  endpoints: z.number().int().nonnegative(),
  /** Number of distinct affected crons. */
  crons: z.number().int().nonnegative(),
});
export type BlastTotals = z.infer<typeof BlastTotals>;

/** Limits the server actually applied to this map (from repo-intel constants). */
export const BlastLimits = z.object({
  /** Cap on callers listed per changed symbol. */
  max_callers_per_symbol: z.number().int().positive(),
  /** Depth of the caller traversal. */
  bfs_depth: z.number().int().positive(),
});
export type BlastLimits = z.infer<typeof BlastLimits>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  /** Declaring file of the changed symbol. */
  file: z.string(),
  /** Callers, capped and ordered by the server. */
  callers: z.array(BlastCaller),
  /** Number of callers before the cap was applied. */
  total_callers: z.number().int().nonnegative(),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  /** Aggregate counts for the whole map. */
  totals: BlastTotals,
  /** True when the map is incomplete; see reason. */
  degraded: z.boolean(),
  /** Why the map is degraded; null when it is not. */
  reason: BlastDegradedReason.nullable(),
  /** Commit sha the index was built from; null when there is no index. */
  indexed_sha: z.string().nullable(),
  /** Limits applied to this map. */
  limits: BlastLimits,
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- Composed PR Brief (pr_brief.json) ----
export const PrBrief = z.object({
  intent: Intent,
  blast: BlastRadius,
  risks: Risks,
  history: PrHistory,
});
export type PrBrief = z.infer<typeof PrBrief>;
