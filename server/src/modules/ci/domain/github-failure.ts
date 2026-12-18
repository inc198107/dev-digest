/**
 * Reasons the GitHub adapter attaches to its errors as `details.reason` (domain ring).
 * Use cases read them through {@link githubFailureOf}.
 */
export const CI_GITHUB_REASONS = [
  'github_token_missing',
  'repo_not_found',
  'not_found',
  'forbidden',
  'rate_limited',
  'unavailable',
  'github_workflow_scope_missing',
] as const;

/** One of the GitHub failure reasons. */
export type CiGitHubReason = (typeof CI_GITHUB_REASONS)[number];

/** A classified GitHub failure. */
export interface CiGitHubFailure {
  reason: CiGitHubReason;
  /** ISO time when a rate-limited call may be retried, otherwise null. */
  retryAt: string | null;
  message: string;
}

/**
 * Classifies an error thrown by the GitHub adapter.
 *
 * @param err Any thrown value.
 * @returns The failure, or null when the value carries no known `details.reason`.
 */
export function githubFailureOf(err: unknown): CiGitHubFailure | null {
  if (typeof err !== 'object' || err === null) return null;
  const details = (err as { details?: unknown }).details;
  if (typeof details !== 'object' || details === null) return null;
  const { reason, retry_at: retryAt } = details as { reason?: unknown; retry_at?: unknown };
  if (typeof reason !== 'string') return null;
  if (!(CI_GITHUB_REASONS as readonly string[]).includes(reason)) return null;
  const message = (err as { message?: unknown }).message;
  return {
    reason: reason as CiGitHubReason,
    retryAt: typeof retryAt === 'string' ? retryAt : null,
    message: typeof message === 'string' ? message : '',
  };
}
