/** A parsed `owner/name` repository reference. */
export interface RepoRef {
  readonly owner: string;
  readonly name: string;
  /** `owner/name` as the caller wrote it. */
  readonly fullName: string;
}

/** Same shape as the shared `RepoFullName` contract: two segments of letters, digits, `_`, `.`, `-`. */
const REPO_FULL_NAME = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

/**
 * Parses `owner/name`.
 * @param input Raw value from the model.
 * @returns the reference, or null when it does not look like `owner/name`
 */
export function parseRepoRef(input: string): RepoRef | null {
  const value = input.trim();
  if (value.length > 200) return null;
  const match = REPO_FULL_NAME.exec(value);
  if (!match) return null;
  return { owner: match[1] as string, name: match[2] as string, fullName: value };
}

/**
 * Compares two repo full names the way GitHub does: case-insensitively (A10).
 * @param a First full name.
 * @param b Second full name.
 * @returns true when they name the same repo
 */
export function sameRepoName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
