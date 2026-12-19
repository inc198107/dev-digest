/**
 * Safety rule for the `owner/name` of an export target (domain ring, pure).
 * The shared `CiRepoName` contract is frozen and accepts dot-only segments; this rule closes the gap.
 */

/**
 * Tells whether a repository name has a `.` or `..` segment. Such a name would be normalized
 * out of its `/repos/{owner}/{repo}` slot when it is placed into a GitHub API path.
 *
 * @param repo The `owner/name` text.
 * @returns True when any segment is `.` or `..`.
 */
export function hasDotSegment(repo: string): boolean {
  return repo.split('/').some((segment) => segment === '.' || segment === '..');
}
