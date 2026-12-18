import { describe, it, expect } from 'vitest';
import { estimateFromRuns, median } from '../src/modules/reviews/domain/run-estimates.js';

describe('reviews run-estimates domain', () => {
  /** AC-49: no runs gives sample 0 and null medians. */
  it('SPEC-06 AC-49 empty sample', () => {
    expect(estimateFromRuns('a', 'm', [])).toEqual({
      agent_id: 'a',
      model: 'm',
      sample_size: 0,
      median_duration_ms: null,
      median_cost_usd: null,
    });
  });

  /** AC-47, AC-48: one run is its own median. */
  it('SPEC-06 AC-47 AC-48 single run', () => {
    const e = estimateFromRuns('a', 'm', [{ duration_ms: 4000, cost_usd: 0.02 }]);
    expect(e.sample_size).toBe(1);
    expect(e.median_duration_ms).toBe(4000);
    expect(e.median_cost_usd).toBe(0.02);
  });

  /** AC-47: an odd sample takes the middle value regardless of input order. */
  it('SPEC-06 AC-47 odd sample', () => {
    const runs = [3000, 1000, 2000].map((d) => ({ duration_ms: d, cost_usd: null }));
    expect(estimateFromRuns('a', 'm', runs).median_duration_ms).toBe(2000);
  });

  /** AC-47: an even sample averages the two middle values and rounds the duration. */
  it('SPEC-06 AC-47 even sample is rounded', () => {
    const runs = [1000, 2001].map((d) => ({ duration_ms: d, cost_usd: null }));
    expect(estimateFromRuns('a', 'm', runs).median_duration_ms).toBe(1501);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  /** AC-48, AC-49: null costs are skipped, sample size still counts every run. */
  it('SPEC-06 AC-48 AC-49 null costs are skipped', () => {
    const e = estimateFromRuns('a', 'm', [
      { duration_ms: 1000, cost_usd: null },
      { duration_ms: 2000, cost_usd: 0.1 },
      { duration_ms: 3000, cost_usd: 0.3 },
    ]);
    expect(e.sample_size).toBe(3);
    expect(e.median_cost_usd).toBeCloseTo(0.2, 10);
  });

  /** AC-48: all costs null gives a null cost median while the duration median stays. */
  it('SPEC-06 AC-48 all costs null', () => {
    const e = estimateFromRuns('a', 'm', [{ duration_ms: 1000, cost_usd: null }]);
    expect(e.median_cost_usd).toBeNull();
    expect(e.median_duration_ms).toBe(1000);
  });
});
