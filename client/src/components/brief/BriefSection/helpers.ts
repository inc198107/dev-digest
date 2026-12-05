import type { FindingRecord } from "@devdigest/shared";

/**
 * Formats a cost in US dollars: three decimals below one dollar, two from one dollar.
 * @param usd - Cost in dollars.
 * @returns The label, e.g. `$0.014`.
 */
export function formatCost(usd: number): string {
  return `$${usd.toFixed(usd < 1 ? 3 : 2)}`;
}

/**
 * Counts the blockers of a review: CRITICAL findings that were not dismissed (same rule as the Agent runs tab).
 * @param findings - Findings of one review.
 * @returns The number of open CRITICAL findings.
 */
export function countBlockers(findings: readonly Pick<FindingRecord, "severity" | "dismissed_at">[]): number {
  return findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;
}
