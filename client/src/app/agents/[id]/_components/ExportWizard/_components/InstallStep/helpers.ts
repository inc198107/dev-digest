/** Id linking the blocked Install button to its visible reason. */
export const INSTALL_REASON_ID = "ci-wizard-install-reason";

/** Error code of a token that cannot change workflow files (AC-144). */
export const SCOPE_MISSING_CODE = "github_workflow_scope_missing";

/**
 * Link to the Actions secrets page of a repository.
 * @param repo `owner/name`.
 * @returns The GitHub URL.
 */
export function secretsUrl(repo: string): string {
  return `https://github.com/${repo}/settings/secrets/actions`;
}

/**
 * Accepts only web links for the pull request URL the API returned.
 * @param url The URL, possibly null.
 * @returns The URL when it is http(s), otherwise null.
 */
export function safeWebUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}
