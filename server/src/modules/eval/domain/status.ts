import type { EvalCaseResultStatus, EvalRunStatus } from '@devdigest/shared';

/**
 * Final status of a run whose last case finished (SPEC-05 AC-77, AC-78).
 *
 * @param results - Case results of the run.
 * @returns `done` when at least one case was scored, otherwise `failed`.
 */
export function finalStatus(results: { status: EvalCaseResultStatus }[]): 'done' | 'failed' {
  return results.some((r) => r.status !== 'error') ? 'done' : 'failed';
}

/**
 * Whether a run status is final.
 *
 * @param status - Run status.
 * @returns False only for `running`.
 */
export function isTerminalRunStatus(status: EvalRunStatus): boolean {
  return status !== 'running';
}
