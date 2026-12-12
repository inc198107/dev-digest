import { describe, expect, it } from 'vitest';
import {
  caseKindFor,
  expectationFromFinding,
  mustMentionFrom,
  parseExpectations,
} from '../src/modules/eval/domain/expectations.js';

const valid = {
  file: 'src/a.ts',
  start_line: 3,
  end_line: 5,
  category: 'bug',
  must_mention: ['foo'],
};

describe('eval domain: expectations', () => {
  it('SPEC-05 AC-4 an accepted finding gives an active must_find case', () => {
    /** accepted decisions seed an active must_find case */
    expect(caseKindFor('accepted')).toEqual({ type: 'must_find', status: 'active' });
  });

  it('SPEC-05 AC-6 a dismissed finding gives a draft must_not_flag case', () => {
    /** dismissed decisions seed a draft must_not_flag case */
    expect(caseKindFor('dismissed')).toEqual({ type: 'must_not_flag', status: 'draft' });
  });

  it('SPEC-05 AC-9 the expectation holds file, ordered lines, category, severity and title', () => {
    const e = expectationFromFinding({
      file: 'src/a.ts',
      start_line: 9,
      end_line: 4,
      category: 'security',
      severity: 'CRITICAL',
      title: 'Leak',
      rationale: 'r',
    });
    /** reversed lines are ordered start <= end and the finding fields are copied */
    expect(e).toEqual({
      file: 'src/a.ts',
      start_line: 4,
      end_line: 9,
      category: 'security',
      must_mention: [],
      severity: 'CRITICAL',
      title: 'Leak',
    });
  });

  it('SPEC-05 AC-10 must_mention takes backtick spans in order, trimmed, non-empty, deduped', () => {
    const terms = mustMentionFrom(
      'Use `Foo` here',
      'call ` bar ` and `` and `foo` again',
      'try `Baz`',
    );
    /** spans are trimmed, empty ones skipped, Foo/foo deduped case-insensitively, first-appearance order kept */
    expect(terms).toEqual(['Foo', 'bar', 'Baz']);
  });

  it('SPEC-05 AC-10 an unpaired backtick yields no span and a missing suggestion is fine', () => {
    /** a lone backtick opens nothing */
    expect(mustMentionFrom('a ` b', 'plain', null)).toEqual([]);
  });

  it('SPEC-05 AC-44 a valid list parses and end_line defaults to start_line', () => {
    const { end_line: _unused, ...noEnd } = valid;
    const r = parseExpectations([noEnd]);
    /** an omitted end_line equals start_line */
    expect(r).toMatchObject({ ok: true, value: [{ start_line: 3, end_line: 3 }] });
  });

  it('SPEC-05 AC-44 an empty or non-array value is rejected', () => {
    /** at least one expectation is required */
    expect(parseExpectations([])).toMatchObject({ ok: false });
    /** a non-array is rejected */
    expect(parseExpectations({})).toMatchObject({ ok: false });
  });

  it('SPEC-05 AC-44 end_line below start_line names the 1-based position', () => {
    /** the message names the failing position and the rule */
    expect(parseExpectations([valid, { ...valid, start_line: 5, end_line: 4 }])).toEqual({
      ok: false,
      message: 'Expectation 2: end_line must be ≥ start_line',
    });
  });

  it.each([
    ['empty file', { file: '' }],
    ['zero start_line', { start_line: 0 }],
    ['fractional start_line', { start_line: 1.5 }],
    ['unknown category', { category: 'nit' }],
    ['empty must_mention term', { must_mention: [''] }],
    ['unknown severity', { severity: 'HIGH' }],
    ['non-string title', { title: 3 }],
  ])('SPEC-05 AC-44 rejects %s', (_name, patch) => {
    const r = parseExpectations([{ ...valid, ...patch }]);
    /** each schema rule violation is rejected with a message naming expectation 1 */
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('Expectation 1:') });
  });

  it('SPEC-05 AC-44 an item that is not an object is rejected', () => {
    /** non-object items are rejected by position */
    expect(parseExpectations([42])).toEqual({
      ok: false,
      message: 'Expectation 1: must be an object',
    });
  });
});
