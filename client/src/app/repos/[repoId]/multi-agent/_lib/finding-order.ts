import type { Severity } from "@devdigest/shared";

/** Severity rank: lower comes first. */
const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

/** The fields the column order depends on. */
export interface Orderable {
  severity: Severity;
  file: string;
  start_line: number;
}

/**
 * Comparator for a column's findings: severity (CRITICAL, WARNING, SUGGESTION), then file path,
 * then start line (SPEC-06 AC-102).
 * @param a - first finding
 * @param b - second finding
 */
export function compareFindings(a: Orderable, b: Orderable): number {
  const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (bySeverity !== 0) return bySeverity;
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  return a.start_line - b.start_line;
}

/**
 * Sorted copy of the findings of one column.
 * @param findings - findings in any order
 */
export function sortFindings<T extends Orderable>(findings: readonly T[]): T[] {
  return [...findings].sort(compareFindings);
}
