import type { EvalDeltas, EvalPair, EvalRun, EvalTrendPoint } from '@devdigest/shared';
import { passRate } from './metrics.js';
import type { RunForHistory } from './types.js';

/**
 * Done runs, newest first by start time (ties by id, descending).
 *
 * @param runs - Runs in any order and status.
 * @returns A new array of `done` runs.
 */
function doneNewestFirst(runs: RunForHistory[]): RunForHistory[] {
  return runs
    .filter((r) => r.status === 'done')
    .sort((a, b) => {
      const dt = Date.parse(b.ran_at) - Date.parse(a.ran_at);
      return dt !== 0 ? dt : b.id < a.id ? -1 : b.id > a.id ? 1 : 0;
    });
}

/**
 * The headline run: the most recent `done` run, single-case runs included (SPEC-05 AC-33).
 *
 * @param runs - Runs in any order and status.
 * @returns The headline run, or null.
 */
export function pickHeadline(runs: RunForHistory[]): RunForHistory | null {
  return doneNewestFirst(runs)[0] ?? null;
}

/**
 * The `done` run before the headline run.
 *
 * @param runs - Runs in any order and status.
 * @returns The previous headline run, or null.
 */
export function previousHeadline(runs: RunForHistory[]): RunForHistory | null {
  return doneNewestFirst(runs)[1] ?? null;
}

/**
 * Difference of two ratios in percentage points.
 *
 * @param cur - Current ratio.
 * @param prev - Previous ratio.
 * @returns The change in pp, or null if either side is null.
 */
function pp(cur: number | null, prev: number | null): number | null {
  if (cur === null || prev === null) return null;
  return Math.round((cur - prev) * 100 * 1e4) / 1e4;
}

/**
 * Changes of the headline metrics against the previous headline, in percentage points
 * (SPEC-05 AC-33).
 *
 * @param cur - Current run metrics.
 * @param prev - Previous run metrics.
 * @returns Deltas; a side without data gives null.
 */
export function deltasPp(cur: EvalRun, prev: EvalRun): EvalDeltas {
  return {
    recall: pp(cur.recall, prev.recall),
    precision: pp(cur.precision, prev.precision),
    citation_accuracy: pp(cur.citation_accuracy, prev.citation_accuracy),
    pass_rate: pp(passRate(cur), passRate(prev)),
  };
}

/**
 * Trend points of the done runs (SPEC-05 AC-131, AC-132).
 *
 * @param doneRunsChrono - Done runs, oldest first.
 * @returns One point per run; `dataset_changed` compares with the previous point.
 */
export function trendPoints(doneRunsChrono: RunForHistory[]): EvalTrendPoint[] {
  return doneRunsChrono.map((r, i) => ({
    run_id: r.id,
    ran_at: r.ran_at,
    agent_version: r.agent_version,
    recall: r.metrics.recall,
    precision: r.metrics.precision,
    citation_accuracy: r.metrics.citation_accuracy,
    pass_rate: passRate(r.metrics),
    cost_usd: r.metrics.cost_usd,
    dataset_fingerprint: r.dataset_fingerprint,
    dataset_changed:
      i > 0 && doneRunsChrono[i - 1]?.dataset_fingerprint !== r.dataset_fingerprint,
  }));
}

/**
 * The cost of the latest eval run that reported one (SPEC-05 AC-53).
 *
 * @param runsNewestFirst - Eval runs, newest first.
 * @returns A known cost, or null.
 */
export function lastKnownCost(runsNewestFirst: RunForHistory[]): number | null {
  for (const r of runsNewestFirst) {
    if (r.metrics.cost_usd !== null) return r.metrics.cost_usd;
  }
  return null;
}

/**
 * Summary counts of a case's last result (SPEC-05 AC-27).
 *
 * @param result - Expectations and pairs of the result.
 * @returns Expected count, matched (match or violation) count and near-misses.
 */
export function caseLastResultCounts(result: {
  expectations: unknown[];
  pairs: EvalPair[];
}): { expected: number; matched: number; near_misses: number } {
  return {
    expected: result.expectations.length,
    matched: result.pairs.filter((p) => p.kind === 'match' || p.kind === 'violation').length,
    near_misses: result.pairs.filter((p) => p.kind === 'near_miss').length,
  };
}
