import { describe, expect, it } from 'vitest';
import type { EvalRun } from '@devdigest/shared';
import {
  caseLastResultCounts,
  deltasPp,
  lastKnownCost,
  pickHeadline,
  previousHeadline,
  trendPoints,
} from '../src/modules/eval/domain/history.js';
import type { RunForHistory } from '../src/modules/eval/domain/types.js';

function metrics(patch: Partial<EvalRun> = {}): EvalRun {
  return {
    recall: 0.5,
    precision: 0.5,
    citation_accuracy: 1,
    reviewed_recall: null,
    reviewed_precision: null,
    cases_passed: 1,
    cases_failed: 1,
    cases_error: 0,
    invalid_citations: 0,
    near_misses: 0,
    unlabelled: 0,
    pairs_total: 0,
    pairs_reviewed: 0,
    duration_ms: 1,
    cost_usd: null,
    ...patch,
  };
}

function run(
  id: string,
  ran_at: string,
  status: RunForHistory['status'],
  patch: Partial<RunForHistory> = {},
): RunForHistory {
  return {
    id,
    status,
    ran_at,
    agent_version: 1,
    dataset_fingerprint: 'ds1',
    metrics: metrics(),
    ...patch,
  };
}

const t = (n: number) => `2026-01-0${n}T10:00:00.000Z`;

describe('eval domain: history', () => {
  it('SPEC-05 AC-33 the headline is the latest done run; other statuses are ignored', () => {
    const runs = [
      run('r1', t(1), 'done'),
      run('r2', t(2), 'done'),
      run('r3', t(3), 'cancelled'),
      run('r4', t(4), 'interrupted'),
      run('r5', t(5), 'failed'),
      run('r6', t(6), 'running'),
    ];
    /** cancelled, interrupted, failed and running runs never drive the headline */
    expect(pickHeadline(runs)?.id).toBe('r2');
    /** the previous headline is the done run before it */
    expect(previousHeadline(runs)?.id).toBe('r1');
  });

  it('SPEC-05 AC-33 with no done run there is no headline', () => {
    /** nothing done gives null */
    expect(pickHeadline([run('r1', t(1), 'failed')])).toBeNull();
    /** one done run has no previous */
    expect(previousHeadline([run('r1', t(1), 'done')])).toBeNull();
  });

  it('SPEC-05 AC-33 a single-case run can be the headline', () => {
    const single = run('r2', t(2), 'done', {
      metrics: metrics({ cases_passed: 1, cases_failed: 0 }),
    });
    /** the latest done run wins whatever its size */
    expect(pickHeadline([run('r1', t(1), 'done'), single])?.id).toBe('r2');
  });

  it('SPEC-05 AC-33 deltas are in percentage points and pass rate is p over s', () => {
    const cur = metrics({
      recall: 0.75,
      precision: 0.5,
      citation_accuracy: 0.9,
      cases_passed: 3,
      cases_failed: 1,
    });
    const prev = metrics({
      recall: 0.5,
      precision: 0.5,
      citation_accuracy: 1,
      cases_passed: 1,
      cases_failed: 1,
    });
    /** recall +25pp, precision 0, citation -10pp, pass rate 75% vs 50% = +25pp */
    expect(deltasPp(cur, prev)).toEqual({
      recall: 25,
      precision: 0,
      citation_accuracy: -10,
      pass_rate: 25,
    });
  });

  it('SPEC-05 AC-33 a delta with a null side is null', () => {
    const d = deltasPp(metrics({ recall: null, cases_passed: 0, cases_failed: 0 }), metrics());
    /** no data on one side gives null for that delta */
    expect(d).toEqual({ recall: null, precision: 0, citation_accuracy: 0, pass_rate: null });
  });

  it('SPEC-05 AC-53 the last known cost is the newest non-null cost', () => {
    const runs = [
      run('r3', t(3), 'done'),
      run('r2', t(2), 'done', { metrics: metrics({ cost_usd: 0.4 }) }),
      run('r1', t(1), 'done', { metrics: metrics({ cost_usd: 0.1 }) }),
    ];
    /** unknown newest cost is skipped */
    expect(lastKnownCost(runs)).toBe(0.4);
    /** no costs means null */
    expect(lastKnownCost([run('r', t(1), 'done')])).toBeNull();
  });

  it('SPEC-05 AC-131 trend points carry the headline metrics per run', () => {
    const pts = trendPoints([run('r1', t(1), 'done', { metrics: metrics({ cost_usd: 0.2 }) })]);
    /** a point mirrors the run's metrics and pass rate */
    expect(pts[0]).toMatchObject({
      run_id: 'r1',
      recall: 0.5,
      pass_rate: 0.5,
      cost_usd: 0.2,
      dataset_changed: false,
    });
  });

  it('SPEC-05 AC-132 dataset_changed marks a fingerprint different from the previous point', () => {
    const pts = trendPoints([
      run('r1', t(1), 'done'),
      run('r2', t(2), 'done'),
      run('r3', t(3), 'done', { dataset_fingerprint: 'ds2' }),
      run('r4', t(4), 'done', { dataset_fingerprint: 'ds2' }),
    ]);
    /** only the run whose dataset differs from its predecessor is marked */
    expect(pts.map((p) => p.dataset_changed)).toEqual([false, false, true, false]);
  });

  it('SPEC-05 AC-27 last-result counts: expected, matched (match or violation) and near-misses', () => {
    const pair = (kind: 'match' | 'violation' | 'near_miss', i: number) => ({
      kind,
      expectation_index: i,
      finding_index: i,
      verdict: null,
    });
    /** two expectations, one match and one near-miss */
    expect(
      caseLastResultCounts({ expectations: [1, 2], pairs: [pair('match', 0), pair('near_miss', 1)] }),
    ).toEqual({ expected: 2, matched: 1, near_misses: 1 });
    /** violations count as matched */
    expect(
      caseLastResultCounts({ expectations: [1], pairs: [pair('violation', 0)] }),
    ).toEqual({ expected: 1, matched: 1, near_misses: 0 });
  });
});
