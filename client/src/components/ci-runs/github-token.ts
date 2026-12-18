/** Where the user adds a GitHub token. */
export const API_KEYS_HREF = "/settings/api-keys";

/** Machine reason of the 422 answer when no GitHub token is configured. */
const TOKEN_MISSING_REASON = "github_token_missing";

/**
 * True when a refresh failed because no GitHub token is configured (HTTP 422 `github_token_missing`).
 * @param err The refresh error.
 * @returns Whether to show the token link instead of a generic error.
 */
export function isTokenMissing(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const e = err as Error & { status?: number; code?: string; details?: unknown };
  if (e.status !== 422) return false;
  const reason = (e.details as { reason?: unknown } | null | undefined)?.reason;
  return e.code === TOKEN_MISSING_REASON || reason === TOKEN_MISSING_REASON;
}
