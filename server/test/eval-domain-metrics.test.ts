import { describe, expect, it } from 'vitest';
import type { EvalExpectation, EvalPair } from '@devdigest/shared';
import { aggregateRun, passRate } from '../src/modules/eval/domain/metrics.js';
import { scoreCase } from '../src/modules/eval/domain/scoring.js';
import type { ResultForMetrics } from '../src/modules/eval/domain/types.js';

const e: EvalExpectation = {
  file: 'a.ts',
  start_line: 1,
  end_line: 5,
  category: 'bug',
  must_mention: [],
};

function pair(kind: EvalPair['kind'], i: number, verdict: EvalPair['verdict'] = null): EvalPair {
  return { kind, expectation_index: i, finding_index: i, verdict };
}

function res(patch: Partial<ResultForMetrics>): ResultForMetrics {
  return {
    status: 'passed',
    case_type: 'must_find',
    expectations: [e],
    pairs: [pair('match', 0)],
    returned_count: 1,
    dropped_count: 0,
    duration_ms: 100,
    cost_usd: 0.5,
    ...patch,
  };
}

describe('eval domain: metrics', () => {
  it('SPEC-05 AC-89 recall is matched must_find expectations over all must_find expectations', () => {
    const m = aggregateRun([res({}), res({ status: 'failed', pairs: [], expectations: [e, e] })]);
    /** 1 matched of 3 expectations */
    expect(m.recall).toBeCloseTo(1 / 3);
  });

  it('SPEC-05 AC-90 precision is matches over matches plus must_not_flag violations', () => {
    const m = aggregateRun([
      res({}),
      res({ case_type: 'must_not_flag', status: 'failed', pairs: [pair('violation', 0)] }),
    ]);
    /** 1 match, 1 violation */
    expect(m.precision).toBe(0.5);
  });

  it('SPEC-05 AC-91 citation accuracy is kept over returned findings', () => {
    const m = aggregateRun([res({ returned_count: 4, dropped_count: 1 })]);
    /** 3 kept of 4 returned */
    expect(m.citation_accuracy).toBe(0.75);
  });

  it('SPEC-05 AC-92 invalid citations sum dropped findings', () => {
    const m = aggregateRun([
      res({ dropped_count: 2, returned_count: 3 }),
      res({ dropped_count: 1, returned_count: 1 }),
    ]);
    /** 2 + 1 dropped */
    expect(m.invalid_citations).toBe(3);
  });

  it('SPEC-05 AC-93 error cases are excluded from every metric but counted', () => {
    const m = aggregateRun([
      res({}),
      res({
        status: 'error',
        pairs: [],
        expectations: [e, e, e],
        returned_count: 9,
        dropped_count: 9,
      }),
    ]);
    /** the error case adds no expectations to recall */
    expect(m.recall).toBe(1);
    /** the error case adds no dropped citations */
    expect(m.invalid_citations).toBe(0);
    /** the error is counted separately */
    expect(m.cases_error).toBe(1);
    /** only the scored case counts as passed */
    expect(m.cases_passed).toBe(1);
  });

  it('SPEC-05 AC-94 empty denominators give null', () => {
    const m = aggregateRun([]);
    /** no data means null, not 0 */
    expect(m).toMatchObject({
      recall: null,
      precision: null,
      citation_accuracy: null,
      reviewed_recall: null,
      reviewed_precision: null,
      duration_ms: null,
      cost_usd: null,
    });
    const negativeOnly = aggregateRun([
      res({ case_type: 'must_not_flag', pairs: [], returned_count: 0 }),
    ]);
    /** only negative cases leave recall empty */
    expect(negativeOnly.recall).toBeNull();
    /** no findings leave citation accuracy empty */
    expect(aggregateRun([res({ returned_count: 0 })]).citation_accuracy).toBeNull();
    /** pass rate of nothing is null */
    expect(passRate(m)).toBeNull();
  });

  it('SPEC-05 AC-95 cost sums known costs, ignores unknown, null when none is known', () => {
    const mixed = aggregateRun([
      res({ cost_usd: 0.25 }),
      res({ cost_usd: null }),
      res({ cost_usd: 0 }),
    ]);
    /** known costs are summed and unknown skipped */
    expect(mixed.cost_usd).toBe(0.25);
    /** a known zero stays zero */
    expect(aggregateRun([res({ cost_usd: 0 })]).cost_usd).toBe(0);
    /** all unknown gives null */
    expect(aggregateRun([res({ cost_usd: null })]).cost_usd).toBeNull();
  });

  it('SPEC-05 AC-95 duration is the sum of case durations', () => {
    /** 100 + 250 */
    expect(aggregateRun([res({}), res({ duration_ms: 250 })]).duration_ms).toBe(350);
  });

  it('SPEC-05 AC-97 aggregating the same results twice is deeply equal', () => {
    const scored = scoreCase({
      type: 'must_find',
      expectations: [e],
      kept: [
        {
          id: 'f',
          severity: 'WARNING',
          category: 'bug',
          title: 't',
          file: 'a.ts',
          start_line: 2,
          end_line: 3,
          rationale: 'r',
          confidence: 1,
        },
      ],
    });
    const r = res({ pairs: scored.pairs });
    /** pure aggregation is repeatable */
    expect(aggregateRun([r])).toEqual(aggregateRun([r]));
  });

  it('SPEC-05 AC-101 verdicts change reviewed fields only, never the mechanical ones', () => {
    const a = aggregateRun([res({})]);
    const b = aggregateRun([res({ pairs: [pair('match', 0, 'wrong_issue')] })]);
    /** mechanical recall is unchanged */
    expect(b.recall).toBe(a.recall);
    /** mechanical precision is unchanged */
    expect(b.precision).toBe(a.precision);
    /** the case status counters are unchanged */
    expect([b.cases_passed, b.cases_failed]).toEqual([a.cases_passed, a.cases_failed]);
    /** reviewed recall reacts to the verdict */
    expect(b.reviewed_recall).toBe(0);
  });

  it('SPEC-05 AC-102 reviewed recall counts same-issue pairs over all must_find expectations', () => {
    const m = aggregateRun([
      res({
        expectations: [e, e, e, e],
        pairs: [
          pair('match', 0),
          pair('match', 1, 'wrong_issue'),
          pair('near_miss', 2, 'actually_correct'),
          pair('near_miss', 3),
        ],
        status: 'failed',
      }),
    ]);
    /** match + near-miss "actually correct" = 2 of 4; wrong_issue and bare near-miss do not count */
    expect(m.reviewed_recall).toBe(0.5);
    /** mechanical recall counts the 2 match pairs of 4 expectations */
    expect(m.recall).toBe(0.5);
  });

  it('SPEC-05 AC-103 reviewed precision divides same-issue must_find by itself plus same-issue must_not_flag', () => {
    const m = aggregateRun([
      res({ expectations: [e, e], pairs: [pair('match', 0), pair('match', 1)], status: 'passed' }),
      res({ case_type: 'must_not_flag', status: 'failed', pairs: [pair('violation', 0)] }),
      res({
        case_type: 'must_not_flag',
        status: 'failed',
        pairs: [pair('violation', 0, 'wrong_issue')],
      }),
    ]);
    /** numerator 2 with one same-issue violation: 2 / 3 */
    expect(m.reviewed_precision).toBeCloseTo(2 / 3);
    /** mechanical precision counts both violations: 2 / 4 */
    expect(m.precision).toBeCloseTo(2 / 4);
  });

  it('SPEC-05 AC-102 pairs_total and pairs_reviewed count pairs and verdicts over scored cases', () => {
    const m = aggregateRun([
      res({ pairs: [pair('match', 0, 'wrong_issue')] }),
      res({ pairs: [pair('match', 0)] }),
    ]);
    /** two pairs, one with a verdict */
    expect([m.pairs_total, m.pairs_reviewed]).toEqual([2, 1]);
  });

  it('SPEC-05 AC-33 pass rate is passed over scored', () => {
    /** 3 passed of 4 scored */
    expect(passRate({ cases_passed: 3, cases_failed: 1 })).toBe(0.75);
  });
});
