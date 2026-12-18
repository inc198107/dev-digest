import type { AgentRunEstimate } from '@devdigest/shared';

/**
 * Run estimates (domain ring, SPEC-06 AC-47 to AC-49). Pure: the caller passes the agent's last
 * 10 done, local runs on its current model; nothing here reads the database.
 */

/** One past run as the estimate sees it. */
export interface EstimateRun {
  duration_ms: number | null;
  cost_usd: number | null;
}

/**
 * Median of numbers; an even count gives the mean of the two middle values (D14 d).
 *
 * @param values The numbers (not modified).
 * @returns The median, or null for an empty list.
 */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid];
  if (hi === undefined) return null;
  if (sorted.length % 2 === 1) return hi;
  const lo = sorted[mid - 1];
  return lo === undefined ? null : (lo + hi) / 2;
}

/**
 * Builds one estimate row (AC-47 to AC-49).
 *
 * @param agentId The agent's id.
 * @param model The agent's current model.
 * @param runs Its last (up to 10) done, local runs on that model.
 * @returns `sample_size` = number of runs; rounded duration median and cost median over the
 *   non-null values; both medians null when no value is known.
 */
export function estimateFromRuns(
  agentId: string,
  model: string,
  runs: readonly EstimateRun[],
): AgentRunEstimate {
  const durations: number[] = [];
  const costs: number[] = [];
  for (const r of runs) {
    if (r.duration_ms !== null) durations.push(r.duration_ms);
    if (r.cost_usd !== null) costs.push(r.cost_usd);
  }
  const durationMedian = median(durations);
  return {
    agent_id: agentId,
    model,
    sample_size: runs.length,
    median_duration_ms: durationMedian === null ? null : Math.round(durationMedian),
    median_cost_usd: median(costs),
  };
}
