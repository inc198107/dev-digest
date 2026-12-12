import type { EvalPair, EvalPairVerdict } from '@devdigest/shared';

/** Result of applying a verdict. */
export type ApplyVerdictResult = { ok: true; value: EvalPair[] } | { ok: false; message: string };

/**
 * Store or clear the verdict of one pair (SPEC-05 AC-99, AC-100). `wrong_issue` is valid for
 * match and violation pairs, `actually_correct` for near-miss pairs, `null` clears. Mechanical
 * fields are never changed (AC-101). The input is not mutated.
 *
 * @param pairs - The result's pairs.
 * @param index - Index of the pair.
 * @param verdict - The verdict, or null to remove it.
 * @returns The new pairs, or a message for the 422 response.
 */
export function applyVerdict(
  pairs: EvalPair[],
  index: number,
  verdict: EvalPairVerdict | null,
): ApplyVerdictResult {
  const pair = pairs[index];
  if (!Number.isInteger(index) || !pair) {
    return { ok: false, message: `Pair ${index} does not exist` };
  }
  if (verdict === 'wrong_issue' && pair.kind === 'near_miss') {
    return { ok: false, message: 'Verdict "wrong_issue" applies to match and violation pairs only' };
  }
  if (verdict === 'actually_correct' && pair.kind !== 'near_miss') {
    return { ok: false, message: 'Verdict "actually_correct" applies to near-miss pairs only' };
  }
  return { ok: true, value: pairs.map((p, i) => (i === index ? { ...p, verdict } : p)) };
}
