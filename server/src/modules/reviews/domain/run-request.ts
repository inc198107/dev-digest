import type { RunRequest } from '@devdigest/shared';

/**
 * Review start request rules (domain ring, SPEC-06 AC-2, AC-4, AC-7, AC-9, AC-12, AC-14).
 * Pure: no I/O, no clock. The use case turns `invalid` into a 400 `invalid_run_request`.
 */

/** Most agents one request may run (AC-9; the shared schema caps `agentIds` at the same number). */
export const MAX_AGENTS_PER_RUN = 8;

/** Most agents of one request that run at the same time (AC-18). */
export const MAX_PARALLEL_AGENTS = 4;

/** Why a request body is not a valid combination of fields. */
export type InvalidRunRequestReason = 'none_or_many' | 'retry_without_list';

/** The one shape a valid request body resolves to. */
export type ClassifiedRunRequest =
  | { kind: 'single'; agentId: string }
  | { kind: 'list'; agentIds: string[]; retryOf: string | null }
  | { kind: 'all' }
  | { kind: 'invalid'; reason: InvalidRunRequestReason };

/**
 * Decides which of `agentId`, `agentIds` and `all: true` a body sets. A field counts as set when
 * `agentId` or `agentIds` is not `undefined`, or `all === true` (`all: false` is not set, AC-7).
 * `retryOf` is allowed only together with `agentIds` (AC-12).
 *
 * @param body The parsed request body.
 * @returns The resolved shape, or `invalid` with the reason.
 */
export function classifyRunRequest(body: RunRequest): ClassifiedRunRequest {
  const hasAgentId = body.agentId !== undefined;
  const hasAgentIds = body.agentIds !== undefined;
  const hasAll = body.all === true;
  const set = Number(hasAgentId) + Number(hasAgentIds) + Number(hasAll);
  if (set !== 1) return { kind: 'invalid', reason: 'none_or_many' };
  if (body.retryOf !== undefined && !hasAgentIds) {
    return { kind: 'invalid', reason: 'retry_without_list' };
  }
  if (body.agentId !== undefined) return { kind: 'single', agentId: body.agentId };
  if (body.agentIds !== undefined) {
    return { kind: 'list', agentIds: body.agentIds, retryOf: body.retryOf ?? null };
  }
  return { kind: 'all' };
}

/**
 * Whether a request needs a `multi_agent_runs` parent row (AC-2, AC-4, AC-14).
 *
 * @param count Number of agents the request runs.
 * @param retryOf Id of the multi-agent run being retried, or null.
 * @returns True for two or more agents, or for any retry (also a single agent).
 */
export function needsMultiAgentRun(count: number, retryOf: string | null): boolean {
  return count >= 2 || retryOf !== null;
}

/**
 * Whether an agent count is over the cap (AC-9).
 *
 * @param count Number of agents the request resolves to.
 * @returns True when `count` is above `MAX_AGENTS_PER_RUN`.
 */
export function exceedsAgentCap(count: number): boolean {
  return count > MAX_AGENTS_PER_RUN;
}
