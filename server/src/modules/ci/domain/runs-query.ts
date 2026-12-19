import type { CiRunStatus, CiRunsRange, CiRunsStatusFilter, CiVerification } from '@devdigest/shared';
import type { RunsCursor } from './types.js';

/**
 * Query rules of the CI runs list (domain ring): time range, cursor and display status. Pure, no I/O.
 */

const HOUR_MS = 60 * 60 * 1000;
const RANGE_MS: Record<Exclude<CiRunsRange, 'all'>, number> = {
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  '30d': 30 * 24 * HOUR_MS,
};

/** Condition on `ci_runs` that selects one display status. */
export interface CiRunsStatusCondition {
  /** True: `verification` must be `unverified`. False: it must not be. */
  unverified: boolean;
  /** Allowed `status` values, or null for any. */
  statuses: readonly CiRunStatus[] | null;
  /** True: `verification` must be `verified`. */
  requiresVerified: boolean;
}

/**
 * Meaning of each status filter and display status on `ci_runs` (AC-114). One table for the server
 * filter and the client display:
 *
 * | Display    | Condition                                                       |
 * |------------|-----------------------------------------------------------------|
 * | Unverified | `verification = 'unverified'`                                   |
 * | Running    | `verification` is not `'unverified'` and `status = 'running'`   |
 * | Failed     | `verification` is not `'unverified'` and `status = 'failed'`    |
 * | Completed  | `verification = 'verified'` and `status` in succeeded, no_findings |
 */
export const CI_RUNS_STATUS_SEMANTICS: Record<CiRunsStatusFilter, CiRunsStatusCondition> = {
  unverified: { unverified: true, statuses: null, requiresVerified: false },
  running: { unverified: false, statuses: ['running'], requiresVerified: false },
  failed: { unverified: false, statuses: ['failed'], requiresVerified: false },
  completed: { unverified: false, statuses: ['succeeded', 'no_findings'], requiresVerified: true },
};

/**
 * Lower bound of the run start time for a range (AC-160).
 *
 * @param now The request time.
 * @param range The selected range.
 * @returns ISO time `range` before `now`, or null for `all`.
 */
export function rangeStart(now: Date, range: CiRunsRange): string | null {
  if (range === 'all') return null;
  return new Date(now.getTime() - RANGE_MS[range]).toISOString();
}

/**
 * Encodes a keyset cursor (AC-104).
 *
 * @param cursor The position after the last returned row.
 * @returns base64url of the JSON `{ r, i }`.
 */
export function encodeCursor(cursor: RunsCursor): string {
  return Buffer.from(JSON.stringify({ r: cursor.ranAt, i: cursor.githubRunId }), 'utf8').toString('base64url');
}

/** Result of decoding a cursor. */
export interface DecodedCursor {
  cursor: RunsCursor | null;
  /** True when a cursor was given but is malformed. */
  invalid: boolean;
}

/**
 * Decodes a keyset cursor without throwing.
 *
 * @param raw The cursor from the query, if any.
 * @returns `{ cursor: null, invalid: false }` for no cursor; `{ cursor: null, invalid: true }` for a
 * malformed one.
 */
export function decodeCursor(raw: string | undefined): DecodedCursor {
  if (raw === undefined || raw === '') return { cursor: null, invalid: false };
  const bad: DecodedCursor = { cursor: null, invalid: true };
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    return bad;
  }
  if (typeof value !== 'object' || value === null) return bad;
  const { r, i } = value as { r?: unknown; i?: unknown };
  if (!(r === null || (typeof r === 'string' && Number.isFinite(Date.parse(r))))) return bad;
  if (typeof i !== 'number' || !Number.isSafeInteger(i) || i < 1) return bad;
  return { cursor: { ranAt: r, githubRunId: i }, invalid: false };
}

/**
 * Display status of a stored run (AC-114).
 *
 * @param record The `verification` and `status` columns.
 * @returns `unverified` first; otherwise `running`, `failed`, or `completed`.
 */
export function displayStatusOf(record: {
  verification: CiVerification | null;
  status: CiRunStatus;
}): CiRunsStatusFilter {
  if (record.verification === 'unverified') return 'unverified';
  if (record.status === 'running') return 'running';
  if (record.status === 'failed') return 'failed';
  return 'completed';
}
