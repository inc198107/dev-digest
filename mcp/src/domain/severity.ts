/** Finding severities, most severe first (matches the shared `Severity` contract). */
export const SEVERITIES = ['CRITICAL', 'WARNING', 'SUGGESTION'] as const;
export type Severity = (typeof SEVERITIES)[number];

/**
 * Rank of a severity; lower is more severe.
 * @param severity The severity.
 * @returns 0 for CRITICAL, 1 for WARNING, 2 for SUGGESTION
 */
export function severityRank(severity: Severity): number {
  return SEVERITIES.indexOf(severity);
}

/**
 * Comparator ordering CRITICAL before WARNING before SUGGESTION.
 * @param a First severity.
 * @param b Second severity.
 * @returns negative when `a` is more severe
 */
export function compareSeverity(a: Severity, b: Severity): number {
  return severityRank(a) - severityRank(b);
}

/**
 * Whether a finding passes a minimum-severity filter.
 * @param severity Severity of the finding.
 * @param min Minimum severity to keep; undefined keeps everything.
 * @returns true when `severity` is at least as severe as `min`
 */
export function atLeast(severity: Severity, min: Severity | undefined): boolean {
  return min === undefined || severityRank(severity) <= severityRank(min);
}
