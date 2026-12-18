import { describe, expect, it } from 'vitest';
import type { EvalPair } from '@devdigest/shared';
import { applyVerdict } from '../src/modules/eval/domain/verdict.js';

const pairs: EvalPair[] = [
  { kind: 'match', expectation_index: 0, finding_index: 0, verdict: null },
  { kind: 'violation', expectation_index: 1, finding_index: 1, verdict: null },
  { kind: 'near_miss', expectation_index: 2, finding_index: 2, verdict: null },
];

describe('eval domain: verdict', () => {
  it('SPEC-05 AC-99 wrong_issue is stored on a match and a violation', () => {
    /** match accepts wrong_issue */
    expect(applyVerdict(pairs, 0, 'wrong_issue')).toMatchObject({
      ok: true,
      value: [{ verdict: 'wrong_issue' }, { verdict: null }, { verdict: null }],
    });
    /** violation accepts wrong_issue */
    expect(applyVerdict(pairs, 1, 'wrong_issue')).toMatchObject({ ok: true });
  });

  it('SPEC-05 AC-99 actually_correct is stored on a near-miss only', () => {
    /** near-miss accepts actually_correct */
    expect(applyVerdict(pairs, 2, 'actually_correct')).toMatchObject({ ok: true });
    /** match refuses actually_correct */
    expect(applyVerdict(pairs, 0, 'actually_correct')).toMatchObject({ ok: false });
    /** near-miss refuses wrong_issue */
    expect(applyVerdict(pairs, 2, 'wrong_issue')).toMatchObject({ ok: false });
  });

  it('SPEC-05 AC-99 an unknown pair index is refused', () => {
    /** index outside the list gives an error message */
    expect(applyVerdict(pairs, 9, 'wrong_issue')).toMatchObject({
      ok: false,
      message: expect.any(String),
    });
  });

  it('SPEC-05 AC-100 null removes a stored verdict', () => {
    const set = applyVerdict(pairs, 0, 'wrong_issue');
    if (!set.ok) throw new Error('setup failed');
    /** clearing restores a null verdict */
    expect(applyVerdict(set.value, 0, null)).toMatchObject({
      ok: true,
      value: [{ verdict: null }, {}, {}],
    });
  });

  it('SPEC-05 AC-101 mechanical fields and the input stay unchanged', () => {
    const r = applyVerdict(pairs, 0, 'wrong_issue');
    if (!r.ok) throw new Error('setup failed');
    const strip = (list: EvalPair[]) => list.map(({ verdict: _v, ...rest }) => rest);
    /** only the verdict differs */
    expect(strip(r.value)).toEqual(strip(pairs));
    /** the input array is not mutated */
    expect(pairs[0]?.verdict).toBeNull();
  });
});
