import type { CiExportedVersion } from '@devdigest/shared';
import { CI_WORKFLOW_PATH } from '../constants.js';

/**
 * Freshness of an installation (domain ring, pure; AC-129).
 */

/** Path prefix of the exported skills. */
const SKILLS_PREFIX = '.devdigest/skills/';

/** Path prefix of the exported runner. */
const RUNNER_PREFIX = '.devdigest/runner/';

/**
 * Lists the files that count for freshness: the manifest, skills and runner. The memory file and
 * the workflow never count; the workflow is compared through its generated blob SHA.
 *
 * @param version An exported version.
 * @returns `path\0blobSha` entries sorted by path.
 */
function relevantFiles(version: CiExportedVersion): string[] {
  return version.files
    .filter(
      (f) =>
        f.path !== CI_WORKFLOW_PATH &&
        (f.path === version.manifest_path || f.path.startsWith(SKILLS_PREFIX) || f.path.startsWith(RUNNER_PREFIX)),
    )
    .map((f) => `${f.path}\0${f.blob_sha}`)
    .sort();
}

/**
 * Tells whether the latest export still matches what would be generated now.
 *
 * @param latest The latest exported version of the installation.
 * @param current The version built now for the options of `latest` (same `post_as` and `triggers`).
 * @returns True when the manifest, skills, runner and generated workflow all match.
 */
export function isUpToDate(latest: CiExportedVersion, current: CiExportedVersion): boolean {
  if (latest.manifest_path !== current.manifest_path) return false;
  if (latest.generated_workflow_blob_sha !== current.generated_workflow_blob_sha) return false;
  const a = relevantFiles(latest);
  const b = relevantFiles(current);
  return a.length === b.length && a.every((entry, i) => entry === b[i]);
}
