import type { AgentRunEstimate } from "@devdigest/shared";

/** Most agents one multi-agent run may start (mirrors the server limit). */
export const MAX_AGENTS_PER_RUN = 8;

/** Most agents of one run executed at the same time. */
export const MAX_PARALLEL_AGENTS = 4;

/** Total estimate of a selection of agents. */
export interface TotalEstimate {
  /** Estimated wall-clock seconds, or null when no selected agent has a duration estimate. */
  seconds: number | null;
  /** Sum of the known cost medians in USD, or null when none is known. */
  costUsd: number | null;
  /** Number of selected agents without an estimate. */
  withoutEstimate: number;
}

/**
 * Format a duration in milliseconds as seconds with one decimal.
 * @param ms - duration in milliseconds
 * @returns for example `"6.2"`
 */
export function formatSeconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/**
 * Whether an estimate carries data: it exists and was computed from at least one run.
 * @param e - the estimate of one agent, if the API returned one
 */
export function hasEstimate(e: AgentRunEstimate | undefined): e is AgentRunEstimate {
  return e !== undefined && e.sample_size > 0;
}

/**
 * Total estimate of the selected agents (SPEC-06 AC-81, AC-82).
 * Agents without an estimate are left out of the duration, the cost and the round count.
 * The duration is the largest median times `ceil(N / MAX_PARALLEL_AGENTS)` rounds, where
 * N counts only the agents with an estimate. A null cost median does not enter the sum.
 * @param selected - one entry per selected agent, `undefined` when it has no estimate row
 * @returns seconds and cost (null when unknown) and the number of agents without an estimate
 */
export function totalEstimate(selected: (AgentRunEstimate | undefined)[]): TotalEstimate {
  const withData = selected.filter(hasEstimate);
  const withoutEstimate = selected.length - withData.length;
  const durations = withData.map((e) => e.median_duration_ms).filter((d): d is number => d !== null);
  const costs = withData.map((e) => e.median_cost_usd).filter((c): c is number => c !== null);
  const rounds = Math.ceil(withData.length / MAX_PARALLEL_AGENTS);
  const seconds = durations.length > 0 ? (Math.max(...durations) * rounds) / 1000 : null;
  const costUsd = costs.length > 0 ? costs.reduce((sum, c) => sum + c, 0) : null;
  return { seconds, costUsd, withoutEstimate };
}
