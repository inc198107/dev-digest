import type {
  EvalCaseOutcome,
  EvalCompare,
  EvalCompareCase,
  EvalCompareMetrics,
  EvalCompareValue,
  EvalExpectation,
  EvalRun,
} from '@devdigest/shared';
import { canonicalJson } from './hashing.js';
import { aggregateRun, passRate } from './metrics.js';
import type { CompareRunInput, PositionedResult } from './types.js';

/** The computed part of a compare response; run records are added by the use case. */
export type CompareResult = Omit<EvalCompare, 'old' | 'new'>;

/**
 * Whether a case's live expectations differ from the run's frozen copy (SPEC-05 AC-108, D25).
 *
 * @param frozenExpectations - Expectations stored with the run.
 * @param liveExpectations - Current expectations, or undefined if the case was deleted.
 * @returns True when deleted or different in canonical JSON.
 */
export function caseChanged(
  frozenExpectations: EvalExpectation[],
  liveExpectations: EvalExpectation[] | undefined,
): boolean {
  if (liveExpectations === undefined) return true;
  return canonicalJson(frozenExpectations) !== canonicalJson(liveExpectations);
}

/**
 * Old, new and delta of a ratio (percentage points) or of a cost (USD).
 *
 * @param o - Old value.
 * @param n - New value.
 * @param scale - 100 for ratios (pp), 1 for USD.
 * @returns The compare value; delta null when either side is null.
 */
function value(o: number | null, n: number | null, scale: number): EvalCompareValue {
  const delta = o === null || n === null ? null : Math.round((n - o) * scale * 1e6) / 1e6;
  return { old: o, new: n, delta };
}

/**
 * Compare metrics of two aggregates.
 *
 * @param o - Old aggregate.
 * @param n - New aggregate.
 * @param reviewed - Use reviewed recall and precision.
 * @returns The compare metrics block.
 */
function metricsBlock(o: EvalRun, n: EvalRun, reviewed: boolean): EvalCompareMetrics {
  return {
    recall: value(reviewed ? o.reviewed_recall : o.recall, reviewed ? n.reviewed_recall : n.recall, 100),
    precision: value(
      reviewed ? o.reviewed_precision : o.precision,
      reviewed ? n.reviewed_precision : n.precision,
      100,
    ),
    citation_accuracy: value(o.citation_accuracy, n.citation_accuracy, 100),
    pass_rate: value(passRate(o), passRate(n), 100),
    cost_usd: value(o.cost_usd, n.cost_usd, 1),
  };
}

/**
 * Compare two runs over the cases scored in both (SPEC-05 AC-116..AC-122, AC-151, D12).
 * Cases are identified by the frozen `case_id`. A case with no result in a run is
 * `not_executed`; a case without a scored result on either side is "not comparable".
 *
 * @param old - The earlier-started run.
 * @param next - The later-started run.
 * @returns Metrics over comparable cases, dataset and config differences, flips and the
 *   not-comparable list.
 */
export function compareRuns(old: CompareRunInput, next: CompareRunInput): CompareResult {
  const oldByCase = indexByCase(old);
  const newByCase = indexByCase(next);

  const comparableOld: PositionedResult[] = [];
  const comparableNew: PositionedResult[] = [];
  const flips: EvalCompareCase[] = [];
  const notComparable: EvalCompareCase[] = [];
  let added = 0;
  let removed = 0;
  let edited = 0;

  for (const c of old.included_cases) {
    const other = next.included_cases.find((x) => x.case_id === c.case_id);
    if (!other) {
      removed++;
      continue;
    }
    if (other.input_fingerprint !== c.input_fingerprint) edited++;
    const ro = oldByCase.get(c.case_id);
    const rn = newByCase.get(c.case_id);
    const so = outcome(ro);
    const sn = outcome(rn);
    const row: EvalCompareCase = { case_id: c.case_id, case_name: other.name, old: so, new: sn };
    if (ro && rn && ro.status !== 'error' && rn.status !== 'error') {
      comparableOld.push(ro);
      comparableNew.push(rn);
      if (ro.status !== rn.status) flips.push(row);
    } else {
      notComparable.push(row);
    }
  }
  for (const c of next.included_cases) {
    if (!old.included_cases.some((x) => x.case_id === c.case_id)) added++;
  }

  const aggOld = aggregateRun(comparableOld);
  const aggNew = aggregateRun(comparableNew);
  const oldSkills = new Map(old.config_snapshot.skills.map((s) => [s.name, s.version]));
  const newSkills = new Map(next.config_snapshot.skills.map((s) => [s.name, s.version]));

  return {
    comparable_cases: comparableOld.length,
    mechanical: metricsBlock(aggOld, aggNew, false),
    reviewed: metricsBlock(aggOld, aggNew, true),
    dataset: {
      same: old.dataset_fingerprint === next.dataset_fingerprint,
      added,
      removed,
      edited,
    },
    config: {
      same: old.config_hash === next.config_hash,
      skills_added: [...newSkills.keys()].filter((n) => !oldSkills.has(n)),
      skills_removed: [...oldSkills.keys()].filter((n) => !newSkills.has(n)),
      skills_changed: [...newSkills.keys()].filter(
        (n) => oldSkills.has(n) && oldSkills.get(n) !== newSkills.get(n),
      ),
    },
    flips,
    not_comparable: notComparable,
  };
}

/**
 * Index a run's results by the case id of the case at their position.
 *
 * @param run - One side of the compare.
 * @returns Map from case id to its result.
 */
function indexByCase(run: CompareRunInput): Map<string, PositionedResult> {
  const byPosition = new Map(run.results.map((r) => [r.position, r]));
  const map = new Map<string, PositionedResult>();
  run.included_cases.forEach((c, position) => {
    const r = byPosition.get(position);
    if (r) map.set(c.case_id, r);
  });
  return map;
}

/**
 * Outcome of a case in one run.
 *
 * @param r - The case's result, if any.
 * @returns Its status, or `not_executed`.
 */
function outcome(r: PositionedResult | undefined): EvalCaseOutcome {
  return r ? r.status : 'not_executed';
}
