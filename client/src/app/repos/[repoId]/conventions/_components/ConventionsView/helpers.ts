import type { ConventionCandidate } from "@devdigest/shared";

/**
 * @param candidates Conventions with `path:lines` evidence.
 * @returns How many different files back them.
 */
export function evidenceFileCount(candidates: Pick<ConventionCandidate, "evidence_path">[]): number {
  return new Set(candidates.map((c) => c.evidence_path.replace(/:\d+(-\d+)?$/, ""))).size;
}
