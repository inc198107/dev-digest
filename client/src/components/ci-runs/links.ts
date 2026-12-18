import { githubPrUrl } from "@/lib/github-urls";

const HOST = "https://github.com";
const WORKFLOW_FILE = ".github/workflows/devdigest-review.yml";

/**
 * Encodes each `/`-separated segment of a path for use in a URL.
 * @param path The path.
 * @returns The encoded path with `/` kept.
 */
function encodeSegments(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/**
 * Link to the repository on GitHub.
 * @param repo `owner/name`.
 * @returns The URL.
 */
export function repoUrl(repo: string): string {
  return `${HOST}/${encodeSegments(repo)}`;
}

/**
 * Link to a pull request on GitHub.
 * @param repo `owner/name`.
 * @param number Pull request number.
 * @returns The URL.
 */
export function prUrl(repo: string, number: number): string {
  return githubPrUrl(encodeSegments(repo), number);
}

/**
 * Link to a commit on GitHub.
 * @param repo `owner/name`.
 * @param sha Commit sha.
 * @returns The URL.
 */
export function commitUrl(repo: string, sha: string): string {
  return `${HOST}/${encodeSegments(repo)}/commit/${encodeURIComponent(sha)}`;
}

/**
 * Link to the installed workflow file on a branch.
 * @param repo `owner/name`.
 * @param branch Branch name.
 * @returns The URL.
 */
export function workflowFileUrl(repo: string, branch: string): string {
  return `${HOST}/${encodeSegments(repo)}/blob/${encodeSegments(branch)}/${WORKFLOW_FILE}`;
}

/**
 * Link to the repository's Actions secrets settings.
 * @param repo `owner/name`.
 * @returns The URL.
 */
export function actionsSecretsUrl(repo: string): string {
  return `${HOST}/${encodeSegments(repo)}/settings/secrets/actions`;
}

/**
 * Accepts only http(s) URLs so a stored value can never become a `javascript:` link.
 * @param url URL from the API, or null.
 * @returns The URL when it is http(s), otherwise null.
 */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}
