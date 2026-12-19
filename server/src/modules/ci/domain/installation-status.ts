import type { CiInstallationStatus } from '@devdigest/shared';

/**
 * Installation status rule of a refresh (AC-79, domain ring): pure, no I/O.
 */

/** Facts a refresh gathers about one installation. */
export interface InstallationStatusInput {
  /** The status stored before this refresh. */
  previous: CiInstallationStatus;
  /** True when the workflow file exists on the default branch. */
  workflowOnDefault: boolean;
  /** True when the installation pull request is still open. */
  prOpen: boolean;
}

/**
 * Computes the next installation status (AC-79).
 *
 * @param input The previous status and the two GitHub facts.
 * @returns `active` when the workflow is on the default branch; otherwise `pending` while the PR is
 * open; otherwise `removed` if the installation was `active` before; otherwise `closed`.
 */
export function nextInstallationStatus(input: InstallationStatusInput): CiInstallationStatus {
  if (input.workflowOnDefault) return 'active';
  if (input.prOpen) return 'pending';
  if (input.previous === 'active') return 'removed';
  return 'closed';
}
