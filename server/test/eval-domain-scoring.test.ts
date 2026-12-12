import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import { findingMatches, scoreCase } from '../src/modules/eval/domain/scoring.js';

function exp(patch: Partial<EvalExpectation> = {}): EvalExpectation {
  return {
    file: 'a.ts',
    start_line: 10,
    end_line: 20,
    category: 'bug',
    must_mention: [],
    ...patch,
  };
}

function fnd(id: string, patch: Partial<Finding> = {}): Finding {
  return {
    id,
    severity: 'WARNING',
    category: 'bug',
    title: 'Title',
    file: 'a.ts',
    start_line: 12,
    end_line: 14,
    rationale: 'because',
    confidence: 0.9,
    ...patch,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('eval domain: scoring', () => {
  it('SPEC-05 AC-81 only kept findings are scored; none kept means nothing pairs', () => {
    const r = scoreCase({ type: 'must_find', expectations: [exp()], kept: [] });
    /** with no kept findings nothing matches, no near-miss and no unlabelled */
    expect(r).toMatchObject({
      status: 'failed',
      pairs: [],
      unlabelled_count: 0,
      near_miss_count: 0,
    });
  });

  it('SPEC-05 AC-82 scoring makes no network call', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('network is forbidden');
    });
    vi.stubGlobal('fetch', fetchSpy);
    scoreCase({ type: 'must_find', expectations: [exp()], kept: [fnd('f1')] });
    /** the scorer never calls fetch */
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('SPEC-05 AC-83 all four conditions give a match', () => {
    /** same file, overlapping lines and category match */
    expect(findingMatches(exp(), fnd('f1'))).toBe(true);
  });

  it('SPEC-05 AC-83 a different file does not match', () => {
    /** the path must be exactly equal */
    expect(findingMatches(exp(), fnd('f1', { file: 'b.ts' }))).toBe(false);
  });

  it('SPEC-05 AC-83 a different category does not match', () => {
    /** category must be the same */
    expect(findingMatches(exp(), fnd('f1', { category: 'perf' }))).toBe(false);
  });

  it.each([
    [1, 10, true],
    [20, 30, true],
    [1, 9, false],
    [21, 30, false],
  ])('SPEC-05 AC-83 inclusive line overlap %i-%i is %s', (s, e, expected) => {
    /** touching the boundary line overlaps; one line away does not */
    expect(findingMatches(exp(), fnd('f1', { start_line: s, end_line: e }))).toBe(expected);
  });

  it('SPEC-05 AC-83 must_mention is a case-insensitive literal substring of title, rationale or suggestion', () => {
    const e = exp({ must_mention: ['NullCheck', 'a.b(c'] });
    /** a term in the title matches ignoring case */
    expect(findingMatches(e, fnd('f', { title: 'missing nullcheck' }))).toBe(true);
    /** a term in the suggestion matches */
    expect(findingMatches(e, fnd('f', { suggestion: 'add NULLCHECK' }))).toBe(true);
    /** regex metacharacters are literal */
    expect(findingMatches(e, fnd('f', { rationale: 'calls a.b(c)' }))).toBe(true);
    /** no term present means no match */
    expect(findingMatches(e, fnd('f', { title: 'other' }))).toBe(false);
  });

  it('SPEC-05 AC-83 severity and title of the expectation are ignored', () => {
    /** informational fields do not affect matching */
    expect(findingMatches(exp({ severity: 'CRITICAL', title: 'zzz' }), fnd('f1'))).toBe(true);
  });

  it('SPEC-05 AC-84 a finding pairs with the first matching expectation in stored order', () => {
    const r = scoreCase({
      type: 'must_find',
      expectations: [exp({ start_line: 10, end_line: 13 }), exp({ start_line: 12, end_line: 14 })],
      kept: [fnd('f1')],
    });
    /** one finding overlapping two expectations pairs with the first only */
    expect(r.pairs).toEqual([
      { kind: 'match', expectation_index: 0, finding_index: 0, verdict: null },
    ]);
  });

  it('SPEC-05 AC-84 two findings on one expectation: the first output one pairs, the other is unlabelled', () => {
    const r = scoreCase({ type: 'must_find', expectations: [exp()], kept: [fnd('f1'), fnd('f2')] });
    /** the second finding stays unpaired */
    expect(r.pairs).toHaveLength(1);
    /** the first finding in output order is paired */
    expect(r.pairs[0]?.finding_index).toBe(0);
    /** the duplicate is unlabelled (AC-86) */
    expect(r.unlabelled_count).toBe(1);
  });

  it('SPEC-05 AC-85 an unmatched expectation takes an overlapping finding of another category as near-miss', () => {
    const r = scoreCase({
      type: 'must_find',
      expectations: [exp()],
      kept: [fnd('f1', { file: 'b.ts' }), fnd('f2', { category: 'perf' })],
    });
    /** the first unpaired finding that overlaps location but fails category is the near-miss */
    expect(r.pairs).toEqual([
      { kind: 'near_miss', expectation_index: 0, finding_index: 1, verdict: null },
    ]);
    /** the near-miss is counted */
    expect(r.near_miss_count).toBe(1);
    /** the non-overlapping finding is unlabelled */
    expect(r.unlabelled_count).toBe(1);
    /** a near-miss does not pass the case */
    expect(r.status).toBe('failed');
  });

  it('SPEC-05 AC-85 a finding already paired is never also a near-miss', () => {
    const r = scoreCase({
      type: 'must_find',
      expectations: [
        exp({ start_line: 10, end_line: 13 }),
        exp({ start_line: 12, end_line: 14, category: 'perf' }),
      ],
      kept: [fnd('f1')],
    });
    /** each finding is in at most one pair */
    expect(r.pairs).toHaveLength(1);
    /** the match came first */
    expect(r.pairs[0]?.kind).toBe('match');
  });

  it('SPEC-05 AC-85 a must_mention miss is a near-miss', () => {
    const r = scoreCase({
      type: 'must_find',
      expectations: [exp({ must_mention: ['zzz'] })],
      kept: [fnd('f1')],
    });
    /** location matched but topic did not */
    expect(r.pairs[0]?.kind).toBe('near_miss');
  });

  it('SPEC-05 AC-86 every unpaired kept finding is unlabelled', () => {
    const r = scoreCase({
      type: 'must_find',
      expectations: [exp()],
      kept: [fnd('f1'), fnd('f2', { file: 'z.ts' }), fnd('f3', { file: 'z.ts' })],
    });
    /** one pair, two unlabelled */
    expect(r.unlabelled_count).toBe(2);
  });

  it('SPEC-05 AC-87 a must_find case passes only when every expectation matches', () => {
    const two = [exp(), exp({ file: 'b.ts' })];
    const all = scoreCase({
      type: 'must_find',
      expectations: two,
      kept: [fnd('f1'), fnd('f2', { file: 'b.ts' })],
    });
    /** all matched passes */
    expect(all.status).toBe('passed');
    /** one missing fails */
    expect(scoreCase({ type: 'must_find', expectations: two, kept: [fnd('f1')] }).status).toBe(
      'failed',
    );
  });

  it('SPEC-05 AC-88 a match on must_not_flag is a violation and fails the case', () => {
    const r = scoreCase({ type: 'must_not_flag', expectations: [exp()], kept: [fnd('f1')] });
    /** the pair kind is violation */
    expect(r.pairs[0]?.kind).toBe('violation');
    /** the case fails */
    expect(r.status).toBe('failed');
  });

  it('SPEC-05 AC-88 a must_not_flag case with no violation passes', () => {
    const elsewhere = scoreCase({
      type: 'must_not_flag',
      expectations: [exp()],
      kept: [fnd('f1', { file: 'z.ts' })],
    });
    /** nothing flagged there means pass */
    expect(elsewhere.status).toBe('passed');
    const nearMiss = scoreCase({
      type: 'must_not_flag',
      expectations: [exp()],
      kept: [fnd('f1', { category: 'perf' })],
    });
    /** a near-miss is not a violation */
    expect(nearMiss.status).toBe('passed');
  });

  it('SPEC-05 AC-97 scoring twice gives deeply equal results', () => {
    const input = {
      type: 'must_find' as const,
      expectations: [exp(), exp({ file: 'b.ts' })],
      kept: [fnd('f1'), fnd('f2', { category: 'perf', file: 'b.ts' })],
    };
    /** identical input gives identical output */
    expect(scoreCase(input)).toEqual(scoreCase(input));
  });
});
