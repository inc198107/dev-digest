import { IntentClassification, type IntentSource, type PrIntentRecord } from '@devdigest/shared';
import { AppError, ExternalServiceError, NotFoundError, ValidationError } from '../../platform/errors.js';
import {
  applyBudgets,
  buildClassifierMessages,
  buildMissingContext,
  capConfidence,
  estimateSavings,
  parseReferences,
  prepareDescription,
  promptSections,
  shapeFiles,
  sourceCeiling,
  type ChangedFileInput,
  type LoadedDocument,
  type ParsedReference,
  type RepoIdentity,
  type StoredIntent,
} from './domain.js';
import { MAX_FILES, MAX_REF_LABEL_CHARS } from './constants.js';
import type {
  DocumentText,
  IntentClassifierResolver,
  IntentContext,
  IntentDocuments,
  IntentForReview,
  IntentPromptLog,
  IntentPullSource,
  IntentPullWithRepo,
  IntentStore,
  IntentTextFetcher,
} from './ports.js';

/** Time the classifier call may take. No `maxTokens`: reasoning models spend the cap and answer empty. */
const CLASSIFIER_TIMEOUT_MS = 120_000;

/** Time one reference may take to read. */
const REFERENCE_TIMEOUT_MS = 15_000;

/** Most bytes downloaded for one external link. */
const MAX_FETCH_BYTES = 256 * 1024;

/** Most list items kept from the model's `in_scope` / `out_of_scope`. */
const MAX_LIST_ITEMS = 12;

/** Most refused references recorded as sources. */
const MAX_REJECTED_SOURCES = 10;

/** What the intent use cases need, injected by the container. */
export interface IntentServiceDeps {
  store: IntentStore;
  pulls: IntentPullSource;
  documents: IntentDocuments;
  fetcher: IntentTextFetcher;
  classifier: IntentClassifierResolver;
  promptLog: IntentPromptLog;
  /** Current time; injected so the use case never reads the clock itself. */
  now: () => Date;
  /** Whether external https links may be fetched (`INTENT_EXTERNAL_FETCH`). */
  externalFetch: boolean;
}

/** Result of reading one reference. */
type ReadOutcome =
  | { ok: true; doc: LoadedDocument }
  | { ok: false; kind: LoadedDocument['kind']; ref: string; status: 'unavailable' | 'blocked'; reason: string };

/**
 * Turn downloaded text into plain text: HTML is reduced to its visible text, other content is
 * returned as is.
 * @param bytes Downloaded bytes.
 * @returns UTF-8 text with markup, scripts and styles removed.
 */
export function decodeFetchedText(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(bytes);
  if (!/^\s*<(?:!doctype|html|head|body|\?xml)/i.test(text)) return text;
  return text
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)\s*>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

/**
 * Reject when the work takes longer than `ms`. The work itself is not cancelled.
 * @param work The pending work.
 * @param ms Deadline in milliseconds.
 * @returns The work's result.
 * @throws Error when the deadline passes first.
 */
function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/**
 * @param err Anything thrown.
 * @returns A short message that is safe to store and log.
 */
function reasonOf(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const oneLine = message.replace(/\s+/g, ' ').trim();
  return oneLine.length > MAX_REF_LABEL_CHARS ? `${oneLine.slice(0, MAX_REF_LABEL_CHARS)}...` : oneLine;
}

/**
 * @param ref A refused reference as written.
 * @returns The source kind it most likely was.
 */
function rejectedKind(ref: string): 'url' | 'repo_file' {
  return /^https?:/i.test(ref) ? 'url' : 'repo_file';
}

/**
 * Intent use cases (application ring): read the PR, classify its intent with one cheap model call
 * over hunk headers (never change bodies) and the linked documents, and store the result. Narrow
 * dependencies only; time comes from `now`; secrets stay behind the ports.
 */
export class IntentService {
  private readonly inflight = new Map<string, Promise<StoredIntent>>();

  /**
   * @param deps Ports this service depends on.
   */
  constructor(private readonly deps: IntentServiceDeps) {}

  /**
   * The stored intent with `stale` set when the PR head moved; computed when none is stored.
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Correlation id and logger.
   * @returns The intent record.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  async get(workspaceId: string, prId: string, ctx: IntentContext): Promise<PrIntentRecord> {
    const loaded = await this.requirePull(workspaceId, prId);
    const stored = await this.deps.store.get(workspaceId, prId);
    if (stored) return { ...stored, stale: stored.head_sha !== loaded.pull.headSha };
    return { ...(await this.computeShared(workspaceId, prId, loaded, ctx)), stale: false };
  }

  /**
   * Compute the intent again whatever is stored. Concurrent calls for one PR share one run.
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Correlation id and logger.
   * @returns The new intent record.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  async recompute(workspaceId: string, prId: string, ctx: IntentContext): Promise<PrIntentRecord> {
    const loaded = await this.requirePull(workspaceId, prId);
    return { ...(await this.computeShared(workspaceId, prId, loaded, ctx)), stale: false };
  }

  /**
   * The intent for a review run: the stored one when it was computed for the current head, else a
   * fresh one. Best-effort: any failure is logged as a warning and yields null.
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Correlation id and logger.
   * @returns The intent, or null when it could not be obtained.
   */
  async forReview(workspaceId: string, prId: string, ctx: IntentContext): Promise<IntentForReview | null> {
    try {
      const loaded = await this.requirePull(workspaceId, prId);
      const stored = await this.deps.store.get(workspaceId, prId);
      const fresh = stored && stored.head_sha === loaded.pull.headSha ? stored : undefined;
      const record = fresh ?? (await this.computeShared(workspaceId, prId, loaded, ctx));
      return {
        intent: {
          intent: record.intent,
          in_scope: record.in_scope,
          out_of_scope: record.out_of_scope,
          confidence: record.confidence,
        },
        record: { ...record, stale: false },
      };
    } catch (err) {
      ctx.log.warn({ correlationId: ctx.correlationId, err: reasonOf(err) }, 'intent unavailable, review continues without it');
      return null;
    }
  }

  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @returns The pull and its repository.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  private async requirePull(workspaceId: string, prId: string): Promise<IntentPullWithRepo> {
    const loaded = await this.deps.pulls.getPull(workspaceId, prId);
    if (!loaded) throw new NotFoundError('Pull request not found');
    return loaded;
  }

  /**
   * Run one computation per workspace and PR at a time; later callers await the same promise.
   * @param workspaceId Tenant scope (part of the key, so workspaces never share a run).
   * @param prId Pull request id.
   * @param loaded The pull, already checked against the workspace.
   * @param ctx Correlation id and logger.
   * @returns The stored record.
   */
  private computeShared(
    workspaceId: string,
    prId: string,
    loaded: IntentPullWithRepo,
    ctx: IntentContext,
  ): Promise<StoredIntent> {
    const key = `${workspaceId}:${prId}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const run = this.compute(workspaceId, prId, loaded, ctx).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, run);
    return run;
  }

  /**
   * The pipeline: shape input, read references, one classifier call, cap confidence, store, log.
   * @param workspaceId Tenant scope; the PR was checked against it by the caller.
   * @param prId Pull request id.
   * @param loaded The pull and its repository.
   * @param ctx Correlation id and logger.
   * @returns The stored record.
   * @throws ConfigError when the model's provider key is missing; ExternalServiceError when the call fails.
   */
  private async compute(
    workspaceId: string,
    prId: string,
    loaded: IntentPullWithRepo,
    ctx: IntentContext,
  ): Promise<StoredIntent> {
    const { pull, repo } = loaded;
    const { llm, model } = await this.deps.classifier(workspaceId);
    const files = await this.deps.pulls.getFiles(prId);
    const description = prepareDescription(pull.body);
    const shaped = shapeFiles(files);

    const parsed = description.empty ? { references: [], rejected: [] } : parseReferences(pull.body ?? '', repo);
    const outcomes = await Promise.all(parsed.references.map((ref) => this.read(ref, repo, pull.headSha)));
    const budgeted = applyBudgets(outcomes.flatMap((o) => (o.ok ? [o.doc] : [])));

    const sources: IntentSource[] = [];
    const reasons: Record<string, string> = {};
    if (!description.empty) {
      sources.push({
        kind: 'description',
        ref: 'PR description',
        status: description.truncated ? 'truncated' : 'used',
        chars: description.text.length,
      });
    }
    if (files.length > 0) {
      sources.push({
        kind: 'file_list',
        ref: 'Changed files',
        status: files.length > MAX_FILES ? 'truncated' : 'used',
        chars: shaped.reduce((n, f) => n + f.path.length + f.hunks.reduce((m, h) => m + h.length, 0), 0),
      });
    }
    let next = 0;
    for (const outcome of outcomes) {
      if (!outcome.ok) {
        sources.push({ kind: outcome.kind, ref: outcome.ref, status: outcome.status });
        reasons[outcome.ref] = outcome.reason;
        continue;
      }
      const doc = budgeted[next++];
      if (doc) sources.push({ kind: doc.kind, ref: doc.ref, status: doc.status, chars: doc.chars });
    }
    for (const r of parsed.rejected.slice(0, MAX_REJECTED_SOURCES)) {
      sources.push({
        kind: rejectedKind(r.ref),
        ref: r.ref,
        status: r.reason.startsWith('more than') ? 'skipped' : 'blocked',
      });
      reasons[r.ref] = r.reason;
    }

    const messages = buildClassifierMessages({
      title: pull.title,
      body: pull.body,
      files: shaped,
      documents: budgeted,
    });
    let result;
    try {
      result = await llm.completeStructured({
        model,
        schema: IntentClassification,
        schemaName: 'IntentClassification',
        messages,
        timeoutMs: CLASSIFIER_TIMEOUT_MS,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new ExternalServiceError('Intent classifier call failed', { reason: reasonOf(err) });
    }

    const bodyEmpty = description.empty;
    const record: StoredIntent = {
      pr_id: prId,
      intent: result.data.intent,
      in_scope: result.data.in_scope.slice(0, MAX_LIST_ITEMS),
      out_of_scope: result.data.out_of_scope.slice(0, MAX_LIST_ITEMS),
      confidence: capConfidence(result.data.confidence, sourceCeiling({ bodyEmpty, sources })),
      sources,
      missing_context: buildMissingContext({ bodyEmpty, sources, reasons, fileCount: files.length }),
      model: result.model || model,
      head_sha: pull.headSha,
      tokens_in: result.tokensIn,
      tokens_out: result.tokensOut,
      cost_usd: result.costUsd,
      computed_at: this.deps.now().toISOString(),
    };
    await this.deps.store.upsert(workspaceId, prId, record);

    const classifierChars = messages.reduce((n, m) => n + m.content.length, 0);
    this.deps.promptLog.log(
      {
        correlationId: ctx.correlationId,
        call: 'intent-classifier',
        model: record.model ?? model,
        provider: llm.id,
        sections: promptSections(messages),
        sources,
        files: shaped.map((f) => ({ path: f.path, hunks: f.hunks.length })),
        estimate: estimateSavings({ fullDiffChars: fullDiffChars(files), classifierChars }),
      },
      ctx.log,
    );
    return record;
  }

  /**
   * Read one reference; a failure becomes an `unavailable` or `blocked` outcome with the reason,
   * never an invented document.
   * @param ref The parsed reference.
   * @param repo The PR's repository.
   * @param headSha Head sha the repo files are read at.
   * @returns The document text or the reason it could not be read.
   */
  private async read(ref: ParsedReference, repo: RepoIdentity, headSha: string): Promise<ReadOutcome> {
    const fail = (status: 'unavailable' | 'blocked', reason: string): ReadOutcome => ({
      ok: false,
      kind: ref.kind,
      ref: ref.ref,
      status,
      reason,
    });
    try {
      let text: DocumentText;
      if (ref.kind === 'repo_file') {
        text = await this.readRepoFile(repo, ref.ref, headSha);
      } else if (ref.kind === 'url') {
        if (!this.deps.externalFetch) return fail('blocked', 'external fetch is disabled');
        const file = await withDeadline(this.deps.fetcher.fetch(ref.ref, MAX_FETCH_BYTES), REFERENCE_TIMEOUT_MS);
        text = { content: decodeFetchedText(file.bytes), truncated: false };
      } else {
        const target = { owner: ref.owner, name: ref.repo };
        text = await withDeadline(this.readIssueOrPull(ref.kind, target, ref.number), REFERENCE_TIMEOUT_MS);
      }
      if (text.content.trim() === '') return fail('unavailable', 'the document is empty');
      return { ok: true, doc: { kind: ref.kind, ref: ref.ref, content: text.content, truncated: text.truncated } };
    } catch (err) {
      return fail(err instanceof ValidationError ? 'blocked' : 'unavailable', reasonOf(err));
    }
  }

  /**
   * @param repo The PR's repository.
   * @param path Guarded repo-relative path.
   * @param headSha Head sha to read at.
   * @returns The file text, read through the documents port within the reference deadline.
   */
  private readRepoFile(repo: RepoIdentity, path: string, headSha: string): Promise<DocumentText> {
    const signal = AbortSignal.timeout(REFERENCE_TIMEOUT_MS);
    return withDeadline(this.deps.documents.repoFile(repo, path, headSha, signal), REFERENCE_TIMEOUT_MS);
  }

  /**
   * @param kind Whether the reference was typed as an issue or a pull request.
   * @param repo Repository of the reference.
   * @param number Issue or PR number.
   * @returns The text; an issue that cannot be read is retried as a pull request (`#N` is ambiguous).
   */
  private async readIssueOrPull(kind: 'issue' | 'pull_request', repo: RepoIdentity, number: number): Promise<DocumentText> {
    if (kind === 'pull_request') return this.deps.documents.pullRequest(repo, number);
    try {
      return await this.deps.documents.issue(repo, number);
    } catch {
      return this.deps.documents.pullRequest(repo, number);
    }
  }
}

/**
 * @param files Changed files as stored.
 * @returns Characters of all patches together (what sending the full diff would cost).
 */
function fullDiffChars(files: readonly ChangedFileInput[]): number {
  return files.reduce((n, f) => n + (f.patch?.length ?? 0), 0);
}
