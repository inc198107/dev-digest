import type { MultiAgentColumnStatus, MultiAgentRunStatus } from '@devdigest/shared';

/**
 * Status and totals of a multi-agent run (domain ring, SPEC-06 AC-31, AC-33 to AC-36).
 * Pure: times arrive as `Date` values, nothing reads the clock.
 */

/** The slice of a column the totals need. */
export interface ColumnTotalsInput {
  status: MultiAgentColumnStatus;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
}

/**
 * Maps a stored agent-run status to a column status (AC-31).
 * A `running` run that still waits for a slot is `queued`.
 *
 * @param dbStatus The `agent_runs.status` value.
 * @param queued True while the run waits for a free slot.
 * @returns The column status.
 * @throws Error for a value that is not a known status (plain Error, never a ZodError).
 */
export function columnStatus(dbStatus: string | null, queued: boolean): MultiAgentColumnStatus {
  switch (dbStatus) {
    case 'running':
      return queued ? 'queued' : 'running';
    case 'done':
    case 'failed':
    case 'cancelled':
      return dbStatus;
    default:
      throw new Error(`Unknown agent run status: ${String(dbStatus)}`);
  }
}

/**
 * Derives the status of a multi-agent run from its columns (AC-33).
 * `running` while any is queued or running; `done` when all are done; `partial` when some are
 * done and some are not; otherwise `failed` (also for no columns and for all cancelled).
 *
 * @param statuses Column statuses of the run.
 * @returns The multi-agent run status.
 */
export function multiAgentRunStatus(statuses: readonly MultiAgentColumnStatus[]): MultiAgentRunStatus {
  if (statuses.some((s) => s === 'queued' || s === 'running')) return 'running';
  if (statuses.length === 0) return 'failed';
  const done = statuses.filter((s) => s === 'done').length;
  if (done === statuses.length) return 'done';
  return done > 0 ? 'partial' : 'failed';
}

/**
 * Wall-clock time of a multi-agent run (AC-34).
 *
 * @param ranAt When the run started.
 * @param completedAt When the last agent run finished, or null while it has not.
 * @returns Whole milliseconds, or null while `completedAt` is null.
 */
export function wallClockMs(ranAt: Date, completedAt: Date | null): number | null {
  if (completedAt === null) return null;
  return Math.round(completedAt.getTime() - ranAt.getTime());
}

/**
 * Total tokens (in plus out) over all columns; a missing value counts as 0 (AC-35).
 *
 * @param cols The run's columns.
 * @returns The token sum.
 */
export function totalTokens(cols: readonly ColumnTotalsInput[]): number {
  let sum = 0;
  for (const c of cols) sum += (c.tokens_in ?? 0) + (c.tokens_out ?? 0);
  return sum;
}

/**
 * Total cost over done columns with a known cost (AC-36).
 *
 * @param cols The run's columns.
 * @returns The USD sum, or null when no done column has a cost.
 */
export function totalCostUsd(cols: readonly ColumnTotalsInput[]): number | null {
  let sum = 0;
  let known = false;
  for (const c of cols) {
    if (c.status === 'done' && c.cost_usd !== null) {
      sum += c.cost_usd;
      known = true;
    }
  }
  return known ? sum : null;
}
