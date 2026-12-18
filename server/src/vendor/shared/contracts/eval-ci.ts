import { z } from 'zod';
import { Verdict, Finding } from './findings.js';
import { EvalRun, EvalOwnerKind, Conformance, Provider, CiFailOn } from './knowledge.js';
import {
  EvalCaseType,
  EvalCaseResultStatus,
  EvalExpectation,
  Provider as EvalProvider,
  ReviewStrategy as EvalStrategy,
} from './knowledge.js';

/**
 * A4 — Eval / CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `EvalRun`, `EvalCase`, `EvalOwnerKind`, `Conformance` live in `knowledge.ts`;
 * here we add the *API-facing* request/response shapes (records persisted in
 * `eval_runs`, `eval_run_results`, `composed_reviews`, `ci_installations`,
 * `ci_runs`, `conformance_checks`) plus the eval run, compare and dashboard
 * shapes of the SPEC-05 routes.
 */

// ===========================================================================
// Eval — case input, runs, results, compare and dashboard (SPEC-05 routes)
// ===========================================================================

/** Create/update payload for an eval case. The service validates the expectations (D15). */
export const EvalCaseInput = z.object({
  name: z.string(),
  notes: z.string().nullable(),
  expected_output: z.unknown(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

/** Details of the 409 returned when a finding already has an eval case (SPEC-05 AC-12). */
export const EvalCaseConflict = z.object({ case_id: z.string() });
export type EvalCaseConflict = z.infer<typeof EvalCaseConflict>;

/** Lifecycle of an eval run (SPEC-05 AC-67, AC-76). */
export const EvalRunStatus = z.enum(['running', 'done', 'failed', 'cancelled', 'interrupted']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

/** A skill as it was when the run started (SPEC-05 AC-58). */
export const EvalSkillSnapshot = z.object({
  name: z.string(),
  version: z.number().int(),
  text: z.string(),
});
export type EvalSkillSnapshot = z.infer<typeof EvalSkillSnapshot>;

/** The agent configuration frozen at run start (SPEC-05 AC-58, AC-59). */
export const EvalConfigSnapshot = z.object({
  agent_version: z.number().int(),
  provider: EvalProvider,
  model: z.string(),
  strategy: EvalStrategy,
  system_prompt: z.string(),
  skills: z.array(EvalSkillSnapshot),
});
export type EvalConfigSnapshot = z.infer<typeof EvalConfigSnapshot>;

/** One eval run (one row in `eval_runs`) with its aggregate metrics (SPEC-05 AC-94). */
export const EvalRunRecord = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string().optional(),
  status: EvalRunStatus,
  ran_at: z.string(),
  finished_at: z.string().nullable(),
  cases_total: z.number().int(),
  cases_done: z.number().int(),
  agent_version: z.number().int(),
  model: z.string(),
  config_hash: z.string(),
  dataset_fingerprint: z.string(),
  metrics: EvalRun,
});
export type EvalRunRecord = z.infer<typeof EvalRunRecord>;

/** How a finding was paired with an expectation (SPEC-05 AC-81..AC-92). */
export const EvalPairKind = z.enum(['match', 'violation', 'near_miss']);
export type EvalPairKind = z.infer<typeof EvalPairKind>;

/** Human verdict on a pair (SPEC-05 AC-99..AC-101). */
export const EvalPairVerdict = z.enum(['wrong_issue', 'actually_correct']);
export type EvalPairVerdict = z.infer<typeof EvalPairVerdict>;

/** One expectation/finding pairing, by index into the result's lists. */
export const EvalPair = z.object({
  kind: EvalPairKind,
  expectation_index: z.number().int(),
  finding_index: z.number().int(),
  verdict: EvalPairVerdict.nullable(),
});
export type EvalPair = z.infer<typeof EvalPair>;

/** Result of one case inside a run, with frozen case copies (SPEC-05 AC-57, AC-108, D25). */
export const EvalCaseResult = z.object({
  id: z.string(),
  position: z.number().int(),
  case_id: z.string().nullable(),
  case_name: z.string(),
  case_type: EvalCaseType,
  expectations: z.array(EvalExpectation),
  status: EvalCaseResultStatus,
  error: z.string().nullable(),
  findings: z.array(Finding),
  returned_count: z.number().int(),
  dropped_count: z.number().int(),
  pairs: z.array(EvalPair),
  unlabelled_count: z.number().int(),
  near_miss_count: z.number().int(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  case_changed: z.boolean(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

/** A run with its config snapshot and per-case results. */
export const EvalRunDetail = EvalRunRecord.extend({
  config_snapshot: EvalConfigSnapshot,
  results: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

/** Body of `POST /agents/:id/eval-runs`: optional subset of case ids (SPEC-05 AC-53). */
export const EvalRunStartBody = z.object({
  case_ids: z.array(z.string().uuid()).min(1).optional(),
});
export type EvalRunStartBody = z.infer<typeof EvalRunStartBody>;

/** Body of `PUT /eval-runs/:id/verdicts`; `null` clears a verdict (SPEC-05 AC-99). */
export const EvalVerdictBody = z.object({
  result_id: z.string().uuid(),
  pair_index: z.number().int().min(0),
  verdict: EvalPairVerdict.nullable(),
});
export type EvalVerdictBody = z.infer<typeof EvalVerdictBody>;

/** Change between two runs, in percentage points; null when either side has no data. */
export const EvalDeltas = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  pass_rate: z.number().nullable(),
});
export type EvalDeltas = z.infer<typeof EvalDeltas>;

/** One point on the agent trend (per run, chronological). */
export const EvalTrendPoint = z.object({
  run_id: z.string(),
  ran_at: z.string(),
  agent_version: z.number().int(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  pass_rate: z.number().nullable(),
  cost_usd: z.number().nullable(),
  dataset_fingerprint: z.string(),
  dataset_changed: z.boolean(),
});
export type EvalTrendPoint = z.infer<typeof EvalTrendPoint>;

/** Response of `GET /agents/:id/eval-runs`. */
export const EvalRunHistory = z.object({
  runs: z.array(EvalRunRecord),
  headline: EvalRun.nullable(),
  previous: EvalRun.nullable(),
  deltas: EvalDeltas.nullable(),
  trend: z.array(EvalTrendPoint),
  last_known_cost_usd: z.number().nullable(),
});
export type EvalRunHistory = z.infer<typeof EvalRunHistory>;

/**
 * One agent row on the eval dashboard. `headline_version` and `headline_ran_at` describe the
 * headline run, so the row can show "vN · date" without it being among the recent runs
 * (SPEC-05 AC-125); both are null exactly when `headline` is null.
 */
export const EvalDashboardAgent = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  provider: z.string(),
  model: z.string(),
  headline: EvalRun.nullable(),
  headline_version: z.number().int().nullable(),
  headline_ran_at: z.string().nullable(),
  recall_trend: z.array(z.number().nullable()),
});
export type EvalDashboardAgent = z.infer<typeof EvalDashboardAgent>;

/** Response of `GET /evals/dashboard`; `alert` is always null (SPEC-05 AC-130). */
export const EvalDashboard = z.object({
  agents: z.array(EvalDashboardAgent),
  recent_runs: z.array(EvalRunRecord),
  alert: z.string().nullable(),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;

/** Outcome of a case in one side of a compare (SPEC-05 AC-116, AC-151). */
export const EvalCaseOutcome = z.enum(['passed', 'failed', 'error', 'not_executed']);
export type EvalCaseOutcome = z.infer<typeof EvalCaseOutcome>;

/** One side of a compare: the run plus its frozen config. */
export const EvalCompareSide = EvalRunRecord.extend({
  config_snapshot: EvalConfigSnapshot,
});
export type EvalCompareSide = z.infer<typeof EvalCompareSide>;

/** A metric on both sides with its delta (percentage points, or USD for cost). */
export const EvalCompareValue = z.object({
  old: z.number().nullable(),
  new: z.number().nullable(),
  delta: z.number().nullable(),
});
export type EvalCompareValue = z.infer<typeof EvalCompareValue>;

/** Metrics recomputed over the comparable cases only (SPEC-05 AC-117). */
export const EvalCompareMetrics = z.object({
  recall: EvalCompareValue,
  precision: EvalCompareValue,
  citation_accuracy: EvalCompareValue,
  pass_rate: EvalCompareValue,
  cost_usd: EvalCompareValue,
});
export type EvalCompareMetrics = z.infer<typeof EvalCompareMetrics>;

/** A case whose outcome differs, or that cannot be compared, between two runs. */
export const EvalCompareCase = z.object({
  case_id: z.string().nullable(),
  case_name: z.string(),
  old: EvalCaseOutcome,
  new: EvalCaseOutcome,
});
export type EvalCompareCase = z.infer<typeof EvalCompareCase>;

/** Response of `GET /eval-runs/compare` (SPEC-05 AC-116..AC-122, AC-151). */
export const EvalCompare = z.object({
  old: EvalCompareSide,
  new: EvalCompareSide,
  comparable_cases: z.number().int(),
  mechanical: EvalCompareMetrics,
  reviewed: EvalCompareMetrics,
  dataset: z.object({
    same: z.boolean(),
    added: z.number().int(),
    removed: z.number().int(),
    edited: z.number().int(),
  }),
  config: z.object({
    same: z.boolean(),
    skills_added: z.array(z.string()),
    skills_removed: z.array(z.string()),
    skills_changed: z.array(z.string()),
  }),
  flips: z.array(EvalCompareCase),
  not_comparable: z.array(EvalCompareCase),
});
export type EvalCompare = z.infer<typeof EvalCompare>;

/** Query of `GET /eval-runs/compare`. */
export const EvalCompareQuery = z.object({
  old: z.string().uuid(),
  new: z.string().uuid(),
});
export type EvalCompareQuery = z.infer<typeof EvalCompareQuery>;

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

/** Pull-request events that trigger the exported workflow. */
export const CiTriggerEvent = z.enum(['opened', 'synchronize', 'reopened']);
export type CiTriggerEvent = z.infer<typeof CiTriggerEvent>;

/** Where the runner posts its result on the pull request. */
export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export type CiPostAs = z.infer<typeof CiPostAs>;

/** The review verdict a CI run reports. */
export const CiVerdict = z.enum(['APPROVE', 'COMMENT', 'REQUEST_CHANGES']);
export type CiVerdict = z.infer<typeof CiVerdict>;

/** Whether a CI run could be tied to its installation and head commit. */
export const CiVerification = z.enum(['verified', 'unverified']);
export type CiVerification = z.infer<typeof CiVerification>;

/** Lifecycle of a CI installation. */
export const CiInstallationStatus = z.enum(['pending', 'active', 'closed', 'removed']);
export type CiInstallationStatus = z.infer<typeof CiInstallationStatus>;

/** Whether the `OPENROUTER_API_KEY` repository secret exists in the target repo. */
export const CiSecretStatus = z.enum(['set', 'not_set', 'unknown']);
export type CiSecretStatus = z.infer<typeof CiSecretStatus>;

/** Status filter of the CI Runs page. */
export const CiRunsStatusFilter = z.enum(['running', 'completed', 'failed', 'unverified']);
export type CiRunsStatusFilter = z.infer<typeof CiRunsStatusFilter>;

/** Time range filter of the CI Runs page. */
export const CiRunsRange = z.enum(['24h', '7d', '30d', 'all']);
export type CiRunsRange = z.infer<typeof CiRunsRange>;

/** `owner/name` of a GitHub repository. */
const CiRepoName = z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);

/** One generated file in the CI bundle (path + editable contents). */
export const CiFile = z.object({
  path: z.string(),
  contents: z.string(),
  editable: z.boolean().default(true),
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`CiService.agentYaml`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  /**
   * Tolerate both a missing key and an explicit `null` (YAML `skills:` with no
   * value parses to null, which `.default([])` does NOT catch) — normalize both
   * to an empty array so manifests without skills validate cleanly.
   */
  skills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  /**
   * CI gate policy (see CiFailOn) — when the posted review should BLOCK
   * (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
   */
  ci_fail_on: CiFailOn.default('critical'),
  /** Agent version at export time; absent in older manifests. */
  version: z.number().int().min(1).nullish(),
  /** Version of each skill (by slug) at export time; absent in older manifests. */
  skill_versions: z.record(z.string(), z.number().int().min(1)).nullish(),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Request body for `POST /agents/:id/export-ci/preview` and the export routes. */
export const CiExportInput = z.object({
  repo: CiRepoName.max(200),
  /** Routes accept only `gha`. */
  target: CiTarget.default('gha'),
  post_as: CiPostAs.default('github_review'),
  /** Must contain `opened` and `synchronize`, without duplicates. */
  triggers: z
    .array(CiTriggerEvent)
    .default(['opened', 'synchronize'])
    .refine((t) => new Set(t).size === t.length, { message: 'triggers must not contain duplicates' })
    .refine((t) => t.includes('opened') && t.includes('synchronize'), {
      message: 'triggers must contain opened and synchronize',
    }),
  /** Base branch; the server uses the repository's default branch when omitted. */
  base: z.string().min(1).optional(),
  /** The edited workflow; over the limit is a 422. */
  workflow: z.string().max(20000).optional(),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiExportInputBody = z.input<typeof CiExportInput>;

/** A GitHub repository as seen by the export wizard. */
export const CiRepoInfo = z.object({
  full_name: z.string(),
  github_repo_id: z.number().int(),
  default_branch: z.string(),
  private: z.boolean(),
  can_push: z.boolean(),
});
export type CiRepoInfo = z.infer<typeof CiRepoInfo>;

/** Query of the repository check route. */
export const CiRepoCheckQuery = z.object({
  repo: CiRepoName,
  agent_id: z.string().uuid(),
});
export type CiRepoCheckQuery = z.infer<typeof CiRepoCheckQuery>;

/** Result of checking a repository before export. */
export const CiRepoCheck = z.object({
  repo: CiRepoInfo,
  mode: z.enum(['install', 'update', 'blocked']),
  blocked_reason: z.enum(['other_agent_installed', 'no_push']).nullable(),
  installed_agent: z.object({ agent_id: z.string(), agent_name: z.string() }).nullable(),
  openrouter_secret: CiSecretStatus,
});
export type CiRepoCheck = z.infer<typeof CiRepoCheck>;

/** One file of the export preview. `contents` is null for every runner file. */
export const CiPreviewFile = z.object({
  path: z.string(),
  kind: z.enum(['manifest', 'skill', 'memory', 'runner', 'workflow']),
  contents: z.string().nullable(),
  editable: z.boolean(),
  size_bytes: z.number().int(),
  sha256: z.string(),
});
export type CiPreviewFile = z.infer<typeof CiPreviewFile>;

/** A rule the generated or edited workflow breaks. */
export const CiWorkflowViolation = z.object({
  rule: z.enum([
    'pull_request_target',
    'permissions',
    'unpinned_action',
    'foreign_secret',
    'untrusted_interpolation',
    'fork_guard',
  ]),
  line: z.number().int().nullable(),
  message: z.string(),
});
export type CiWorkflowViolation = z.infer<typeof CiWorkflowViolation>;

/** Response of the export preview route. */
export const CiExportPreview = z.object({
  repo: CiRepoInfo,
  mode: z.enum(['install', 'update']),
  base_branch: z.string(),
  branch: z.literal('devdigest/ci'),
  check_name: z.literal('devdigest-review'),
  workflow_version: z.number().int(),
  generated_workflow: z.string(),
  files: z.array(CiPreviewFile),
  /** The runner files themselves are entries of `files` with `kind: 'runner'`. */
  runner: z.object({ available: z.boolean(), digest: z.string().nullable() }),
  violations: z.array(CiWorkflowViolation),
  openrouter_secret: CiSecretStatus,
});
export type CiExportPreview = z.infer<typeof CiExportPreview>;

/** One export of an installation (kept in `ci_installations.exported_versions`). */
export const CiExportedVersion = z.object({
  exported_at: z.string(),
  agent_version: z.number().int(),
  workflow_version: z.number().int(),
  post_as: CiPostAs,
  triggers: z.array(CiTriggerEvent),
  runner_digest: z.string().nullable(),
  generated_workflow_blob_sha: z.string(),
  manifest_path: z.string(),
  /** Every exported file, runner files included. */
  files: z.array(z.object({ path: z.string(), blob_sha: z.string() })),
});
export type CiExportedVersion = z.infer<typeof CiExportedVersion>;

export const CiRunStatus = z.enum(['succeeded', 'failed', 'no_findings', 'running']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

/**
 * A CI run row (mirrors `ci_runs`) — ingested from GitHub Actions artifacts.
 * Completed = `succeeded` or `no_findings`. An unverified run keeps the status
 * derived from its result file when that file parsed, else `failed`.
 */
export const CiRun = z.object({
  id: z.string(),
  ci_installation_id: z.string().nullable(),
  agent_id: z.string().nullable(),
  agent_run_id: z.string().nullable(),
  /** Display name of the agent. */
  agent: z.string().nullish(),
  agent_version: z.number().int().nullable(),
  repo: z.string(),
  github_repo_id: z.number().int(),
  pr_number: z.number().int().nullable(),
  pr_title: z.string().nullable(),
  head_sha: z.string().nullable(),
  github_run_id: z.number().int(),
  run_attempt: z.number().int(),
  /** Run page on GitHub. */
  github_url: z.string().nullable(),
  ran_at: z.string().nullable(),
  status: CiRunStatus,
  verdict: CiVerdict.nullable(),
  verification: CiVerification.nullable(),
  reason: z.string().nullable(),
  findings_count: z.number().int().nullable(),
  critical: z.number().int().nullable(),
  warning: z.number().int().nullable(),
  suggestion: z.number().int().nullable(),
  blockers: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  duration_s: z.number().nullish(),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  runner_version: z.string().nullable(),
  runner_digest: z.string().nullable(),
  skill_versions: z.record(z.string(), z.number().int()).nullable(),
  /** `'gha'`. */
  source: z.string().nullable(),
});
export type CiRun = z.infer<typeof CiRun>;

/** A persisted CI installation (mirrors `ci_installations`). */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  github_repo_id: z.number().int(),
  target_type: CiTarget,
  base_branch: z.string(),
  branch: z.string(),
  pr_number: z.number().int().nullable(),
  pr_url: z.string().nullable(),
  status: CiInstallationStatus,
  post_as: CiPostAs,
  triggers: z.array(CiTriggerEvent),
  agent_version: z.number().int(),
  workflow_version: z.number().int(),
  openrouter_secret: CiSecretStatus.nullable(),
  installed_at: z.string(),
  updated_at: z.string(),
  last_refreshed_at: z.string().nullable(),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** An installation with its freshness and its latest run. */
export const CiInstallationView = CiInstallation.extend({
  /** Null when the runner is not built. */
  up_to_date: z.boolean().nullable(),
  last_run: CiRun.nullable(),
});
export type CiInstallationView = z.infer<typeof CiInstallationView>;

/** CI state of one agent (the CI tab of the agent page). */
export const AgentCiState = z.object({
  agent_id: z.string(),
  agent_version: z.number().int(),
  /** The current workflow template version. */
  workflow_version: z.number().int(),
  exportable: z.boolean(),
  not_exportable_reason: z.enum(['agent_disabled', 'provider_not_supported']).nullable(),
  runner_available: z.boolean(),
  installations: z.array(CiInstallationView),
});
export type AgentCiState = z.infer<typeof AgentCiState>;

/** Response of the export route. */
export const CiExport = z.object({
  installation: CiInstallation,
  files: z.array(CiPreviewFile),
  pr_url: z.string().nullable(),
});
export type CiExport = z.infer<typeof CiExport>;

/**
 * The artifact shape uploaded by the CI action (`devdigest-result.json`), version 2.
 * Ingested back on refresh to populate `ci_runs`. The provenance fields (`repo_id`,
 * `head_sha`, `run_id`, `run_attempt`) are required.
 */
export const CiResultArtifact = z.object({
  schema_version: z.literal(2),
  findings_count: z.number().int().min(0),
  critical: z.number().int().min(0),
  warning: z.number().int().min(0),
  suggestion: z.number().int().min(0),
  cost_usd: z.number().min(0).nullable(),
  duration_ms: z.number().int().min(0),
  agent: z.string().min(1).max(200),
  /** Runner version. */
  version: z.string(),
  pr_number: z.number().int().min(1),
  repo: CiRepoName,
  repo_id: z.number().int().min(1),
  head_sha: z.string().regex(/^[0-9a-fA-F]{40}$/),
  run_id: z.number().int().min(1),
  run_attempt: z.number().int().min(1),
  verdict: CiVerdict,
  blockers: z.number().int().min(0),
  gate_triggered: z.boolean(),
  ci_fail_on: CiFailOn,
  provider: Provider,
  model: z.string().min(1).max(200),
  agent_version: z.number().int().nullable(),
  skill_versions: z.record(z.string(), z.number().int()).nullable(),
  tokens_in: z.number().int().min(0),
  tokens_out: z.number().int().min(0),
  score: z.number().int().min(0).max(100),
  grounding: z.string().max(100),
});
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

/** Query of `GET /ci-runs` and the per-agent CI history. */
export const CiRunsQuery = z.object({
  agent_id: z.string().uuid().optional(),
  repo: z.string().optional(),
  status: CiRunsStatusFilter.optional(),
  /** The CI Runs page always sends it (default `7d` on the client); the CI tab history sends none. */
  range: CiRunsRange.default('all'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type CiRunsQuery = z.infer<typeof CiRunsQuery>;

/** One page of CI runs. */
export const CiRunsPage = z.object({
  items: z.array(CiRun),
  next_cursor: z.string().nullable(),
  /** True when the workspace has at least one CI run, whatever the filters and range. */
  workspace_has_runs: z.boolean(),
  workspace_has_installations: z.boolean(),
});
export type CiRunsPage = z.infer<typeof CiRunsPage>;

/** Body of the refresh route; the body itself may be omitted. */
export const CiRefreshInput = z.object({ agent_id: z.string().uuid().optional() }).nullish();
export type CiRefreshInput = z.infer<typeof CiRefreshInput>;

/** A repository the refresh could not read. */
export const CiRefreshError = z.object({
  repo: z.string(),
  code: z.enum(['not_found', 'forbidden', 'rate_limited', 'unavailable']),
  message: z.string(),
  retry_at: z.string().nullable(),
});
export type CiRefreshError = z.infer<typeof CiRefreshError>;

/** Result of the refresh route. */
export const CiRefreshResult = z.object({
  refreshed_at: z.string(),
  installations_checked: z.number().int(),
  ingested: z.number().int(),
  unverified: z.number().int(),
  failed: z.number().int(),
  running: z.number().int(),
  errors: z.array(CiRefreshError),
});
export type CiRefreshResult = z.infer<typeof CiRefreshResult>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
