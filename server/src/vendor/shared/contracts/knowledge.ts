import { z } from 'zod';
import { FindingCategory, Severity } from './findings.js';

/**
 * Conformance, Onboarding, Eval, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding ----
export const OnboardingLink = z.object({
  label: z.string(),
  path: z.string(),
});
export type OnboardingLink = z.infer<typeof OnboardingLink>;

export const OnboardingSection = z.object({
  kind: z.string(),
  title: z.string(),
  body: z.string(), // markdown
  diagram: z.string().nullish(), // mermaid
  links: z.array(OnboardingLink),
});
export type OnboardingSection = z.infer<typeof OnboardingSection>;

export const Onboarding = z.object({
  sections: z.array(OnboardingSection),
});
export type Onboarding = z.infer<typeof Onboarding>;

// ---- Eval ----
export const EvalPerTrace = z.object({
  name: z.string(),
  pass: z.boolean(),
  expected: z.unknown(),
  actual: z.unknown(),
});
export type EvalPerTrace = z.infer<typeof EvalPerTrace>;

/**
 * Aggregate metrics of one eval run (SPEC-05 AC-94). Ratios are nullable: an empty
 * denominator is "no data" (null), never 0. Reviewed metrics count human verdicts.
 */
export const EvalRun = z.object({
  recall: z.number().min(0).max(1).nullable(),
  precision: z.number().min(0).max(1).nullable(),
  citation_accuracy: z.number().min(0).max(1).nullable(),
  reviewed_recall: z.number().min(0).max(1).nullable(),
  reviewed_precision: z.number().min(0).max(1).nullable(),
  cases_passed: z.number().int(),
  cases_failed: z.number().int(),
  cases_error: z.number().int(),
  invalid_citations: z.number().int(),
  near_misses: z.number().int(),
  unlabelled: z.number().int(),
  pairs_total: z.number().int(),
  pairs_reviewed: z.number().int(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
});
export type EvalRun = z.infer<typeof EvalRun>;

export const EvalOwnerKind = z.enum(['skill', 'agent']);
export type EvalOwnerKind = z.infer<typeof EvalOwnerKind>;

/** Case polarity: a finding the agent must produce, or one it must not (SPEC-05 AC-4, AC-6). */
export const EvalCaseType = z.enum(['must_find', 'must_not_flag']);
export type EvalCaseType = z.infer<typeof EvalCaseType>;

/** Case lifecycle: drafts are not runnable until confirmed (SPEC-05 AC-49, AC-50). */
export const EvalCaseStatus = z.enum(['draft', 'active']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

/** Outcome of one case inside a run (SPEC-05 AC-26). */
export const EvalCaseResultStatus = z.enum(['passed', 'failed', 'error']);
export type EvalCaseResultStatus = z.infer<typeof EvalCaseResultStatus>;

/**
 * One expected finding location (SPEC-05 AC-44). `end_line` >= `start_line` is a
 * cross-field rule checked by the service so the 422 can name the position (D14, D15).
 */
export const EvalExpectation = z.object({
  file: z.string().min(1),
  start_line: z.number().int().min(1),
  end_line: z.number().int().min(1),
  category: FindingCategory,
  must_mention: z.array(z.string().min(1)),
  severity: Severity.optional(),
  title: z.string().optional(),
});
export type EvalExpectation = z.infer<typeof EvalExpectation>;

/** PR metadata frozen with a case (SPEC-05 AC-14). */
export const EvalCasePrMeta = z.object({
  number: z.number().int(),
  repo_full_name: z.string(),
  title: z.string(),
  body: z.string(),
  head_sha: z.string(),
});
export type EvalCasePrMeta = z.infer<typeof EvalCasePrMeta>;

/** Latest result of a case, shown in the case list (SPEC-05 AC-26). */
export const EvalCaseLastResult = z.object({
  run_id: z.string(),
  ran_at: z.string(),
  status: EvalCaseResultStatus,
  expected: z.number().int(),
  matched: z.number().int(),
  near_misses: z.number().int(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
});
export type EvalCaseLastResult = z.infer<typeof EvalCaseLastResult>;

/** A stored eval case (SPEC-05 AC-4..AC-14). `input_files` holds the list of paths. */
export const EvalCase = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  agent_id: z.string(),
  name: z.string(),
  type: EvalCaseType,
  status: EvalCaseStatus,
  input_diff: z.string(),
  input_files: z.unknown(),
  input_meta: EvalCasePrMeta,
  expected_output: z.array(EvalExpectation),
  notes: z.string().nullish(),
  source_finding_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  last_result: EvalCaseLastResult.nullable(),
});
export type EvalCase = z.infer<typeof EvalCase>;

/** List row of a case: without the heavy diff, file list and PR meta (SPEC-05 AC-23). */
export const EvalCaseSummary = EvalCase.omit({
  input_diff: true,
  input_files: true,
  input_meta: true,
});
export type EvalCaseSummary = z.infer<typeof EvalCaseSummary>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

export const SkillSource = z.enum([
  'manual',
  'imported_file',
  'imported_url',
  'extracted',
  'community',
]);
export type SkillSource = z.infer<typeof SkillSource>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
});
export type Skill = z.infer<typeof Skill>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

// ---- Conventions ----
export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  confidence: z.number().min(0).max(1),
  accepted: z.boolean(),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;

/** Request bodies of the agents API: POST /agents, PUT /agents/:id, POST /agents/:id/skills. */
export const AgentCreateBody = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  provider: Provider,
  model: z.string().min(1),
  system_prompt: z.string().min(1),
  output_schema: z.unknown().optional(),
  strategy: ReviewStrategy.optional(),
  ci_fail_on: CiFailOn.optional(),
  repo_intel: z.boolean().optional(),
  enabled: z.boolean().optional(),
});
export type AgentCreateBody = z.infer<typeof AgentCreateBody>;

export const AgentUpdateBody = AgentCreateBody.partial();
export type AgentUpdateBody = z.infer<typeof AgentUpdateBody>;

/** Replace the whole ordered set of linked skills; each skill at most once. */
export const AgentSkillsSetBody = z
  .object({
    skill_ids: z
      .array(z.string().uuid())
      .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
        message: 'skill_ids must be unique',
      }),
  })
  .strict();
export type AgentSkillsSetBody = z.infer<typeof AgentSkillsSetBody>;

/** Largest value of a Postgres `integer` column (`agent_skills.order`). */
const PG_INT_MAX = 2_147_483_647;

/** Link one skill, appended unless a position is given. */
export const AgentSkillLinkBody = z
  .object({
    skill_id: z.string().uuid(),
    order: z.number().int().nonnegative().max(PG_INT_MAX).optional(),
  })
  .strict();
export type AgentSkillLinkBody = z.infer<typeof AgentSkillLinkBody>;

/**
 * POST /agents/:id/skills: either replace the whole ordered set (`skill_ids`) or link one
 * skill (`skill_id`). Both objects are strict, so a body that mixes them is rejected.
 */
export const AgentSkillsBody = z.union([AgentSkillsSetBody, AgentSkillLinkBody], {
  errorMap: (issue, ctx) => ({
    message:
      issue.code === 'invalid_union'
        ? 'Provide skill_ids (set/reorder) or skill_id (link one), not both'
        : ctx.defaultError,
  }),
});
export type AgentSkillsBody = z.infer<typeof AgentSkillsBody>;
