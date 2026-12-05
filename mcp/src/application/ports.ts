import type { Severity } from '../domain/severity.js';

/** Why a lookup 404ed (mirrors the shared `PullLookupNotFoundReason`). */
export type LookupNotFoundReason = 'repo_not_connected' | 'pr_not_synced';

/** Kinds of API failure the adapter can report. */
export type ApiFailureKind =
  | 'unreachable'
  | 'timeout'
  | 'aborted'
  | 'not_found'
  | 'rate_limited'
  | 'http_error'
  | 'bad_response';

/** Constructor argument of {@link ApiFailure}. */
export interface ApiFailureInit {
  readonly kind: ApiFailureKind;
  /** Route label such as `GET /runs/:id` (a template: no ids, no body text). */
  readonly route: string;
  /** HTTP status, when the API answered. */
  readonly status?: number;
  /** `error.message` of the envelope, when present (truncated by the message catalog). */
  readonly apiMessage?: string;
  /** `details.reason` of a lookup 404. */
  readonly reason?: LookupNotFoundReason;
  /** `details.repo_id` of a `pr_not_synced` 404. */
  readonly repoId?: string;
}

/** Every way a {@link DevDigestApi} call can fail; the only error type adapters throw. */
export class ApiFailure extends Error {
  readonly kind: ApiFailureKind;
  readonly route: string;
  readonly status: number | undefined;
  readonly apiMessage: string | undefined;
  readonly reason: LookupNotFoundReason | undefined;
  readonly repoId: string | undefined;

  /**
   * @param init Failure details.
   */
  constructor(init: ApiFailureInit) {
    super(`${init.kind} ${init.route}${init.status === undefined ? '' : ` (HTTP ${init.status})`}`);
    this.name = 'ApiFailure';
    this.kind = init.kind;
    this.route = init.route;
    this.status = init.status;
    this.apiMessage = init.apiMessage;
    this.reason = init.reason;
    this.repoId = init.repoId;
  }
}

/** Per-call options. */
export interface CallOptions {
  /** Aborts the request (the MCP client cancelled the tool call). */
  readonly signal?: AbortSignal;
}

/** Agent fields the tools need; `system_prompt` is deliberately absent (R10). */
export interface AgentView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly model: string;
  readonly enabled: boolean;
}

/** Connected repo. */
export interface RepoView {
  readonly id: string;
  readonly full_name: string;
}

/** Result of `GET /pulls/lookup`. */
export interface PullLookupView {
  readonly repo_id: string;
  readonly repo_full_name: string;
  readonly pr_id: string;
  readonly number: number;
  readonly title: string;
  readonly status: string;
  readonly head_sha: string;
  readonly updated_at: string | null;
}

/** A persisted finding. */
export interface FindingView {
  readonly id: string;
  readonly severity: Severity;
  readonly category: string;
  readonly title: string;
  readonly file: string;
  readonly start_line: number;
  readonly end_line: number;
  readonly rationale: string;
  readonly suggestion?: string | null;
  readonly confidence: number;
  readonly dismissed_at: string | null;
}

/** A persisted review with its findings. */
export interface ReviewView {
  readonly id: string;
  readonly pr_id: string;
  readonly agent_name?: string | null;
  /** Null for seeded reviews that were not produced by a run. */
  readonly run_id: string | null;
  readonly kind: 'summary' | 'review';
  readonly verdict: string | null;
  readonly summary: string | null;
  readonly score: number | null;
  readonly created_at: string;
  readonly findings: readonly FindingView[];
}

/** Lifecycle status of a run. */
export type RunStatusView = 'running' | 'done' | 'failed' | 'cancelled';

/** Result of `GET /runs/:id`. */
export interface RunView {
  readonly run_id: string;
  readonly agent_id: string | null;
  readonly agent_name: string | null;
  readonly status: RunStatusView;
  readonly error: string | null;
  readonly pr_id: string | null;
  readonly repo_full_name: string | null;
  readonly pr_number: number | null;
  readonly review: ReviewView | null;
}

/** An in-flight run of a PR. */
export interface ActiveRunView {
  readonly run_id: string;
  readonly agent_id: string | null;
  readonly agent_name: string | null;
}

/** The run created by `POST /pulls/:id/review`. */
export interface StartedRunView {
  readonly run_id: string;
  readonly agent_id: string;
  readonly agent_name: string;
}

/** One extracted convention. */
export interface ConventionView {
  readonly id: string;
  readonly rule: string;
  readonly evidence_path: string;
  readonly confidence: number;
  readonly accepted: boolean;
}

/** A repo's conventions. */
export interface ConventionListView {
  readonly candidates: readonly ConventionView[];
  readonly last_scan_at: string | null;
}

/** Why a blast map is incomplete (mirrors the shared `BlastDegradedReason`). */
export type BlastReasonView = 'flag_off' | 'index_failed' | 'index_partial' | 'repo_too_large' | 'no_data';

/** A symbol declared in a changed file. */
export interface BlastChangedSymbolView {
  readonly name: string;
  readonly file: string;
  readonly kind: string;
}

/** A function that calls a changed symbol. */
export interface BlastCallerView {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

/** One changed symbol with its callers and the endpoints and crons that depend on it. */
export interface BlastDownstreamView {
  readonly symbol: string;
  /** Declaring file of the symbol. */
  readonly file: string;
  /** Capped and ordered by the server. */
  readonly callers: readonly BlastCallerView[];
  /** Callers before the cap. */
  readonly total_callers: number;
  readonly endpoints_affected: readonly string[];
  readonly crons_affected: readonly string[];
}

/** Result of `GET /pulls/:id/blast` (mirrors the shared `BlastRadius`). */
export interface BlastRadiusView {
  readonly changed_symbols: readonly BlastChangedSymbolView[];
  readonly downstream: readonly BlastDownstreamView[];
  readonly summary: string;
  readonly totals: {
    readonly symbols: number;
    readonly callers: number;
    readonly endpoints: number;
    readonly crons: number;
  };
  readonly degraded: boolean;
  readonly reason: BlastReasonView | null;
  readonly indexed_sha: string | null;
  readonly limits: { readonly max_callers_per_symbol: number; readonly bfs_depth: number };
}

/** A stored brief's intent snapshot (mirrors the shared `Intent`). */
export interface BriefIntentView {
  readonly intent: string;
  readonly in_scope: readonly string[];
  readonly out_of_scope: readonly string[];
}

/** The blast snapshot of a brief; only the fields the tool exposes (AC-110). */
export interface BriefBlastView {
  readonly summary: string;
  readonly degraded: boolean;
  readonly reason: BlastReasonView | null;
}

/** One risk area of a brief (mirrors the shared `Risk`). */
export interface BriefRiskView {
  readonly kind: string;
  readonly title: string;
  readonly explanation: string;
  readonly severity: 'high' | 'medium' | 'low';
  readonly file_refs: readonly string[];
}

/** One place to read first (mirrors the shared `ReviewFocusItem`). */
export interface BriefFocusView {
  readonly file: string;
  readonly line: number;
  readonly reason: string;
}

/** One related earlier PR of a brief (mirrors the shared `PrHistoryItem`; the list is always empty today). */
export interface BriefHistoryItemView {
  readonly pr_number: number;
  readonly title: string;
  readonly merged_at: string;
  readonly author: string;
  readonly files_overlap: readonly string[];
  readonly notes: string;
}

/** The stored brief with its generation metadata (mirrors the shared `PrBriefRecord`). */
export interface PrBriefRecordView {
  readonly pr_id: string;
  readonly head_sha: string;
  readonly stale: boolean;
  readonly generated_at: string;
  readonly model: string;
  readonly tokens_in: number;
  readonly tokens_out: number;
  readonly cost_usd: number | null;
  readonly missing: readonly string[];
  readonly dropped: { readonly risks: number; readonly review_focus: number };
  readonly brief: {
    readonly summary: string;
    readonly intent: BriefIntentView | null;
    readonly blast: BriefBlastView | null;
    readonly risks: { readonly risks: readonly BriefRiskView[] };
    readonly review_focus: readonly BriefFocusView[];
    readonly history: { readonly history: readonly BriefHistoryItemView[] };
  };
}

/** Result of `GET /pulls/:id/brief` (mirrors the shared `PrBriefState`). */
export interface PrBriefStateView {
  readonly brief: PrBriefRecordView | null;
  readonly generating: boolean;
}

/**
 * The DevDigest HTTP API as the tools see it. Every method rejects with {@link ApiFailure}.
 * The surface is deliberately narrow: reads, the two idempotent sync reads, and the single
 * write `startReview`. Nothing else is exposed: no repo registration, no comment posting, no
 * cancelling and no convention extraction (D7).
 */
export interface DevDigestApi {
  /** `GET /agents`. */
  listAgents(options?: CallOptions): Promise<AgentView[]>;
  /** `GET /repos`. */
  listRepos(options?: CallOptions): Promise<RepoView[]>;
  /** `GET /pulls/lookup?repo=&number=`; 404 failures carry `reason` (and `repoId`). */
  lookupPull(repo: string, number: number, options?: CallOptions): Promise<PullLookupView>;
  /** `GET /repos/:id/pulls`: syncs the PR list from GitHub (or serves stored ones without a token). */
  syncRepoPulls(repoId: string, options?: CallOptions): Promise<void>;
  /** `GET /pulls/:id`: loads PR details and fills `pr_files`; the body is ignored (A5). */
  loadPullDetail(prId: string, options?: CallOptions): Promise<void>;
  /** `GET /pulls/:id/runs/active`. */
  activeRuns(prId: string, options?: CallOptions): Promise<ActiveRunView[]>;
  /** `POST /pulls/:id/review` with `{agentId}`; returns the single created run. */
  startReview(prId: string, agentId: string, options?: CallOptions): Promise<StartedRunView>;
  /** `GET /runs/:id`. */
  getRun(runId: string, options?: CallOptions): Promise<RunView>;
  /** `GET /pulls/:id/reviews`. Order is not guaranteed; callers sort by `created_at`. */
  reviewsForPull(prId: string, options?: CallOptions): Promise<ReviewView[]>;
  /** `GET /repos/:id/conventions`. */
  conventions(repoId: string, options?: CallOptions): Promise<ConventionListView>;
  /** `GET /pulls/:id/blast`: reads the repo-intel index; a 404 means the PR is unknown. */
  blastRadius(prId: string, options?: CallOptions): Promise<BlastRadiusView>;
  /** `GET /pulls/:id/brief`: the stored brief (or null) and whether a generation is running; never generates. */
  prBrief(prId: string, options?: CallOptions): Promise<PrBriefStateView>;
}

/** Time source; injected so waits are testable. */
export interface Clock {
  /** @returns milliseconds since an arbitrary fixed origin */
  now(): number;
}

/**
 * Waits for `ms` milliseconds; rejects early when the signal aborts.
 * @param ms Duration.
 * @param signal Optional abort signal.
 * @returns a promise resolved after the wait
 */
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

/** One progress report. */
export interface ProgressUpdate {
  /** Monotonically increasing value (elapsed seconds). */
  readonly progress: number;
  /** Total, when known (the wait budget in seconds). */
  readonly total?: number;
  /** Short human-readable status. */
  readonly message?: string;
}

/** Receives progress; the presentation layer forwards it as `notifications/progress` when the client sent a token. */
export interface ProgressSink {
  report(update: ProgressUpdate): Promise<void> | void;
}
