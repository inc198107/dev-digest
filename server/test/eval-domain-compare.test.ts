import { describe, expect, it } from 'vitest';
import type { EvalConfigSnapshot, EvalExpectation } from '@devdigest/shared';
import { caseChanged, compareRuns } from '../src/modules/eval/domain/compare.js';
import type {
  CompareRunInput,
  FrozenCase,
  PositionedResult,
} from '../src/modules/eval/domain/types.js';

const meta = { number: 1, repo_full_name: 'o/r', title: 'T', body: '', head_sha: 'h' };
const ex: EvalExpectation = {
  file: 'a.ts',
  start_line: 1,
  end_line: 2,
  category: 'bug',
  must_mention: [],
};
const cfg: EvalConfigSnapshot = {
  agent_version: 1,
  provider: 'openai',
  model: 'm',
  strategy: 'single-pass',
  system_prompt: 'p',
  skills: [],
};

function fc(id: string, fp = `fp-${id}`): FrozenCase {
  return {
    case_id: id,
    name: `name-${id}`,
    type: 'must_find',
    expectations: [ex],
    input_diff: 'd',
    input_meta: meta,
    input_fingerprint: fp,
  };
}

function result(
  position: number,
  status: PositionedResult['status'],
  patch: Partial<PositionedResult> = {},
): PositionedResult {
  return {
    position,
    status,
    case_type: 'must_find',
    expectations: [ex],
    pairs:
      status === 'passed'
        ? [{ kind: 'match', expectation_index: 0, finding_index: 0, verdict: null }]
        : [],
    returned_count: status === 'error' ? 0 : 1,
    dropped_count: 0,
    duration_ms: 10,
    cost_usd: 1,
    ...patch,
  };
}

function side(
  cases: FrozenCase[],
  results: PositionedResult[],
  patch: Partial<CompareRunInput> = {},
): CompareRunInput {
  return {
    included_cases: cases,
    results,
    config_snapshot: cfg,
    config_hash: 'h1',
    dataset_fingerprint: 'd1',
    ...patch,
  };
}

describe('eval domain: compare', () => {
  it('SPEC-05 AC-108 a deleted case or different expectations count as changed', () => {
    const reordered = { must_mention: [], category: 'bug', end_line: 2, start_line: 1, file: 'a.ts' };
    /** a deleted case is changed */
    expect(caseChanged([ex], undefined)).toBe(true);
    /** key order does not matter */
    expect(caseChanged([ex], [reordered as EvalExpectation])).toBe(false);
    /** an edited expectation is changed */
    expect(caseChanged([ex], [{ ...ex, end_line: 3 }])).toBe(true);
  });

  it('SPEC-05 AC-117 metrics are computed only over cases scored in both runs', () => {
    const old = side([fc('a'), fc('b')], [result(0, 'passed'), result(1, 'failed')]);
    const next = side(
      [fc('a'), fc('b'), fc('c')],
      [result(0, 'passed'), result(1, 'error'), result(2, 'passed')],
    );
    const c = compareRuns(old, next);
    /** only case a is scored in both */
    expect(c.comparable_cases).toBe(1);
    /** recall is over the comparable subset on both sides: 1 of 1 */
    expect(c.mechanical.recall).toEqual({ old: 1, new: 1, delta: 0 });
  });

  it('SPEC-05 AC-116 recall, precision, citation and cost carry old, new and delta', () => {
    const old = side([fc('a'), fc('b')], [result(0, 'failed'), result(1, 'passed')]);
    const next = side(
      [fc('a'), fc('b')],
      [result(0, 'passed', { cost_usd: 3 }), result(1, 'passed', { cost_usd: 3 })],
    );
    const c = compareRuns(old, next);
    /** recall 1/2 to 2/2 is +50pp */
    expect(c.mechanical.recall).toEqual({ old: 0.5, new: 1, delta: 50 });
    /** cost delta is in USD */
    expect(c.mechanical.cost_usd).toEqual({ old: 2, new: 6, delta: 4 });
    /** pass rate delta in pp */
    expect(c.mechanical.pass_rate.delta).toBe(50);
  });

  it('SPEC-05 AC-118 reviewed metrics are offered next to mechanical ones over the same comparable subset (AC-117)', () => {
    const wrong = result(0, 'passed', {
      pairs: [{ kind: 'match', expectation_index: 0, finding_index: 0, verdict: 'wrong_issue' }],
    });
    const c = compareRuns(side([fc('a')], [result(0, 'passed')]), side([fc('a')], [wrong]));
    /** reviewed recall drops while mechanical recall stays */
    expect(c.reviewed.recall).toEqual({ old: 1, new: 0, delta: -100 });
    /** mechanical recall is unchanged */
    expect(c.mechanical.recall.delta).toBe(0);
  });

  it('SPEC-05 AC-94 a null side gives a null delta', () => {
    const c = compareRuns(
      side([fc('a')], [result(0, 'passed', { cost_usd: null })]),
      side([fc('a')], [result(0, 'passed')]),
    );
    /** unknown cost on one side has no delta */
    expect(c.mechanical.cost_usd).toEqual({ old: null, new: 1, delta: null });
  });

  it('SPEC-05 AC-119 same fingerprints mean same dataset', () => {
    const a = side([fc('a')], [result(0, 'passed')]);
    /** equal fingerprints */
    expect(compareRuns(a, a).dataset).toEqual({ same: true, added: 0, removed: 0, edited: 0 });
  });

  it('SPEC-05 AC-119 a changed dataset counts added, removed and edited cases', () => {
    const old = side([fc('a'), fc('b'), fc('e')], [], { dataset_fingerprint: 'd1' });
    const next = side([fc('a'), fc('e', 'edited'), fc('n')], [], { dataset_fingerprint: 'd2' });
    /** n is new, b is gone, e differs */
    expect(compareRuns(old, next).dataset).toEqual({
      same: false,
      added: 1,
      removed: 1,
      edited: 1,
    });
  });

  it('SPEC-05 AC-121 skills added, removed and with a changed version are listed', () => {
    const sk = (name: string, version: number) => ({ name, version, text: '' });
    const old = side([], [], {
      config_snapshot: { ...cfg, skills: [sk('keep', 1), sk('gone', 1), sk('bump', 1)] },
    });
    const next = side([], [], {
      config_hash: 'h2',
      config_snapshot: { ...cfg, skills: [sk('keep', 1), sk('bump', 2), sk('new', 1)] },
    });
    /** added, removed and bumped skills are named; unchanged ones are not */
    expect(compareRuns(old, next).config).toEqual({
      same: false,
      skills_added: ['new'],
      skills_removed: ['gone'],
      skills_changed: ['bump'],
    });
  });

  it('SPEC-05 AC-121 equal config hashes mean same configuration', () => {
    /** same hash, no skill differences */
    expect(compareRuns(side([], []), side([], [])).config).toEqual({
      same: true,
      skills_added: [],
      skills_removed: [],
      skills_changed: [],
    });
  });

  it('SPEC-05 AC-122 only comparable cases whose status differs are flips', () => {
    const old = side(
      [fc('a'), fc('b'), fc('c')],
      [result(0, 'passed'), result(1, 'failed'), result(2, 'passed')],
    );
    const next = side(
      [fc('a'), fc('b'), fc('c')],
      [result(0, 'failed'), result(1, 'failed'), result(2, 'error')],
    );
    const c = compareRuns(old, next);
    /** a flipped, b stayed, c is not comparable and never a flip */
    expect(c.flips).toEqual([
      { case_id: 'a', case_name: 'name-a', old: 'passed', new: 'failed' },
    ]);
  });

  it('SPEC-05 AC-151 a case with an error in one run is not comparable, with both outcomes', () => {
    const c = compareRuns(
      side([fc('c')], [result(0, 'passed')]),
      side([fc('c')], [result(0, 'error')]),
    );
    /** the error side is shown, no delta computed */
    expect(c.not_comparable).toEqual([
      { case_id: 'c', case_name: 'name-c', old: 'passed', new: 'error' },
    ]);
    /** no comparable cases leave recall without data */
    expect(c.mechanical.recall).toEqual({ old: null, new: null, delta: null });
  });

  it('SPEC-05 AC-151 a single-case run against a full run lists the unexecuted cases as not executed', () => {
    const full = side([fc('a'), fc('b')], [result(0, 'passed'), result(1, 'passed')]);
    const single = side([fc('a'), fc('b')], [result(0, 'passed')]);
    const c = compareRuns(full, single);
    /** b has no result in the single run */
    expect(c.not_comparable).toEqual([
      { case_id: 'b', case_name: 'name-b', old: 'passed', new: 'not_executed' },
    ]);
    /** a stays comparable */
    expect(c.comparable_cases).toBe(1);
  });
});
