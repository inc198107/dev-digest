import { and, asc, eq } from 'drizzle-orm';
import type { EvalPair, EvalRun, EvalRunStatus } from '@devdigest/shared';
import type { Db, DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type {
  EvalRunTx,
  EvalUnitOfWork,
  NewEvalResult,
  PositionedResult,
} from '../application/ports.js';
import { toPairs, toPositionedResult } from './mappers.js';

/** Transaction-bound operations over a run and its results. */
export class DrizzleEvalRunTx implements EvalRunTx {
  /**
   * @param db The transaction opened by the unit of work.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * @param runId Run id.
   * @returns The run's status after taking a row lock, or undefined when the row is gone.
   */
  async lockRun(runId: string): Promise<EvalRunStatus | undefined> {
    const [row] = await this.db
      .select({ status: t.evalRuns.status })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.id, runId))
      .for('update');
    return row?.status;
  }

  /**
   * @param runId Run id.
   * @param result The case result to store.
   * @returns False, writing nothing, unless the run is still `running` (D3).
   */
  async insertResultIfRunning(runId: string, result: NewEvalResult): Promise<boolean> {
    const status = await this.lockRun(runId);
    if (status !== 'running') return false;
    await this.db.insert(t.evalRunResults).values({
      runId,
      caseId: result.case_id,
      position: result.position,
      caseName: result.case_name,
      caseType: result.case_type,
      expectations: result.expectations,
      inputFingerprint: result.input_fingerprint,
      status: result.status,
      error: result.error,
      findings: result.findings,
      returnedCount: result.returned_count,
      droppedCount: result.dropped_count,
      pairs: result.pairs,
      unlabelledCount: result.unlabelled_count,
      nearMissCount: result.near_miss_count,
      durationMs: result.duration_ms,
      costUsd: result.cost_usd,
    });
    return true;
  }

  /**
   * @param runId Run id.
   * @returns Every stored result of the run in position order.
   */
  async listResultsForMetrics(runId: string): Promise<PositionedResult[]> {
    const rows = await this.db
      .select()
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId))
      .orderBy(asc(t.evalRunResults.position));
    return rows.map(toPositionedResult);
  }

  /**
   * @param runId Run id.
   * @param metrics Aggregates computed over all results of the run.
   * @param casesDone Number of results stored.
   */
  async writeAggregates(runId: string, metrics: EvalRun, casesDone: number): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({
        casesDone,
        recall: metrics.recall,
        precision: metrics.precision,
        citationAccuracy: metrics.citation_accuracy,
        reviewedRecall: metrics.reviewed_recall,
        reviewedPrecision: metrics.reviewed_precision,
        casesPassed: metrics.cases_passed,
        casesFailed: metrics.cases_failed,
        casesError: metrics.cases_error,
        invalidCitations: metrics.invalid_citations,
        nearMisses: metrics.near_misses,
        unlabelled: metrics.unlabelled,
        pairsTotal: metrics.pairs_total,
        pairsReviewed: metrics.pairs_reviewed,
        durationMs: metrics.duration_ms,
        costUsd: metrics.cost_usd,
      })
      .where(eq(t.evalRuns.id, runId));
  }

  /**
   * @param runId Run id.
   * @param resultId Result id.
   * @returns The pairs of that result, or undefined when it is not a result of the run.
   */
  async getPairs(runId: string, resultId: string): Promise<EvalPair[] | undefined> {
    const [row] = await this.db
      .select({ pairs: t.evalRunResults.pairs })
      .from(t.evalRunResults)
      .where(and(eq(t.evalRunResults.runId, runId), eq(t.evalRunResults.id, resultId)))
      .limit(1);
    return row ? toPairs(row.pairs) : undefined;
  }

  /**
   * @param resultId Result id.
   * @param pairs The pairs with their verdicts.
   */
  async setPairs(resultId: string, pairs: EvalPair[]): Promise<void> {
    await this.db.update(t.evalRunResults).set({ pairs }).where(eq(t.evalRunResults.id, resultId));
  }
}

/** Unit of work over Drizzle: one transaction, operations bound to it. */
export class DrizzleEvalUnitOfWork implements EvalUnitOfWork {
  /**
   * @param db The shared client that opens transactions.
   */
  constructor(private readonly db: Db) {}

  /**
   * @param work Operations to run against a transaction-bound handle.
   * @returns What `work` returns, after the transaction commits.
   */
  run<T>(work: (tx: EvalRunTx) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new DrizzleEvalRunTx(tx)));
  }
}
