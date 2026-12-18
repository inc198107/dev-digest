import { EvalExpectation } from '@devdigest/shared';
import type { EvalCaseStatus, EvalCaseType } from '@devdigest/shared';
import type { SourceFinding } from './types.js';

/** Result of validating a raw Expected output value (plan D14). */
export type ParseExpectationsResult =
  | { ok: true; value: EvalExpectation[] }
  | { ok: false; message: string };

/**
 * Validate a raw Expected output value against the expectation schema (SPEC-05 AC-44).
 * `end_line` defaults to `start_line` and must be at least `start_line`. The message names
 * the failing expectation by its 1-based position.
 *
 * @param raw - The value received from the client.
 * @returns The parsed expectations, or a message for the 422 response.
 */
export function parseExpectations(raw: unknown): ParseExpectationsResult {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: 'Expected output must contain at least one expectation' };
  }
  const value: EvalExpectation[] = [];
  for (let i = 0; i < raw.length; i++) {
    const position = i + 1;
    const item: unknown = raw[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { ok: false, message: `Expectation ${position}: must be an object` };
    }
    const candidate: Record<string, unknown> = { ...(item as Record<string, unknown>) };
    if (candidate.end_line === undefined && typeof candidate.start_line === 'number') {
      candidate.end_line = candidate.start_line;
    }
    const parsed = EvalExpectation.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue && issue.path.length > 0 ? issue.path.join('.') : 'value';
      return {
        ok: false,
        message: `Expectation ${position}: ${path} is invalid (${issue?.message ?? 'invalid'})`,
      };
    }
    if (parsed.data.end_line < parsed.data.start_line) {
      return { ok: false, message: `Expectation ${position}: end_line must be ≥ start_line` };
    }
    value.push(parsed.data);
  }
  return { ok: true, value };
}

/**
 * Extract the inline code spans (text between a pair of single backticks) of the given texts
 * (SPEC-05 AC-10). Spans are trimmed, empty ones skipped, duplicates removed ignoring case,
 * and the order of first appearance is kept. Runs of two or more backticks are skipped.
 *
 * @param title - Finding title.
 * @param rationale - Finding rationale.
 * @param suggestion - Finding suggestion, if any.
 * @returns The `must_mention` terms.
 */
export function mustMentionFrom(
  title: string,
  rationale: string,
  suggestion?: string | null,
): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const text of [title, rationale, suggestion ?? '']) {
    let open = -1;
    let i = 0;
    while (i < text.length) {
      if (text[i] !== '`') {
        i++;
        continue;
      }
      let end = i;
      while (end < text.length && text[end] === '`') end++;
      if (end - i === 1) {
        if (open === -1) {
          open = i;
        } else {
          const span = text.slice(open + 1, i).trim();
          const key = span.toLowerCase();
          if (span !== '' && !seen.has(key)) {
            seen.add(key);
            terms.push(span);
          }
          open = -1;
        }
      }
      i = end;
    }
  }
  return terms;
}

/**
 * Build the single expectation a case is seeded with (SPEC-05 AC-9, AC-10).
 *
 * @param f - The source finding.
 * @returns An expectation with ordered lines and pre-filled `must_mention`.
 */
export function expectationFromFinding(f: SourceFinding): EvalExpectation {
  return {
    file: f.file,
    start_line: Math.min(f.start_line, f.end_line),
    end_line: Math.max(f.start_line, f.end_line),
    category: f.category,
    must_mention: mustMentionFrom(f.title, f.rationale, f.suggestion),
    severity: f.severity,
    title: f.title,
  };
}

/**
 * Case type and initial status for a finding decision (SPEC-05 AC-4, AC-6).
 *
 * @param decision - `accepted` or `dismissed`.
 * @returns `must_find` + `active` for accepted; `must_not_flag` + `draft` for dismissed.
 */
export function caseKindFor(decision: 'accepted' | 'dismissed'): {
  type: EvalCaseType;
  status: EvalCaseStatus;
} {
  return decision === 'accepted'
    ? { type: 'must_find', status: 'active' }
    : { type: 'must_not_flag', status: 'draft' };
}
