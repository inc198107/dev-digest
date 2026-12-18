import { describe, expect, it } from 'vitest';
import type { CiExportedVersion, CiResultArtifact } from '@devdigest/shared';
import { CI_RUN_REASONS, CI_WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import {
  checkRunMetadata,
  decideOutcome,
  dirsToCheck,
  isFinalAttemptStored,
  matchExportedVersion,
  outcomeWithoutResult,
  parseResultFile,
  runPhase,
} from '../src/modules/ci/domain/ingest.js';
import type { StoredAttempt, WorkflowRunMeta } from '../src/modules/ci/domain/types.js';

const SHA = 'a'.repeat(40);

const run = (over: Partial<WorkflowRunMeta> = {}): WorkflowRunMeta => ({
  id: 900,
  attempt: 1,
  status: 'completed',
  conclusion: 'success',
  event: 'pull_request',
  path: CI_WORKFLOW_PATH,
  headSha: SHA,
  headRepoId: 11,
  repoId: 11,
  pullNumbers: [5],
  displayTitle: 'Fix it',
  htmlUrl: 'https://github.com/o/r/actions/runs/900',
  startedAt: '2026-12-18T10:00:00.000Z',
  createdAt: '2026-12-18T09:59:00.000Z',
  ...over,
});

const artifact = (over: Partial<CiResultArtifact> = {}): CiResultArtifact => ({
  schema_version: 2,
  findings_count: 1,
  critical: 0,
  warning: 1,
  suggestion: 0,
  cost_usd: 0.01,
  duration_ms: 1000,
  agent: 'Reviewer',
  version: '1.0.0',
  pr_number: 5,
  repo: 'o/r',
  repo_id: 11,
  head_sha: SHA,
  run_id: 900,
  run_attempt: 1,
  verdict: 'COMMENT',
  blockers: 0,
  gate_triggered: false,
  ci_fail_on: 'never',
  provider: 'openrouter',
  model: 'm',
  agent_version: 2,
  skill_versions: { s: 1 },
  tokens_in: 10,
  tokens_out: 5,
  score: 90,
  grounding: '1/1',
  ...over,
} as CiResultArtifact);

const version = (over: Partial<CiExportedVersion> = {}): CiExportedVersion => ({
  exported_at: '2026-12-18T00:00:00.000Z',
  agent_version: 2,
  workflow_version: 1,
  post_as: 'github_review',
  triggers: ['opened'],
  runner_digest: 'digest',
  generated_workflow_blob_sha: 'w1',
  manifest_path: '.devdigest/agents/a.yaml',
  files: [
    { path: '.devdigest/agents/a.yaml', blob_sha: 'm1' },
    { path: '.devdigest/memory.jsonl', blob_sha: 'mem' },
    { path: '.devdigest/runner/index.js', blob_sha: 'r1' },
    { path: CI_WORKFLOW_PATH, blob_sha: 'w1' },
  ],
  ...over,
});

const headShas = (over: Record<string, string> = {}) =>
  new Map<string, string>(
    Object.entries({
      '.devdigest/agents/a.yaml': 'm1',
      '.devdigest/runner/index.js': 'r1',
      [CI_WORKFLOW_PATH]: 'w1',
      ...over,
    }),
  );

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const installation = { githubRepoId: 11, exportedVersions: [version()] };
const stored = (over: Partial<StoredAttempt> = {}): StoredAttempt => ({
  githubRunId: 900,
  runAttempt: 1,
  status: 'succeeded',
  verification: 'verified',
  agentRunId: 'ar-1',
  final: true,
  ...over,
});

describe('ingest decisions', () => {
  /** AC-82: a stored final attempt at least as new as the run is skipped; older or open ones are not. */
  it('AC-82 skips only a final stored attempt that is not older', () => {
    /** A final stored attempt that is not older than the run is skipped. */
    expect(isFinalAttemptStored(run(), stored())).toBe(true);
    /** A run with a newer attempt than the stored one is not skipped. */
    expect(isFinalAttemptStored(run({ attempt: 2 }), stored())).toBe(false);
    /** A stored attempt that is not final is not skipped. */
    expect(isFinalAttemptStored(run(), stored({ final: false }))).toBe(false);
    /** A run without a stored attempt is not skipped. */
    expect(isFinalAttemptStored(run(), undefined)).toBe(false);
    /** Deciding on a skippable run yields the skip outcome. */
    expect(decideOutcome({ run: run(), stored: stored(), installation })).toEqual({ kind: 'skip' });
  });

  /** AC-83: every non-completed status is Running. */
  it('AC-83 lists queued and in-progress runs as running', () => {
    for (const status of ['queued', 'in_progress', 'waiting', 'requested', 'pending']) {
      /** Every non-completed status is the running phase. */
      expect(runPhase({ status, conclusion: null })).toBe('running');
    }
    /** A queued run decides as running with no earlier agent run. */
    expect(decideOutcome({ run: run({ status: 'queued', conclusion: null }), installation })).toEqual({
      kind: 'running',
      agentRunId: null,
    });
  });

  /** AC-84: a skipped run, or a successful one without a file, is removed. */
  it('AC-84 removes skipped runs and successful runs without a file', () => {
    /** A skipped conclusion is the skipped phase. */
    expect(runPhase({ status: 'completed', conclusion: 'skipped' })).toBe('skipped');
    /** A successful run without a result file is removed. */
    expect(outcomeWithoutResult(run(), 'absent')).toEqual({ kind: 'remove' });
    /** A skipped run is removed with no agent run to delete. */
    expect(decideOutcome({ run: run({ conclusion: 'skipped' }), installation })).toEqual({
      kind: 'remove',
      deleteAgentRunId: null,
    });
  });

  /** AC-85: cancelled and other conclusions without a file fail with their reasons. */
  it('AC-85 fails runs without a file with the spec reasons', () => {
    /** A cancelled run without a file fails with the cancelled reason. */
    expect(outcomeWithoutResult(run({ conclusion: 'cancelled' }), 'absent')).toEqual({
      kind: 'failed',
      reason: CI_RUN_REASONS.cancelled,
    });
    /** Another failed conclusion without a file fails with the no-result-file reason. */
    expect(outcomeWithoutResult(run({ conclusion: 'failure' }), 'absent')).toEqual({
      kind: 'failed',
      reason: CI_RUN_REASONS.noResultFile,
    });
  });

  /** AC-86: an expired file fails the run whatever its conclusion. */
  it('AC-86 fails an expired result file', () => {
    /** An expired result file fails the run with the expiry reason. */
    expect(outcomeWithoutResult(run(), 'expired')).toEqual({
      kind: 'failed',
      reason: 'Result file expired (kept 30 days)',
    });
  });

  /** AC-87: oversized, non-UTF-8, non-JSON and wrong-schema files are invalid; a good one parses. */
  it('AC-87 rejects unreadable result files and accepts a valid one', () => {
    /** A valid result file parses. */
    expect(parseResultFile(bytes(artifact())).ok).toBe(true);
    /** A non-UTF-8 file is rejected. */
    expect(parseResultFile(new Uint8Array([0xff, 0xfe, 0x00])).ok).toBe(false);
    /** A non-JSON file is rejected. */
    expect(parseResultFile(new TextEncoder().encode('nope')).ok).toBe(false);
    /** A file with the wrong schema version is rejected. */
    expect(parseResultFile(bytes({ schema_version: 1 })).ok).toBe(false);
    /** An oversized file is rejected. */
    expect(parseResultFile(new Uint8Array(256 * 1024 + 1)).ok).toBe(false);
    const out = decideOutcome({ run: run(), installation, result: { kind: 'unreadable' } });
    /** An unreadable file makes the run unverified with the invalid-file reason and no artifact. */
    expect(out).toMatchObject({ kind: 'unverified', reason: 'Invalid result file', artifact: null });
    const big = decideOutcome({ run: run(), installation, result: { kind: 'too_large' } });
    /** A too-large file makes the run unverified with the invalid-file reason. */
    expect(big).toMatchObject({ kind: 'unverified', reason: 'Invalid result file' });
  });

  /** AC-88: the first failing metadata check names the reason, in spec order. */
  it('AC-88 reports the first failed metadata check in order', () => {
    const inst = { githubRepoId: 11 };
    /** A matching run and artifact have no metadata problem. */
    expect(checkRunMetadata(run(), artifact(), inst)).toBeNull();
    /** A repository id that differs in the artifact is reported. */
    expect(checkRunMetadata(run(), artifact({ repo_id: 12 }), inst)).toMatch(/Repository id/);
    /** A repository id that differs in the installation is reported. */
    expect(checkRunMetadata(run(), artifact(), { githubRepoId: 12 })).toMatch(/Repository id/);
    /** A pull request number mismatch is reported. */
    expect(checkRunMetadata(run(), artifact({ pr_number: 6 }), inst)).toMatch(/Pull request number/);
    /** A head commit mismatch is reported with its exact reason. */
    expect(checkRunMetadata(run(), artifact({ head_sha: 'b'.repeat(40) }), inst)).toBe(
      'Head commit does not match the run',
    );
    /** A run id mismatch is reported. */
    expect(checkRunMetadata(run(), artifact({ run_id: 1 }), inst)).toMatch(/Run id/);
    /** A run attempt mismatch is reported. */
    expect(checkRunMetadata(run({ attempt: 2 }), artifact(), inst)).toMatch(/Run attempt/);
    /** A workflow path mismatch is reported. */
    expect(checkRunMetadata(run({ path: '.github/workflows/x.yml' }), artifact(), inst)).toMatch(/Workflow path/);
    /** A non-pull-request event is reported. */
    expect(checkRunMetadata(run({ event: 'push' }), artifact(), inst)).toMatch(/event/);
    /** A head repository that differs from the base is reported. */
    expect(checkRunMetadata(run({ headRepoId: 99 }), artifact(), inst)).toMatch(/Head repository/);
    /** A missing head repository is reported. */
    expect(checkRunMetadata(run({ headRepoId: null }), artifact(), inst)).toMatch(/Head repository/);
    /** When several checks fail the run attempt is reported before the event. */
    expect(checkRunMetadata(run({ event: 'push', attempt: 2 }), artifact(), inst)).toMatch(/Run attempt/);
  });

  /** AC-89: the directories to read are the parents of compared paths, memory excluded. */
  it('AC-89 lists parent directories without the memory file', () => {
    const onlyMemory = version({ files: [{ path: '.devdigest/memory.jsonl', blob_sha: 'x' }] });
    /** Parent directories of compared files are listed without the memory directory. */
    expect(dirsToCheck([version()])).toEqual(['.devdigest/agents', '.devdigest/runner', '.github/workflows']);
    /** A version with only the memory file leaves just the workflow directory. */
    expect(dirsToCheck([onlyMemory])).toEqual(['.github/workflows']);
  });

  /** AC-89: a matching version wins; otherwise the reason names the first missing or differing path. */
  it('AC-89 matches a version or names the first differing path of the latest', () => {
    const v = version();
    /** A version whose files all match is returned. */
    expect(matchExportedVersion([v], headShas())).toEqual({ ok: true, version: v });
    /** A differing runner file is named in the reason. */
    expect(matchExportedVersion([v], headShas({ '.devdigest/runner/index.js': 'zz' }))).toEqual({
      ok: false,
      reason: '.devdigest/runner/index.js differs from the exported version',
    });
    const missing = headShas();
    missing.delete('.devdigest/agents/a.yaml');
    /** A file missing at the head commit is named in the reason. */
    expect(matchExportedVersion([v], missing)).toEqual({
      ok: false,
      reason: '.devdigest/agents/a.yaml is missing at the head commit',
    });
    const older = version({ files: [{ path: CI_WORKFLOW_PATH, blob_sha: 'old' }], generated_workflow_blob_sha: 'old' });
    /** An older version that matches is picked over a newer one that does not. */
    expect(matchExportedVersion([older, v], headShas({ [CI_WORKFLOW_PATH]: 'old' }))).toMatchObject({
      ok: true,
      version: older,
    });
  });

  /** AC-88 and AC-89 through decideOutcome: verified, metadata mismatch and file mismatch. */
  it('AC-88 AC-89 decide verified or unverified', () => {
    const ok = decideOutcome({
      run: run(),
      installation,
      result: { kind: 'file', bytes: bytes(artifact()) },
      headShas: headShas(),
    });
    /** A matching file and metadata give a verified outcome with nothing to delete. */
    expect(ok).toMatchObject({ kind: 'verified', deleteAgentRunId: null });
    const meta = decideOutcome({
      run: run(),
      installation,
      result: { kind: 'file', bytes: bytes(artifact({ run_id: 1 })) },
      headShas: headShas(),
    });
    /** A metadata mismatch gives an unverified outcome with the check reason. */
    expect(meta).toMatchObject({ kind: 'unverified', reason: 'Run id does not match the run' });
    const files = decideOutcome({
      run: run(),
      installation,
      result: { kind: 'file', bytes: bytes(artifact()) },
      headShas: headShas({ [CI_WORKFLOW_PATH]: 'edited' }),
    });
    /** A file that differs from the export gives an unverified outcome naming the path. */
    expect(files).toMatchObject({ kind: 'unverified', reason: `${CI_WORKFLOW_PATH} differs from the exported version` });
  });

  /** AC-93 (D17): a retry keeps the earlier agent run while running and deletes it on a final outcome. */
  it('AC-93 keeps then deletes the earlier attempt agent run', () => {
    const earlier = stored();
    /** A retry in progress keeps the earlier agent run. */
    expect(
      decideOutcome({ run: run({ attempt: 2, status: 'in_progress', conclusion: null }), stored: earlier, installation }),
    ).toEqual({ kind: 'running', agentRunId: 'ar-1' });
    const final = decideOutcome({
      run: run({ attempt: 2 }),
      stored: earlier,
      installation,
      result: { kind: 'file', bytes: bytes(artifact({ run_attempt: 2 })) },
      headShas: headShas(),
    });
    /** A final outcome of a retry deletes the earlier agent run. */
    expect(final).toMatchObject({ kind: 'verified', deleteAgentRunId: 'ar-1' });
  });
});
