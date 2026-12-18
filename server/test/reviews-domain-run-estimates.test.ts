import { describe, it, expect } from 'vitest';
import { estimateFromRuns, median } from '../src/modules/reviews/domain/run-estimates.js';

describe('reviews run-estimates domain', () => {
  /** AC-49: no runs gives sample 0 and null medians. */
  it('SPEC-06 AC-49 empty sample', () => {
    /** With no history the estimate reports sample size 0 and null medians (not 0), so the UI can say 'no estimate' instead of showing a fake zero (AC-49). */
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
    /** A single historical run counts as a sample of one (AC-47). */
    expect(e.sample_size).toBe(1);
    /** With one run the median duration is that run's own duration (AC-47). */
    expect(e.median_duration_ms).toBe(4000);
    /** With one run the median cost is that run's own cost (AC-48). */
    expect(e.median_cost_usd).toBe(0.02);
  });

  /** AC-47: an odd sample takes the middle value regardless of input order. */
  it('SPEC-06 AC-47 odd sample', () => {
    const runs = [3000, 1000, 2000].map((d) => ({ duration_ms: d, cost_usd: null }));
    /** For an odd sample the median is the middle value after sorting, so input order cannot skew the estimate (AC-47). */
    expect(estimateFromRuns('a', 'm', runs).median_duration_ms).toBe(2000);
  });

  /** AC-47: an even sample averages the two middle values and rounds the duration. */
  it('SPEC-06 AC-47 even sample is rounded', () => {
    const runs = [1000, 2001].map((d) => ({ duration_ms: d, cost_usd: null }));
    /** For an even sample the two middle values are averaged (1500.5) and the duration is rounded to whole milliseconds (AC-47). */
    expect(estimateFromRuns('a', 'm', runs).median_duration_ms).toBe(1501);
    /** The raw median helper averages the two middle values without rounding (AC-47). */
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  /** AC-48, AC-49: null costs are skipped, sample size still counts every run. */
  it('SPEC-06 AC-48 AC-49 null costs are skipped', () => {
    const e = estimateFromRuns('a', 'm', [
      { duration_ms: 1000, cost_usd: null },
      { duration_ms: 2000, cost_usd: 0.1 },
      { duration_ms: 3000, cost_usd: 0.3 },
    ]);
    /** Sample size counts every run, including those with a null cost (AC-49). */
    expect(e.sample_size).toBe(3);
    /** The cost median uses only the known costs (0.1 and 0.3), so the null cost does not drag it to 0.1 (AC-48). */
    expect(e.median_cost_usd).toBeCloseTo(0.2, 10);
  });

  /** AC-48: all costs null gives a null cost median while the duration median stays. */
  it('SPEC-06 AC-48 all costs null', () => {
    const e = estimateFromRuns('a', 'm', [{ duration_ms: 1000, cost_usd: null }]);
    /** When no run has a cost the cost median is null rather than 0 (AC-48). */
    expect(e.median_cost_usd).toBeNull();
    /** Unknown costs do not affect the duration median, which is still computed (AC-48). */
    expect(e.median_duration_ms).toBe(1000);
  });
});
