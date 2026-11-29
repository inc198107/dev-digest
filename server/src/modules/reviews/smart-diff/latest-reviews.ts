/** Minimal review shape needed to pick the latest review per agent. */
export interface AgentReviewLike {
  agent_id: string | null;
  kind: 'summary' | 'review';
}

/**
 * Keep the newest review of each agent, ignoring summary reviews.
 * @param reviews - reviews ordered newest first (as `reviewsForPull` returns them)
 * @returns the first `kind === 'review'` entry per `agent_id`, in input order
 */
export function pickLatestReviewPerAgent<T extends AgentReviewLike>(reviews: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of reviews) {
    if (r.kind !== 'review' || r.agent_id === null) continue;
    if (seen.has(r.agent_id)) continue;
    seen.add(r.agent_id);
    out.push(r);
  }
  return out;
}
