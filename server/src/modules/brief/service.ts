import type { BlastRadius, PrBriefRecord, PrBriefState } from '@devdigest/shared';
import { AppError, ConfigError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { BRIEF_LOG_CALL, BRIEF_SCHEMA_NAME } from './constants.js';
import { buildBriefMessages, type BriefInput, type BriefPartTokens } from './domain/input.js';
import { collectNotes } from './domain/notes.js';
import { BriefModelOutput, buildBriefRecord, isStale, validateOutput } from './domain/output.js';
import { changedRanges } from './domain/ranges.js';
import type {
  BriefBlastSource,
  BriefContext,
  BriefIntentSource,
  BriefModelResolver,
  BriefPullSource,
  BriefRoleOf,
  BriefSpecSource,
  BriefStore,
  BriefStoredIntent,
  TokenCounter,
} from './ports.js';

/** Narrow dependencies of the brief use cases. */
export interface BriefServiceDeps {
  pulls: BriefPullSource;
  intent: BriefIntentSource;
  blast: BriefBlastSource;
  roleOf: BriefRoleOf;
  specs: BriefSpecSource;
  store: BriefStore;
  model: BriefModelResolver;
  tokens: TokenCounter;
  /** Clock, injected so the use case stays deterministic. */
  now: () => Date;
}

type Outcome = 'ok' | 'config_error' | 'model_error' | 'not_found' | 'error';

/**
 * Every file path a blast map mentions: changed symbol files, declaring files and callers.
 * @param blast The blast map.
 * @returns The distinct paths.
 */
function blastFiles(blast: BlastRadius): Set<string> {
  const files = new Set<string>();
  for (const s of blast.changed_symbols) files.add(s.file);
  for (const d of blast.downstream) {
    files.add(d.file);
    for (const c of d.callers) files.add(c.file);
  }
  return files;
}

/**
 * Brief use cases (application ring): read the stored brief, or generate a new one with exactly
 * one model request. Generations of one PR are shared through an in-flight map.
 */
export class BriefService {
  private readonly inflight = new Map<string, Promise<PrBriefRecord>>();

  constructor(private readonly deps: BriefServiceDeps) {}

  /**
   * The stored brief with `stale` computed, and whether a generation is running. Makes no model
   * request and no GitHub request.
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Per-call context with the request logger.
   * @returns The state; `brief` is null when none is stored or the stored row is corrupt.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  async get(workspaceId: string, prId: string, ctx: BriefContext): Promise<PrBriefState> {
    const { pulls, store } = this.deps;
    const pull = await pulls.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const generating = this.inflight.has(`${workspaceId}:${prId}`);
    const stored = await store.get(workspaceId, prId);
    if (!stored) return { brief: null, generating };
    if (stored.kind === 'corrupt') {
      ctx.log.warn({ call: BRIEF_LOG_CALL, pr_id: prId }, 'stored pr brief is corrupt, treated as none');
      return { brief: null, generating };
    }
    const record = stored.record;
    return { brief: { ...record, stale: isStale(record.head_sha, pull.headSha) }, generating };
  }

  /**
   * Generate and store a brief. A call that arrives while a generation of the same PR runs gets
   * that generation's result.
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Per-call context with the request logger.
   * @returns The stored record.
   * @throws NotFoundError when the PR is not in the workspace.
   * @throws ConfigError when the provider key is not configured (no model request is made).
   * @throws ExternalServiceError when the model request fails or its output is invalid.
   */
  generate(workspaceId: string, prId: string, ctx: BriefContext): Promise<PrBriefRecord> {
    const key = `${workspaceId}:${prId}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const promise = this.run(workspaceId, prId, ctx).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, promise);
    return promise;
  }

  /**
   * One generation: reads, one model request, validation, one write, one log line.
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @param ctx Per-call context.
   * @returns The stored record with `stale` computed from the re-read head.
   */
  private async run(workspaceId: string, prId: string, ctx: BriefContext): Promise<PrBriefRecord> {
    const { pulls, intent, blast, roleOf, specs, store, model, tokens, now } = this.deps;
    const startedAt = now().getTime();
    let outcome: Outcome = 'error';
    let requests = 0;
    let provider: string | null = null;
    let modelId: string | null = null;
    let parts: BriefPartTokens[] = [];
    let totalTokens = 0;
    let tokensIn = 0;
    let tokensOut = 0;
    let dropped = { risks: 0, review_focus: 0 };
    try {
      const pull = await pulls.getPull(workspaceId, prId);
      if (!pull) {
        outcome = 'not_found';
        throw new NotFoundError('Pull request not found');
      }

      let resolved: Awaited<ReturnType<BriefModelResolver>>;
      try {
        resolved = await model(workspaceId);
      } catch (err) {
        if (err instanceof ConfigError) outcome = 'config_error';
        throw err;
      }
      const { llm } = resolved;
      provider = llm.id;
      modelId = resolved.model;

      const headSha = pull.headSha;
      const files = await pulls.getFiles(pull.id);

      let storedIntent: BriefStoredIntent | undefined;
      try {
        storedIntent = await intent.get(workspaceId, prId);
      } catch {
        ctx.log.warn({ call: BRIEF_LOG_CALL, pr_id: prId }, 'stored intent unreadable, brief proceeds without it');
      }

      let blastMap: BlastRadius | null = null;
      let blastUnavailable = false;
      try {
        blastMap = await blast.get(workspaceId, prId, ctx);
      } catch {
        blastUnavailable = true;
      }

      const specDocs = await specs.collect(workspaceId, pull.repoId);

      const input: BriefInput = {
        title: pull.title,
        body: pull.body,
        files: files.map((f) => ({
          path: f.path,
          role: roleOf(f.path),
          additions: f.additions,
          deletions: f.deletions,
          ranges: changedRanges(f.patch),
        })),
        intent: storedIntent
          ? {
              intent: storedIntent.intent,
              in_scope: storedIntent.in_scope,
              out_of_scope: storedIntent.out_of_scope,
              sources: storedIntent.sources,
            }
          : null,
        blast: blastMap,
        specs: specDocs.documents.map((d) => ({ path: d.path, text: d.text })),
      };
      const built = buildBriefMessages(input, (text) => tokens.count(text));
      parts = built.parts;
      totalTokens = built.totalTokens;

      requests = 1;
      let result;
      try {
        result = await llm.completeStructured({
          model: resolved.model,
          schema: BriefModelOutput,
          schemaName: BRIEF_SCHEMA_NAME,
          messages: built.messages,
          maxRetries: 0,
        });
      } catch (err) {
        outcome = 'model_error';
        if (err instanceof AppError) throw err;
        throw new ExternalServiceError('The brief model request failed');
      }
      tokensIn = result.tokensIn;
      tokensOut = result.tokensOut;
      const output = BriefModelOutput.safeParse(result.data);
      if (!output.success) {
        outcome = 'model_error';
        throw new ExternalServiceError('The brief model returned an invalid output');
      }

      const allowed = new Set(files.map((f) => f.path));
      if (blastMap) for (const f of blastFiles(blastMap)) allowed.add(f);
      const validated = validateOutput(output.data, allowed);
      dropped = validated.dropped;

      const intentState = !storedIntent ? 'missing' : storedIntent.head_sha === headSha ? 'current' : 'older';
      const missing = collectNotes({
        intent: intentState,
        blastDegradedReason: blastMap?.degraded ? (blastMap.reason ?? 'no_data') : null,
        blastUnavailable,
        specsNone: specDocs.documents.length === 0 && specDocs.skipped.length === 0,
        specsSkipped: specDocs.skipped,
        input: built.budgetNotes,
      });

      const stored = buildBriefRecord({
        prId: pull.id,
        headSha,
        generatedAt: now().toISOString(),
        model: result.model || resolved.model,
        tokensIn,
        tokensOut,
        costUsd: result.costUsd,
        missing,
        validated,
        intent: storedIntent
          ? {
              intent: storedIntent.intent,
              in_scope: storedIntent.in_scope,
              out_of_scope: storedIntent.out_of_scope,
            }
          : null,
        blast: blastMap,
      });
      try {
        await store.replace(workspaceId, prId, stored);
      } catch (err) {
        if (err instanceof NotFoundError) outcome = 'not_found';
        throw err;
      }

      const currentHead = (await pulls.currentHeadSha(workspaceId, prId)) ?? headSha;
      outcome = 'ok';
      return { ...stored, stale: isStale(stored.head_sha, currentHead) };
    } finally {
      ctx.log.info(
        {
          call: BRIEF_LOG_CALL,
          pr_id: prId,
          provider,
          model: modelId,
          parts,
          prompt_tokens: totalTokens,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          requests,
          dropped,
          outcome,
          duration_ms: now().getTime() - startedAt,
        },
        BRIEF_LOG_CALL,
      );
    }
  }
}
