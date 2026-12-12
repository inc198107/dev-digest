import { reviewPullRequest } from '@devdigest/reviewer-core';
import type {
  EvalCaseResultStatus,
  EvalConfigSnapshot,
  Finding,
  LLMProvider,
} from '@devdigest/shared';
import { aggregateRun } from '../domain/metrics.js';
import { scoreCase } from '../domain/scoring.js';
import { finalStatus } from '../domain/status.js';
import { evalTaskLine } from '../domain/task.js';
import type {
  Clock,
  EvalCancelRegistry,
  EvalDiffParser,
  EvalLlmFactory,
  EvalRunStore,
  EvalUnitOfWork,
  FrozenCase,
  NewEvalResult,
} from './ports.js';

/** Thrown from the review engine's cancellation checkpoint to abort a run between calls. */
export class EvalRunCancelledError extends Error {
  /** Creates the abort signal error. */
  constructor() {
    super('Eval run cancelled');
    this.name = 'EvalRunCancelledError';
  }
}

/** In-memory cancel flags of the runs executing in this process (plan D3). */
export class InMemoryEvalCancelRegistry implements EvalCancelRegistry {
  private readonly requested = new Set<string>();

  /**
   * @param runId Run id.
   */
  request(runId: string): void {
    this.requested.add(runId);
  }

  /**
   * @param runId Run id.
   * @returns True when a cancel was requested for the run.
   */
  isRequested(runId: string): boolean {
    return this.requested.has(runId);
  }

  /**
   * @param runId Run id.
   */
  clear(runId: string): void {
    this.requested.delete(runId);
  }
}

/** Narrow dependencies of {@link EvalRunExecutor}. */
export interface EvalRunExecutorDeps {
  runs: EvalRunStore;
  uow: EvalUnitOfWork;
  llm: EvalLlmFactory;
  parseDiff: EvalDiffParser;
  cancels: EvalCancelRegistry;
  now: Clock;
}

/** Outcome of reviewing one case. */
type CaseOutcome = { kind: 'result'; result: NewEvalResult } | { kind: 'cancelled' };

/**
 * Executes a stored eval run: cases one after another through the review engine, each result
 * and the run aggregates written in one transaction guarded by `status = 'running'`
 * (SPEC-05 S-exec). No HTTP or LLM call happens inside a transaction.
 */
export class EvalRunExecutor {
  /**
   * @param deps Ports the executor reads and writes through.
   */
  constructor(private readonly deps: EvalRunExecutorDeps) {}

  /**
   * Run every included case of a run in position order, then set the final status.
   *
   * @param runId Run id.
   * @returns Resolves when the run stopped: finished, cancelled, or its row is gone.
   * @throws Whatever an unexpected failure throws (the caller marks the run `failed`).
   */
  async execute(runId: string): Promise<void> {
    const { runs, uow, cancels, now } = this.deps;
    try {
      const run = await runs.forExecution(runId);
      if (!run) return;
      const llm = await this.deps.llm(run.snapshot.provider);
      const statuses: EvalCaseResultStatus[] = [];

      for (let position = 0; position < run.included.length; position++) {
        const status = await runs.statusOf(runId);
        if (status !== 'running' || cancels.isRequested(runId)) return;
        const frozen = run.included[position]!;
        const outcome = await this.reviewCase(runId, run.snapshot, frozen, position, llm);
        if (outcome.kind === 'cancelled') return;

        const stored = await uow.run(async (tx) => {
          if ((await tx.lockRun(runId)) !== 'running') return false;
          if (!(await tx.insertResultIfRunning(runId, outcome.result))) return false;
          const all = await tx.listResultsForMetrics(runId);
          await tx.writeAggregates(runId, aggregateRun(all), all.length);
          return true;
        });
        if (!stored) return;
        statuses.push(outcome.result.status);
      }

      await runs.finalizeIfRunning(runId, finalStatus(statuses.map((s) => ({ status: s }))), now());
    } finally {
      cancels.clear(runId);
    }
  }

  /**
   * Review one frozen case and score it. A model failure becomes an `error` result (AC-76); a
   * cancellation aborts without a result.
   *
   * @param runId Run id.
   * @param snapshot The run's frozen configuration.
   * @param frozen The frozen case.
   * @param position Position of the case in the run.
   * @param llm The provider built for the snapshot's provider.
   * @returns The result to store, or `cancelled`.
   */
  private async reviewCase(
    runId: string,
    snapshot: EvalConfigSnapshot,
    frozen: FrozenCase,
    position: number,
    llm: LLMProvider,
  ): Promise<CaseOutcome> {
    const { cancels, now, parseDiff } = this.deps;
    const startedAt = now().getTime();
    const base = {
      position,
      case_id: frozen.case_id,
      case_name: frozen.name,
      case_type: frozen.type,
      expectations: frozen.expectations,
      input_fingerprint: frozen.input_fingerprint,
    };
    try {
      const body = frozen.input_meta.body;
      const outcome = await reviewPullRequest({
        systemPrompt: snapshot.system_prompt,
        model: snapshot.model,
        diff: parseDiff(frozen.input_diff),
        llm,
        strategy: snapshot.strategy,
        ...(body ? { prDescription: body } : {}),
        ...(snapshot.skills.length > 0 ? { skills: snapshot.skills.map((s) => s.text) } : {}),
        task: evalTaskLine(frozen.input_meta.title),
        checkCancelled: () => {
          if (cancels.isRequested(runId)) throw new EvalRunCancelledError();
        },
      });
      const kept: Finding[] = outcome.review.findings;
      const scored = scoreCase({ type: frozen.type, expectations: frozen.expectations, kept });
      return {
        kind: 'result',
        result: {
          ...base,
          status: scored.status,
          error: null,
          findings: kept,
          returned_count: kept.length + outcome.dropped.length,
          dropped_count: outcome.dropped.length,
          pairs: scored.pairs,
          unlabelled_count: scored.unlabelled_count,
          near_miss_count: scored.near_miss_count,
          duration_ms: now().getTime() - startedAt,
          cost_usd: outcome.costUsd,
        },
      };
    } catch (err) {
      if (err instanceof EvalRunCancelledError) return { kind: 'cancelled' };
      return {
        kind: 'result',
        result: {
          ...base,
          status: 'error',
          error: err instanceof Error ? err.message : 'Review failed',
          findings: [],
          returned_count: 0,
          dropped_count: 0,
          pairs: [],
          unlabelled_count: 0,
          near_miss_count: 0,
          duration_ms: now().getTime() - startedAt,
          cost_usd: null,
        },
      };
    }
  }
}
