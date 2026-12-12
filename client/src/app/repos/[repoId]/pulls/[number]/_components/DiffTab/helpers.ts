import type { FindingRecord, ReviewRecord, SmartDiffGroup } from "@devdigest/shared";
import { SEVERITY_LABEL_KEY } from "./constants";

/**
 * Latest `kind === 'review'` review per agent (same rule as the server's `latest-reviews.ts`).
 * @param reviews Reviews, newest first.
 * @returns At most one review per `agent_id`; reviews without an agent are skipped.
 */
export function pickLatestReviewPerAgent(reviews: ReviewRecord[]): ReviewRecord[] {
  const seen = new Set<string>();
  const out: ReviewRecord[] = [];
  for (const r of reviews) {
    if (r.kind !== "review" || r.agent_id === null) continue;
    if (seen.has(r.agent_id)) continue;
    seen.add(r.agent_id);
    out.push(r);
  }
  return out;
}

/**
 * Findings shown in the diff: from the latest review per agent, dismissed ones dropped.
 * @param reviews Reviews, newest first.
 */
export function diffFindings(reviews: ReviewRecord[]): FindingRecord[] {
  return pickLatestReviewPerAgent(reviews)
    .flatMap((r) => r.findings)
    .filter((f) => !f.dismissed_at);
}

/**
 * Localization key of a severity caption.
 * @param severity Finding severity.
 * @returns "blocker" | "warning" | "suggestion", or null (INFO has no caption).
 */
export function severityLabelKey(severity: string): "blocker" | "warning" | "suggestion" | null {
  return SEVERITY_LABEL_KEY[severity] ?? null;
}

/**
 * Number of FILES of a group that have at least one finding line.
 * @param group Smart diff group.
 */
export function groupFindingFiles(group: SmartDiffGroup): number {
  return group.files.filter((f) => f.finding_lines.length > 0).length;
}

/**
 * Agent that owns each finding shown in the diff; the selection rule is
 * {@link pickLatestReviewPerAgent}, unchanged.
 * @param reviews Reviews, newest first.
 * @returns Map from finding id to the agent id of its review.
 */
export function agentIdByFinding(reviews: ReviewRecord[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of pickLatestReviewPerAgent(reviews)) {
    if (r.agent_id === null) continue;
    for (const f of r.findings) out.set(f.id, r.agent_id);
  }
  return out;
}
