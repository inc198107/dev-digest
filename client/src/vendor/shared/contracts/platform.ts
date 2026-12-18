import { z } from 'zod';
import { Provider } from './knowledge.js';
import { Finding } from './findings.js';

/**
 * Platform / scaffolding DTOs owned by F1:
 *  - settings (GET/PUT /settings, POST /settings/test-connection)
 *  - repos (POST/GET /repos, refresh, delete)
 *  - pulls (GET /repos/:id/pulls, GET /pulls/:id)
 *  - context (Project Context folder)
 */

// ---- Feature → model selection ----
/** System LLM features whose model is selectable in Settings (per-workspace). */
export const FeatureModelId = z.enum([
  'onboarding',
  'review_intent',
  'risk_brief',
  'conformance',
  'conventions',
]);
export type FeatureModelId = z.infer<typeof FeatureModelId>;

/** A chosen provider + model for one feature. */
export const FeatureModelChoice = z.object({
  provider: Provider,
  model: z.string().min(1),
});
export type FeatureModelChoice = z.infer<typeof FeatureModelChoice>;

/**
 * Registry of the selectable features: stable id, display label, and the
 * built-in default used when the workspace hasn't overridden the choice. The
 * defaults MIRROR each module's constants, so behaviour is unchanged until a
 * model is explicitly picked.
 */
export interface FeatureModelDef {
  id: FeatureModelId;
  label: string;
  description: string;
  defaultProvider: Provider;
  defaultModel: string;
}
export const FEATURE_MODELS: FeatureModelDef[] = [
  {
    id: 'onboarding',
    label: 'Onboarding Tour',
    description: 'Writes the per-repo onboarding tour.',
    defaultProvider: 'openrouter',
    defaultModel: 'deepseek/deepseek-v4-flash',
  },
  {
    id: 'review_intent',
    label: 'PR Review · Intent',
    description: 'Derives a PR’s intent and scope before review.',
    defaultProvider: 'openrouter',
    defaultModel: 'deepseek/deepseek-v4-flash',
  },
  {
    id: 'risk_brief',
    label: 'Risk Brief',
    description: 'Assesses merge risks for a pull request.',
    defaultProvider: 'openrouter',
    defaultModel: 'deepseek/deepseek-v4-flash',
  },
  {
    id: 'conformance',
    label: 'Conformance',
    description: 'Checks a PR against the project spec.',
    defaultProvider: 'openai',
    defaultModel: 'gpt-4.1',
  },
  {
    id: 'conventions',
    label: 'Conventions',
    description: 'Extracts coding conventions from the repo.',
    defaultProvider: 'openai',
    defaultModel: 'gpt-5.4',
  },
];

// ---- Settings ----
/**
 * Non-secret prefs/config. Secrets (API keys) are NOT stored here — they go
 * through SecretsProvider (.env in MVP). Settings is a flat key/value bag,
 * surfaced as a typed object for the well-known keys.
 */
export const SettingsKnown = z.object({
  polling_interval_min: z.number().int().min(1).default(5),
  theme: z.enum(['dark', 'light']).default('dark'),
  density: z.enum(['regular', 'compact']).default('regular'),
  sync_to_folder: z.boolean().default(true),
  automatic_reviews: z.boolean().default(false),
  /** Per-feature model overrides (provider+model), keyed by FeatureModelId. */
  feature_models: z.record(FeatureModelId, FeatureModelChoice).default({}),
});
export type SettingsKnown = z.infer<typeof SettingsKnown>;

/** Full settings payload: well-known keys + arbitrary extras. */
export const Settings = SettingsKnown.passthrough();
export type Settings = z.infer<typeof Settings>;

export const SettingsUpdate = Settings.partial();
export type SettingsUpdate = z.infer<typeof SettingsUpdate>;

// ---- Connection test ----
export const ConnTestProvider = z.enum(['openai', 'anthropic', 'openrouter', 'github']);
export type ConnTestProvider = z.infer<typeof ConnTestProvider>;

export const ConnTestRequest = z.object({
  provider: ConnTestProvider,
  /** Optional API key/PAT to persist and then test (BYO key from the UI). */
  key: z.string().min(1).optional(),
});
export type ConnTestRequest = z.infer<typeof ConnTestRequest>;

export const ConnTestResult = z.object({
  provider: ConnTestProvider,
  ok: z.boolean(),
  message: z.string(),
  detail: z.unknown().optional(),
});
export type ConnTestResult = z.infer<typeof ConnTestResult>;

// ---- Secrets status (which provider keys are configured; never the values) ----
/** Boolean per provider: true ⇒ a key/PAT is stored. The value is never exposed. */
export const SecretsStatus = z.object({
  openai: z.boolean(),
  anthropic: z.boolean(),
  openrouter: z.boolean(),
  github: z.boolean(),
});
export type SecretsStatus = z.infer<typeof SecretsStatus>;

// ---- Repos ----
export const RepoInput = z.object({
  url: z.string().url(),
});
export type RepoInput = z.infer<typeof RepoInput>;

export const Repo = z.object({
  id: z.string(),
  workspace_id: z.string(),
  owner: z.string(),
  name: z.string(),
  full_name: z.string(),
  default_branch: z.string(),
  clone_path: z.string().nullable(),
  last_polled_at: z.string().nullable(),
  created_by: z.string().nullable(),
});
export type Repo = z.infer<typeof Repo>;

// ---- Pull requests ----
export const PrStatus = z.enum(['needs_review', 'reviewed', 'stale', 'open', 'closed', 'merged']);
export type PrStatus = z.infer<typeof PrStatus>;

/**
 * `owner/name` of a GitHub repository (e.g. `acme/payments-api`). Both segments allow
 * letters, digits, `_`, `.` and `-`; length is capped at 200. Comparison against stored
 * names is case-insensitive (GitHub semantics) and is done by the server, not here.
 */
export const RepoFullName = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
export type RepoFullName = z.infer<typeof RepoFullName>;

/** Query of `GET /pulls/lookup`: resolve a synced PR by repo full name and PR number. */
export const PullLookupQuery = z.object({
  /** Repository as `owner/name`. */
  repo: RepoFullName,
  /**
   * GitHub PR number; coerced from the query string, must be a positive integer that fits
   * Postgres `integer` (int4), so an oversized value is a 422 instead of a database error.
   */
  number: z.coerce.number().int().positive().max(2_147_483_647),
});
export type PullLookupQuery = z.infer<typeof PullLookupQuery>;

/**
 * Why a lookup returned 404 (carried in the error envelope `details.reason`):
 * `repo_not_connected` — no such repo in the workspace; `pr_not_synced` — the repo is
 * connected but the PR is not imported yet.
 */
export const PullLookupNotFoundReason = z.enum(['repo_not_connected', 'pr_not_synced']);
export type PullLookupNotFoundReason = z.infer<typeof PullLookupNotFoundReason>;

/** Response of `GET /pulls/lookup`: the identifiers and headline data of a synced PR. */
export const PullLookupResult = z.object({
  /** Id of the connected repo. */
  repo_id: z.string(),
  /** Repo full name as stored (original casing). */
  repo_full_name: z.string(),
  /** Id of the pull request row; used by the review endpoints. */
  pr_id: z.string(),
  /** GitHub PR number. */
  number: z.number().int(),
  title: z.string(),
  status: PrStatus,
  /** Head commit sha the PR was last synced at. */
  head_sha: z.string(),
  /** Last update time (ISO string); null when unknown. */
  updated_at: z.string().nullable(),
});
export type PullLookupResult = z.infer<typeof PullLookupResult>;

/** One finding of a PR's latest review batch, as the PR-list popover shows it. */
export const PrFindingItem = Finding.pick({
  id: true,
  severity: true,
  category: true,
  title: true,
  file: true,
  start_line: true,
  end_line: true,
  confidence: true,
  rationale: true,
});
export type PrFindingItem = z.infer<typeof PrFindingItem>;

/** Findings of a PR's latest review batch: per-severity counts plus the items behind them. */
export const PrFindingsSummary = z.object({
  /** Findings per contract severity level; every level is present, `0` when it has none. */
  counts: z.object({
    CRITICAL: z.number().int().nonnegative(),
    WARNING: z.number().int().nonnegative(),
    SUGGESTION: z.number().int().nonnegative(),
  }),
  /** The findings themselves, most severe first. */
  items: z.array(PrFindingItem),
});
export type PrFindingsSummary = z.infer<typeof PrFindingsSummary>;

export const PrMeta = z.object({
  id: z.string().nullish(),
  number: z.number().int(),
  title: z.string(),
  author: z.string(),
  branch: z.string(),
  base: z.string(),
  head_sha: z.string(),
  additions: z.number().int(),
  deletions: z.number().int(),
  files_count: z.number().int(),
  status: PrStatus,
  opened_at: z.string().nullish(),
  updated_at: z.string().nullish(),
  // Latest-review score (list endpoint only; null/absent until reviewed).
  score: z.number().int().nullish(),
  /** USD cost of the latest review batch (list endpoint only; null when unknown). */
  cost_usd: z.number().nullish(),
  /** Findings of the latest review batch (list endpoint only; null until a batch has a done run). */
  findings: PrFindingsSummary.nullish(),
});
export type PrMeta = z.infer<typeof PrMeta>;

export const PrFile = z.object({
  path: z.string(),
  additions: z.number().int(),
  deletions: z.number().int(),
  patch: z.string().nullish(),
});
export type PrFile = z.infer<typeof PrFile>;

export const PrCommit = z.object({
  sha: z.string(),
  message: z.string(),
  author: z.string(),
  committed_at: z.string().nullish(),
});
export type PrCommit = z.infer<typeof PrCommit>;

export const IssueMeta = z.object({
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.string(),
});
export type IssueMeta = z.infer<typeof IssueMeta>;

export const PrDetail = PrMeta.extend({
  body: z.string().nullish(),
  files: z.array(PrFile),
  commits: z.array(PrCommit),
  linked_issue: IssueMeta.nullish(),
});
export type PrDetail = z.infer<typeof PrDetail>;

// ---- PR review (inline) comments ----
/**
 * A GitHub PR review comment anchored to a diff line. Mirrors the fields the
 * "Files changed" tab needs to render threads inline; `line` is the position in
 * the current diff (null when GitHub can no longer anchor it → `is_outdated`).
 */
export const PrReviewComment = z.object({
  id: z.number().int(),
  path: z.string(),
  line: z.number().int().nullable(),
  original_line: z.number().int().nullable(),
  side: z.enum(['LEFT', 'RIGHT']),
  body: z.string(),
  user: z.string(),
  created_at: z.string(),
  html_url: z.string(),
  in_reply_to_id: z.number().int().nullable(),
  /** GitHub couldn't anchor it to the current diff (line == null). */
  is_outdated: z.boolean(),
});
export type PrReviewComment = z.infer<typeof PrReviewComment>;

/** Body for POST /pulls/:id/comments (create one inline comment / reply). */
export const PrCommentInput = z.object({
  path: z.string().min(1),
  line: z.number().int().positive(),
  side: z.enum(['LEFT', 'RIGHT']).optional(),
  body: z.string().min(1),
  /** Reply to an existing review comment thread (its comment id). */
  in_reply_to: z.number().int().optional(),
});
export type PrCommentInput = z.infer<typeof PrCommentInput>;

// ---- Run request (review trigger; owned by A2, contract lives here) ----
/**
 * `agentId`, `agentIds` and `all` are mutually exclusive and `retryOf` is allowed only with
 * `agentIds`; the service enforces those rules (400 `invalid_run_request`), not this schema.
 */
export const RunRequest = z.object({
  agentId: z.string().optional(),
  /** Multi-agent run: 1 to 8 distinct agent uuids (a violation is a 422). */
  agentIds: z
    .array(z.string().uuid())
    .min(1)
    .max(8)
    .refine((ids) => new Set(ids).size === ids.length, { message: "agentIds must not contain duplicates" })
    .optional(),
  all: z.boolean().optional(),
  /** Id of the multi-agent run this run retries (a uuid). */
  retryOf: z.string().uuid().optional(),
});
export type RunRequest = z.infer<typeof RunRequest>;

// ---- Structured API error envelope (returned by the API; UX taxonomy is FE) ----
export const ApiErrorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;
