import type { BlastRadius, IntentSource, LLMProvider, PrBriefRecord, SmartDiffRole } from '@devdigest/shared';

/**
 * Ports of the brief use cases (application ring), in the module's own vocabulary. Every one is an
 * object literal in the composition root (or `BriefRepository`); no Drizzle rows cross them.
 */

export type { BriefIntentInput } from './domain/input.js';

/** The brief record as stored in `pr_brief.json`: no `stale`, which is computed on read. */
export type StoredBrief = Omit<PrBriefRecord, 'stale'>;

/** The pull request fields the brief needs. */
export interface BriefPull {
  id: string;
  repoId: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
}

/** One stored changed file; `patch` may be null. */
export interface BriefFileRow {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** Read side of the pull a brief is generated for. There is no GitHub port by design (AC-27). */
export interface BriefPullSource {
  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @returns The pull, or undefined when it is not in the workspace.
   */
  getPull(workspaceId: string, prId: string): Promise<BriefPull | undefined>;
  /**
   * @param prId Pull request id (already checked against the workspace).
   * @returns The stored changed files.
   */
  getFiles(prId: string): Promise<BriefFileRow[]>;
  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @returns The head SHA stored now, or undefined when the PR is gone.
   */
  currentHeadSha(workspaceId: string, prId: string): Promise<string | undefined>;
}

/** The stored intent of a PR as the brief reads it. */
export interface BriefStoredIntent {
  intent: string;
  in_scope: string[];
  out_of_scope: string[];
  sources: IntentSource[];
  head_sha: string | null;
}

/** Pino-compatible logger the caller hands in (the request logger). */
export interface BriefLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}

/** Per-call context. */
export interface BriefContext {
  log: BriefLogger;
}

/** Reads the stored intent only; never computes one (AC-17). */
export interface BriefIntentSource {
  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @returns The stored intent, or undefined when none exists; rejects when the row is corrupt.
   */
  get(workspaceId: string, prId: string): Promise<BriefStoredIntent | undefined>;
}

/** Blast map of a PR. */
export interface BriefBlastSource {
  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Per-call context.
   * @returns The blast map; rejects when it cannot be read.
   */
  get(workspaceId: string, prId: string, ctx: BriefContext): Promise<BlastRadius>;
}

/** Role of a changed file by its path. */
export type BriefRoleOf = (path: string) => SmartDiffRole;

/** Spec documents of a repo, as the brief reads them. */
export interface BriefSpecs {
  documents: { path: string; text: string }[];
  skipped: { path: string; reason: string }[];
}

/** Collects the spec documents attached to the enabled agents of a repo. */
export interface BriefSpecSource {
  /**
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns The documents and the skipped paths; degrades instead of throwing.
   */
  collect(workspaceId: string, repoId: string): Promise<BriefSpecs>;
}

/** Persistence of the per-PR brief. */
export interface BriefStore {
  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @returns The stored record, `corrupt` when the row does not parse, or undefined when none exists.
   */
  get(
    workspaceId: string,
    prId: string,
  ): Promise<{ kind: 'ok'; record: StoredBrief } | { kind: 'corrupt' } | undefined>;
  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @param stored Record to store; replaces any previous one.
   * @returns Resolves when stored.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  replace(workspaceId: string, prId: string, stored: StoredBrief): Promise<void>;
}

/** Resolves the provider client and model of the `risk_brief` feature. */
export type BriefModelResolver = (workspaceId: string) => Promise<{ llm: LLMProvider; model: string }>;

/** Server tokenizer. */
export interface TokenCounter {
  count(text: string): number;
}
