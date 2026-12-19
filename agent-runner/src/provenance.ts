import { RunnerError } from './errors.js';
import type { ArtifactProvenance } from './artifact.js';
import type { CiEnv, PullRequestEventPayload } from './context.js';

/** Strictly positive decimal integer, no sign, no leading zero, no whitespace. */
const POSITIVE_INTEGER = /^[1-9]\d*$/;

/** Exactly 40 hexadecimal characters (a full git sha). */
const FULL_SHA = /^[0-9a-fA-F]{40}$/;

/**
 * Parse one CI environment variable as a strictly positive safe integer.
 *
 * @param env - the CI environment.
 * @param name - variable name; it (never its value) appears in the error.
 * @returns the parsed integer.
 * @throws RunnerError when the variable is missing, zero, non-numeric or unsafe.
 */
function readPositiveInt(env: CiEnv, name: string): number {
  const raw = env[name];
  if (raw === undefined || raw === '') {
    throw new RunnerError(`${name} is required to record where this run happened but is not set`);
  }
  if (!POSITIVE_INTEGER.test(raw)) {
    throw new RunnerError(`${name} must be a positive integer`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new RunnerError(`${name} must be a positive integer within the safe range`);
  }
  return value;
}

/**
 * Resolve where this run happened from the CI environment and the event payload.
 * Error messages name the offending variable or field but never echo its value.
 *
 * @param env - the CI environment (`GITHUB_REPOSITORY_ID`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`).
 * @param event - the parsed `pull_request` event payload, or null when unreadable.
 * @returns the validated provenance for `CiResultArtifact` v2.
 * @throws RunnerError when any input is missing or malformed.
 */
export function resolveProvenance(env: CiEnv, event: PullRequestEventPayload | null): ArtifactProvenance {
  const repoId = readPositiveInt(env, 'GITHUB_REPOSITORY_ID');
  const runId = readPositiveInt(env, 'GITHUB_RUN_ID');
  const runAttempt = readPositiveInt(env, 'GITHUB_RUN_ATTEMPT');

  const headSha = event?.pull_request?.head?.sha;
  if (typeof headSha !== 'string' || headSha === '') {
    throw new RunnerError('pull_request.head.sha is missing from the event payload (GITHUB_EVENT_PATH)');
  }
  if (!FULL_SHA.test(headSha)) {
    throw new RunnerError('pull_request.head.sha in the event payload must be a 40-character hex sha');
  }

  return { repoId, headSha, runId, runAttempt };
}
