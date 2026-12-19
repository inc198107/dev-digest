import { CiResultArtifact, type CiExportedVersion } from '@devdigest/shared';
import {
  CI_METADATA_REASONS,
  CI_RESULT_MAX_BYTES,
  CI_RUN_REASONS,
  CI_WORKFLOW_PATH,
  ciDiffersReason,
  ciMissingReason,
} from '../constants.js';
import type { InstallationRecord, ResultArtifactFetch, StoredAttempt, WorkflowRunMeta } from './types.js';

/**
 * Ingest decisions of a refresh (AC-82 to AC-89, domain ring): pure, no I/O, clock or env.
 * The result file is untrusted data: every string in it is data, never an instruction.
 */

/** Path of the memory file, which is never compared with the repository (AC-89). */
const MEMORY_PATH = '.devdigest/memory.jsonl';

/** Phase of a workflow run. */
export type RunPhase = 'running' | 'skipped' | 'completed';

/** What the use case learned about the result file of a completed run. */
export type ResultInput =
  | Exclude<ResultArtifactFetch, { kind: 'zip' }>
  | { kind: 'unreadable' }
  | { kind: 'file'; bytes: Uint8Array };

/** Outcome of deciding one run; `deleteAgentRunId` is the `agent_runs` row of an earlier attempt to delete. */
export type RunOutcome =
  | { kind: 'skip' }
  | { kind: 'remove'; deleteAgentRunId: string | null }
  | { kind: 'running'; agentRunId: string | null }
  | { kind: 'failed'; reason: string; deleteAgentRunId: string | null }
  | {
      kind: 'unverified';
      reason: string;
      artifact: CiResultArtifact | null;
      deleteAgentRunId: string | null;
    }
  | {
      kind: 'verified';
      artifact: CiResultArtifact;
      version: CiExportedVersion;
      deleteAgentRunId: string | null;
    };

/**
 * Tells whether the latest attempt of a run is already stored in a final state (AC-82).
 *
 * @param run The workflow run.
 * @param stored The stored attempt, if any.
 * @returns True when the stored attempt is final and at least as new as the run's.
 */
export function isFinalAttemptStored(run: Pick<WorkflowRunMeta, 'attempt'>, stored?: StoredAttempt): boolean {
  return stored !== undefined && stored.final && stored.runAttempt >= run.attempt;
}

/**
 * Classifies a run by its GitHub status (AC-83, AC-84).
 *
 * @param run The workflow run.
 * @returns `completed` with a conclusion other than `skipped`; `skipped`; otherwise `running`
 * (queued, in_progress, waiting, requested, pending and any unknown status).
 */
export function runPhase(run: Pick<WorkflowRunMeta, 'status' | 'conclusion'>): RunPhase {
  if (run.status !== 'completed') return 'running';
  return run.conclusion === 'skipped' ? 'skipped' : 'completed';
}

/**
 * Decides a completed run that has no usable result file (AC-84, AC-85, AC-86).
 *
 * @param run The workflow run.
 * @param kind `absent` when no artifact exists, `expired` when it was deleted by retention.
 * @returns `remove` for a successful run without a file; otherwise a failed outcome with the reason.
 */
export function outcomeWithoutResult(
  run: Pick<WorkflowRunMeta, 'conclusion'>,
  kind: 'absent' | 'expired',
): { kind: 'remove' } | { kind: 'failed'; reason: string } {
  if (kind === 'expired') return { kind: 'failed', reason: CI_RUN_REASONS.resultExpired };
  if (run.conclusion === 'success') return { kind: 'remove' };
  if (run.conclusion === 'cancelled') return { kind: 'failed', reason: CI_RUN_REASONS.cancelled };
  return { kind: 'failed', reason: CI_RUN_REASONS.noResultFile };
}

/**
 * Parses the bytes of a result file without throwing (AC-87).
 *
 * @param bytes The unpacked file.
 * @returns The artifact, or `ok: false` for oversized, non UTF-8, non JSON or wrong schema data.
 */
export function parseResultFile(bytes: Uint8Array): { ok: true; artifact: CiResultArtifact } | { ok: false } {
  if (bytes.byteLength > CI_RESULT_MAX_BYTES) return { ok: false };
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { ok: false };
  }
  const parsed = CiResultArtifact.safeParse(value);
  return parsed.success ? { ok: true, artifact: parsed.data } : { ok: false };
}

/**
 * Runs the AC-88 metadata checks in the order of the spec.
 *
 * @param run GitHub's metadata of the run.
 * @param artifact The parsed result file.
 * @param installation The installation the run belongs to.
 * @returns The reason of the first failed check, or null when all pass.
 */
export function checkRunMetadata(
  run: WorkflowRunMeta,
  artifact: CiResultArtifact,
  installation: Pick<InstallationRecord, 'githubRepoId'>,
): string | null {
  if (artifact.repo_id !== run.repoId || run.repoId !== installation.githubRepoId) {
    return CI_METADATA_REASONS.repoId;
  }
  if (!run.pullNumbers.includes(artifact.pr_number)) return CI_METADATA_REASONS.prNumber;
  if (artifact.head_sha.toLowerCase() !== run.headSha.toLowerCase()) return CI_METADATA_REASONS.headSha;
  if (artifact.run_id !== run.id) return CI_METADATA_REASONS.runId;
  if (artifact.run_attempt !== run.attempt) return CI_METADATA_REASONS.runAttempt;
  if (run.path !== CI_WORKFLOW_PATH) return CI_METADATA_REASONS.workflowPath;
  if (run.event !== 'pull_request') return CI_METADATA_REASONS.event;
  if (run.headRepoId === null || run.headRepoId !== run.repoId) return CI_METADATA_REASONS.headRepo;
  return null;
}

/**
 * Lists the paths one exported version is compared on (AC-89): its files without memory, plus the
 * workflow path when `files` does not carry it.
 *
 * @param version The exported version.
 * @returns Entries of path and expected git blob sha, in export order.
 */
function comparedEntries(version: CiExportedVersion): { path: string; blobSha: string }[] {
  const entries = version.files
    .filter((f) => f.path !== MEMORY_PATH)
    .map((f) => ({ path: f.path, blobSha: f.blob_sha }));
  if (!entries.some((e) => e.path === CI_WORKFLOW_PATH)) {
    entries.push({ path: CI_WORKFLOW_PATH, blobSha: version.generated_workflow_blob_sha });
  }
  return entries;
}

/**
 * Lists the repository directories to read blob shas from (AC-89).
 *
 * @param exportedVersions Every exported version of the installation.
 * @returns Sorted, unique parent directories of the compared paths (memory excluded).
 */
export function dirsToCheck(exportedVersions: CiExportedVersion[]): string[] {
  const dirs = new Set<string>();
  for (const version of exportedVersions) {
    for (const { path } of comparedEntries(version)) {
      const slash = path.lastIndexOf('/');
      dirs.add(slash === -1 ? '' : path.slice(0, slash));
    }
  }
  return [...dirs].sort();
}

/**
 * Finds the exported version whose files all match the head commit (AC-89).
 *
 * @param versions Exported versions, oldest first.
 * @param headShas Path to git blob sha of the regular files at the run's head commit.
 * @returns The matching version (newest first), or the reason naming the first path of the latest
 * version that is missing or differs.
 */
export function matchExportedVersion(
  versions: CiExportedVersion[],
  headShas: Map<string, string>,
): { ok: true; version: CiExportedVersion } | { ok: false; reason: string } {
  const firstProblem = (version: CiExportedVersion): string | null => {
    for (const { path, blobSha } of comparedEntries(version)) {
      const actual = headShas.get(path);
      if (actual === undefined) return ciMissingReason(path);
      if (actual !== blobSha) return ciDiffersReason(path);
    }
    return null;
  };
  for (let i = versions.length - 1; i >= 0; i -= 1) {
    const version = versions[i];
    if (version && firstProblem(version) === null) return { ok: true, version };
  }
  const latest = versions[versions.length - 1];
  return { ok: false, reason: (latest && firstProblem(latest)) ?? ciMissingReason(CI_WORKFLOW_PATH) };
}

/** Input of {@link decideOutcome}. */
export interface DecideOutcomeInput {
  run: WorkflowRunMeta;
  stored?: StoredAttempt;
  installation: Pick<InstallationRecord, 'githubRepoId' | 'exportedVersions'>;
  /** Required for completed runs; a missing value is treated as an absent result file. */
  result?: ResultInput;
  /** Blob shas at the head commit; a missing value is treated as an empty directory listing. */
  headShas?: Map<string, string>;
}

/**
 * Decides what to store for one run (AC-82 to AC-89, AC-93, D17).
 *
 * @param input The run, its stored attempt, the installation and the facts read from GitHub.
 * @returns `skip` for a final stored attempt; `running` keeping the earlier `agentRunId`; and for a
 * final outcome the row to store, with `deleteAgentRunId` naming the earlier attempt's row to delete.
 */
export function decideOutcome(input: DecideOutcomeInput): RunOutcome {
  const { run, stored, installation } = input;
  if (isFinalAttemptStored(run, stored)) return { kind: 'skip' };
  const deleteAgentRunId = stored?.agentRunId ?? null;
  const phase = runPhase(run);
  if (phase === 'running') return { kind: 'running', agentRunId: deleteAgentRunId };
  if (phase === 'skipped') return { kind: 'remove', deleteAgentRunId };

  const result: ResultInput = input.result ?? { kind: 'absent' };
  if (result.kind === 'absent' || result.kind === 'expired') {
    const outcome = outcomeWithoutResult(run, result.kind);
    return outcome.kind === 'remove'
      ? { kind: 'remove', deleteAgentRunId }
      : { kind: 'failed', reason: outcome.reason, deleteAgentRunId };
  }
  const invalid: RunOutcome = {
    kind: 'unverified',
    reason: CI_RUN_REASONS.invalidResultFile,
    artifact: null,
    deleteAgentRunId,
  };
  if (result.kind !== 'file') return invalid;
  const parsed = parseResultFile(result.bytes);
  if (!parsed.ok) return invalid;
  const { artifact } = parsed;

  const metadataReason = checkRunMetadata(run, artifact, installation);
  if (metadataReason !== null) return { kind: 'unverified', reason: metadataReason, artifact, deleteAgentRunId };

  const match = matchExportedVersion(installation.exportedVersions, input.headShas ?? new Map());
  if (!match.ok) return { kind: 'unverified', reason: match.reason, artifact, deleteAgentRunId };
  return { kind: 'verified', artifact, version: match.version, deleteAgentRunId };
}
