import type { EvalPair, EvalRun } from '@devdigest/shared';
import type { ResultForMetrics } from './types.js';

/**
 * Safe division.
 *
 * @param n - Numerator.
 * @param d - Denominator.
 * @returns `n / d`, or null for a zero denominator (SPEC-05 AC-94).
 */
function ratio(n: number, d: number): number | null {
  return d === 0 ? null : n / d;
}

/**
 * Whether a pair counts as "same issue" (SPEC-05 AC-102).
 *
 * @param p - A pair.
 * @returns True for a match or violation without "wrong_issue", or a near-miss "actually_correct".
 */
export function isSameIssue(p: EvalPair): boolean {
  if (p.kind === 'near_miss') return p.verdict === 'actually_correct';
  return p.verdict !== 'wrong_issue';
}

/**
 * Aggregate the stored case results of a run (SPEC-05 AC-89..AC-95, AC-102, AC-103, D24).
 * Error cases are excluded from every ratio and counter (AC-93). Duration and cost are summed
 * over all results that report them, because an errored call still took time and money.
 *
 * @param results - All case results of the run.
 * @returns The run's aggregate metrics.
 */
export function aggregateRun(results: ResultForMetrics[]): EvalRun {
  const scored = results.filter((r) => r.status !== 'error');
  let mustFindTotal = 0;
  let matched = 0;
  let violations = 0;
  let sameFind = 0;
  let sameNegative = 0;
  let kept = 0;
  let returned = 0;
  let dropped = 0;
  let nearMisses = 0;
  let unlabelled = 0;
  let pairsTotal = 0;
  let pairsReviewed = 0;

  for (const r of scored) {
    returned += r.returned_count;
    dropped += r.dropped_count;
    kept += r.returned_count - r.dropped_count;
    const nm = r.pairs.filter((p) => p.kind === 'near_miss').length;
    nearMisses += nm;
    unlabelled += Math.max(0, r.returned_count - r.dropped_count - r.pairs.length);
    pairsTotal += r.pairs.length;
    pairsReviewed += r.pairs.filter((p) => p.verdict !== null).length;
    if (r.case_type === 'must_find') {
      mustFindTotal += r.expectations.length;
      matched += r.pairs.filter((p) => p.kind === 'match').length;
      sameFind += r.pairs.filter(isSameIssue).length;
    } else {
      violations += r.pairs.filter((p) => p.kind === 'violation').length;
      sameNegative += r.pairs.filter(isSameIssue).length;
    }
  }

  const costs = results.map((r) => r.cost_usd).filter((c): c is number => c !== null);
  const durations = results.map((r) => r.duration_ms).filter((d): d is number => d !== null);
  return {
    recall: ratio(matched, mustFindTotal),
    precision: ratio(matched, matched + violations),
    citation_accuracy: ratio(kept, returned),
    reviewed_recall: ratio(sameFind, mustFindTotal),
    reviewed_precision: ratio(sameFind, sameFind + sameNegative),
    cases_passed: scored.filter((r) => r.status === 'passed').length,
    cases_failed: scored.filter((r) => r.status === 'failed').length,
    cases_error: results.length - scored.length,
    invalid_citations: dropped,
    near_misses: nearMisses,
    unlabelled,
    pairs_total: pairsTotal,
    pairs_reviewed: pairsReviewed,
    duration_ms: durations.length === 0 ? null : durations.reduce((a, b) => a + b, 0),
    cost_usd: costs.length === 0 ? null : costs.reduce((a, b) => a + b, 0),
  };
}

/**
 * Pass rate "p / s" of a run (SPEC-05 AC-33).
 *
 * @param m - Run metrics.
 * @returns Passed over scored cases, or null when no case was scored.
 */
export function passRate(m: Pick<EvalRun, 'cases_passed' | 'cases_failed'>): number | null {
  return ratio(m.cases_passed, m.cases_passed + m.cases_failed);
}
