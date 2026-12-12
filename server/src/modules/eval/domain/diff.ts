import { groundFindings } from '@devdigest/reviewer-core';
import type { EvalExpectation, Finding, UnifiedDiff } from '@devdigest/shared';

/** A changed file as stored for a PR. */
export interface PatchFile {
  path: string;
  patch: string | null;
}

/**
 * Assemble a unified diff text from stored per-file patches, in the format
 * `reviews/diff-loader.ts` uses (SPEC-05 AC-8). Files with an empty patch are skipped.
 *
 * @param files - Changed files with their patches.
 * @returns The diff text, or `''` when no file has a patch (AC-12).
 */
export function assembleCaseDiff(files: PatchFile[]): string {
  const parts: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    parts.push(`diff --git a/${f.path} b/${f.path}`);
    parts.push(`--- a/${f.path}`);
    parts.push(`+++ b/${f.path}`);
    parts.push(f.patch);
  }
  return parts.join('\n');
}

/**
 * Check a location touches a new-side hunk line of its file, through the grounding gate
 * on a synthetic `finding` (SPEC-05 AC-13, AC-45).
 *
 * @param diff - The parsed frozen diff.
 * @param loc - File and inclusive line range.
 * @returns True when the gate keeps the location.
 */
export function locationInDiff(
  diff: UnifiedDiff,
  loc: { file: string; start_line: number; end_line: number },
): boolean {
  const synthetic: Finding = {
    id: 'eval-location-check',
    severity: 'WARNING',
    category: 'bug',
    title: 'location check',
    file: loc.file,
    start_line: loc.start_line,
    end_line: loc.end_line,
    rationale: 'location check',
    confidence: 1,
    kind: 'finding',
  };
  return groundFindings([synthetic], diff).kept.length === 1;
}

/**
 * Find the first expectation whose location is outside the diff (SPEC-05 AC-45).
 *
 * @param diff - The parsed frozen diff.
 * @param expectations - Expectations in stored order.
 * @returns The 1-based position of the first offender, or null.
 */
export function firstExpectationOutsideDiff(
  diff: UnifiedDiff,
  expectations: EvalExpectation[],
): number | null {
  for (let i = 0; i < expectations.length; i++) {
    const e = expectations[i];
    if (e && !locationInDiff(diff, e)) return i + 1;
  }
  return null;
}
