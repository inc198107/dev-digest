import type { FindingRecord } from "@devdigest/shared";

/**
 * @param f The finding.
 * @returns True once the finding is accepted or dismissed (SPEC-05 AC-3).
 */
export function isResolved(f: Pick<FindingRecord, "accepted_at" | "dismissed_at">): boolean {
  return !!f.accepted_at || !!f.dismissed_at;
}

/**
 * @param agentId The agent that owns the case.
 * @param caseId The case id.
 * @returns The agent page path that opens the case in the Evals tab (SPEC-05 AC-17).
 */
export function evalCasePath(agentId: string, caseId: string): string {
  return `/agents/${encodeURIComponent(agentId)}?tab=evals&case=${encodeURIComponent(caseId)}`;
}
