import type { EvalExpectation } from "@devdigest/shared";

/** Result of parsing the Expected output text. */
export type ParsedExpected = { ok: true; value: unknown } | { ok: false };

/** Expectation appended by "Finding skeleton" (SPEC-05 AC-43). */
export const FINDING_SKELETON: EvalExpectation = {
  file: "",
  start_line: 1,
  end_line: 1,
  category: "bug",
  must_mention: [],
};

/**
 * @param stored The case's stored expectations.
 * @returns The text the editor starts with: pretty-printed JSON, two spaces.
 */
export function expectedToText(stored: unknown): string {
  return JSON.stringify(stored, null, 2);
}

/**
 * @param text The editor text.
 * @returns The parsed value, or `{ ok: false }` when it is not valid JSON (SPEC-05 AC-41).
 */
export function parseExpected(text: string): ParsedExpected {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * @param text The editor text.
 * @returns The text with the skeleton appended to the array, or null when the JSON is invalid or
 * not an array (SPEC-05 AC-43).
 */
export function appendSkeleton(text: string): string | null {
  const parsed = parseExpected(text);
  if (!parsed.ok || !Array.isArray(parsed.value)) return null;
  return expectedToText([...(parsed.value as unknown[]), FINDING_SKELETON]);
}

/**
 * @param text The editor text.
 * @param stored The case's stored expectations.
 * @returns True when the text differs semantically from the stored value (whitespace ignored);
 * invalid JSON counts as changed.
 */
export function isExpectedChanged(text: string, stored: unknown): boolean {
  const parsed = parseExpected(text);
  if (!parsed.ok) return true;
  return JSON.stringify(parsed.value) !== JSON.stringify(stored);
}

/**
 * @param ms A duration in milliseconds, or null.
 * @returns Seconds with one decimal, or null.
 */
export function msToSeconds(ms: number | null | undefined): string | null {
  return ms == null ? null : (ms / 1000).toFixed(1);
}
