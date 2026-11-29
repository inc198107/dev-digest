import type { LLMProvider, PrIntentRecord } from '@devdigest/shared';
import type { ChangedFileInput, RepoIdentity, StoredIntent } from './domain.js';

/**
 * Ports of the intent use cases (application ring), in contract vocabulary.
 * Implemented in ./repository.ts and by object literals in the composition root.
 */

/** Persistence of the per-PR intent. */
export interface IntentStore {
  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @returns The stored intent, or undefined when none exists.
   */
  get(workspaceId: string, prId: string): Promise<StoredIntent | undefined>;
  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @param record Intent to store; replaces any previous one.
   * @returns Resolves when stored.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  upsert(workspaceId: string, prId: string, record: StoredIntent): Promise<void>;
}

/** The pull request fields the intent needs. */
export interface IntentPull {
  id: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
}

/** A pull request together with its repository. */
export interface IntentPullWithRepo {
  pull: IntentPull;
  repo: RepoIdentity;
}

/** Read side of the pulls the intent is computed for. */
export interface IntentPullSource {
  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @returns The pull and its repository, or undefined when the PR is not in the workspace.
   */
  getPull(workspaceId: string, prId: string): Promise<IntentPullWithRepo | undefined>;
  /**
   * @param prId Pull request id (already checked against the workspace by {@link getPull}).
   * @returns The changed files as stored (patch may be null).
   */
  getFiles(prId: string): Promise<ChangedFileInput[]>;
}

/** Text of one document read from the PR's repository or GitHub. */
export interface DocumentText {
  content: string;
  /** True when the reader cut the content at its own size cap. */
  truncated: boolean;
}

/** Reads the documents a PR description links to. Every method rejects when it cannot read. */
export interface IntentDocuments {
  /**
   * @param repo The PR's repository.
   * @param path Guarded, allowlisted repo-relative path.
   * @param ref Git ref (the PR head sha).
   * @param signal Aborts the read.
   * @returns The file text.
   */
  repoFile(repo: RepoIdentity, path: string, ref: string, signal: AbortSignal): Promise<DocumentText>;
  /**
   * @param repo Repository of the issue.
   * @param number Issue number.
   * @returns Title and body of the issue.
   */
  issue(repo: RepoIdentity, number: number): Promise<DocumentText>;
  /**
   * @param repo Repository of the pull request.
   * @param number Pull request number.
   * @returns Title and body of the pull request.
   */
  pullRequest(repo: RepoIdentity, number: number): Promise<DocumentText>;
}

/** Downloads a public file over https (SSRF-guarded); same shape as the skills `TextFetcher`. */
export interface IntentTextFetcher {
  /**
   * @param url An https URL.
   * @param maxBytes Most bytes to download.
   * @returns The downloaded bytes.
   * @throws ValidationError when the URL or its address is not allowed or the file is too large.
   */
  fetch(url: string, maxBytes: number): Promise<{ url: string; bytes: Uint8Array }>;
}

/** Resolves the cheap model of the `review_intent` feature for a workspace. */
export type IntentClassifierResolver = (workspaceId: string) => Promise<{ llm: LLMProvider; model: string }>;

/** Pino-compatible logger the caller hands in (request or run logger). */
export interface IntentLogger {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
}

/** Per-call context: the run or request correlation id and where to log. */
export interface IntentContext {
  correlationId: string;
  log: IntentLogger;
}

/** Prompt metadata written to the log; carries no content. */
export interface IntentPromptLogEntry {
  correlationId: string;
  call: 'intent-classifier';
  model: string;
  provider: string;
  sections: readonly { name: string; source: string; chars: number; tokens_est: number }[];
  sources?: readonly { kind: string; ref: string; status: string; chars?: number }[];
  files?: readonly { path: string; hunks: number }[];
  estimate?: { fullDiffTokens: number; inputTokens: number; savedTokens: number; savedPct: number };
}

/** Prompt-composition log. */
export interface IntentPromptLog {
  /**
   * @param entry Prompt metadata.
   * @param via Logger to write to instead of the default one.
   * @returns Nothing; logging never throws.
   */
  log(entry: IntentPromptLogEntry, via?: IntentLogger): void;
}

/** The intent as the review run consumes it. */
export interface IntentForReview {
  intent: Pick<PrIntentRecord, 'intent' | 'in_scope' | 'out_of_scope' | 'confidence'>;
  record: PrIntentRecord;
}

/** What the review run calls: a fresh or computed intent, or null on any failure. */
export type IntentForReviewPort = (
  workspaceId: string,
  prId: string,
  ctx: IntentContext,
) => Promise<IntentForReview | null>;
