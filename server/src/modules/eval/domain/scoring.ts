import type { EvalCaseType, EvalExpectation, EvalPair, Finding } from '@devdigest/shared';
import type { ScoredCase } from './types.js';

/**
 * Whether a finding's file and inclusive line range overlap an expectation's.
 *
 * @param exp - The expectation.
 * @param f - A kept finding.
 * @returns True when file is equal and the ranges overlap.
 */
export function overlapsExpectation(exp: EvalExpectation, f: Finding): boolean {
  if (f.file !== exp.file) return false;
  const lo = Math.min(f.start_line, f.end_line);
  const hi = Math.max(f.start_line, f.end_line);
  return lo <= exp.end_line && exp.start_line <= hi;
}

/**
 * The four-condition match rule (SPEC-05 AC-83): same file, overlapping lines, same category,
 * and, when `must_mention` is non-empty, one term as a case-insensitive literal substring of
 * the finding's title, rationale or suggestion. Severity and title are not compared.
 *
 * @param exp - The expectation.
 * @param f - A kept finding.
 * @returns True when the finding matches the expectation.
 */
export function findingMatches(exp: EvalExpectation, f: Finding): boolean {
  if (!overlapsExpectation(exp, f)) return false;
  if (f.category !== exp.category) return false;
  if (exp.must_mention.length === 0) return true;
  const haystacks = [f.title, f.rationale, f.suggestion ?? ''].map((t) => t.toLowerCase());
  return exp.must_mention.some((term) => {
    const needle = term.toLowerCase();
    return haystacks.some((h) => h.includes(needle));
  });
}

/**
 * Score one case against the findings the grounding gate kept (SPEC-05 AC-81..AC-88, AC-97).
 * Expectations go in stored order; each takes the first unpaired matching finding in output
 * order. Unmatched expectations then take the first unpaired finding that overlaps their
 * location but fails category or `must_mention` as a near-miss. Pure and deterministic.
 *
 * @param input - Case type, expectations in stored order and kept findings in output order.
 * @returns Pairs (verdict null, in expectation order), status and counters.
 */
export function scoreCase(input: {
  type: EvalCaseType;
  expectations: EvalExpectation[];
  kept: Finding[];
}): ScoredCase {
  const { type, expectations, kept } = input;
  const used = new Set<number>();
  const slots: (EvalPair | null)[] = expectations.map(() => null);
  const pairKind = type === 'must_find' ? 'match' : 'violation';

  expectations.forEach((exp, ei) => {
    for (let fi = 0; fi < kept.length; fi++) {
      const f = kept[fi];
      if (!f || used.has(fi) || !findingMatches(exp, f)) continue;
      used.add(fi);
      slots[ei] = { kind: pairKind, expectation_index: ei, finding_index: fi, verdict: null };
      return;
    }
  });

  expectations.forEach((exp, ei) => {
    if (slots[ei]) return;
    for (let fi = 0; fi < kept.length; fi++) {
      const f = kept[fi];
      if (!f || used.has(fi) || !overlapsExpectation(exp, f) || findingMatches(exp, f)) continue;
      used.add(fi);
      slots[ei] = { kind: 'near_miss', expectation_index: ei, finding_index: fi, verdict: null };
      return;
    }
  });

  const pairs = slots.filter((p): p is EvalPair => p !== null);
  const matched = pairs.filter((p) => p.kind === pairKind).length;
  const passed = type === 'must_find' ? matched === expectations.length : matched === 0;
  return {
    pairs,
    status: passed ? 'passed' : 'failed',
    unlabelled_count: kept.length - pairs.length,
    near_miss_count: pairs.filter((p) => p.kind === 'near_miss').length,
  };
}
