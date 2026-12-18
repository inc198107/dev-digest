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
    expect(isFinalAttemptStored(run(), stored())).toBe(true);
    expect(isFinalAttemptStored(run({ attempt: 2 }), stored())).toBe(false);
    expect(isFinalAttemptStored(run(), stored({ final: false }))).toBe(false);
    expect(isFinalAttemptStored(run(), undefined)).toBe(false);
    expect(decideOutcome({ run: run(), stored: stored(), installation })).toEqual({ kind: 'skip' });
  });

  /** AC-83: every non-completed status is Running. */
  it('AC-83 lists queued and in-progress runs as running', () => {
    for (const status of ['queued', 'in_progress', 'waiting', 'requested', 'pending']) {
      expect(runPhase({ status, conclusion: null })).toBe('running');
    }
    expect(decideOutcome({ run: run({ status: 'queued', conclusion: null }), installation })).toEqual({
      kind: 'running',
      agentRunId: null,
    });
  });

  /** AC-84: a skipped run, or a successful one without a file, is removed. */
  it('AC-84 removes skipped runs and successful runs without a file', () => {
    expect(runPhase({ status: 'completed', conclusion: 'skipped' })).toBe('skipped');
    expect(outcomeWithoutResult(run(), 'absent')).toEqual({ kind: 'remove' });
    expect(decideOutcome({ run: run({ conclusion: 'skipped' }), installation })).toEqual({
      kind: 'remove',
      deleteAgentRunId: null,
    });
  });

  /** AC-85: cancelled and other conclusions without a file fail with their reasons. */
  it('AC-85 fails runs without a file with the spec reasons', () => {
    expect(outcomeWithoutResult(run({ conclusion: 'cancelled' }), 'absent')).toEqual({
      kind: 'failed',
      reason: CI_RUN_REASONS.cancelled,
    });
    expect(outcomeWithoutResult(run({ conclusion: 'failure' }), 'absent')).toEqual({
      kind: 'failed',
      reason: CI_RUN_REASONS.noResultFile,
    });
  });

  /** AC-86: an expired file fails the run whatever its conclusion. */
  it('AC-86 fails an expired result file', () => {
    expect(outcomeWithoutResult(run(), 'expired')).toEqual({
      kind: 'failed',
      reason: 'Result file expired (kept 30 days)',
    });
  });

  /** AC-87: oversized, non-UTF-8, non-JSON and wrong-schema files are invalid; a good one parses. */
  it('AC-87 rejects unreadable result files and accepts a valid one', () => {
    expect(parseResultFile(bytes(artifact())).ok).toBe(true);
    expect(parseResultFile(new Uint8Array([0xff, 0xfe, 0x00])).ok).toBe(false);
    expect(parseResultFile(new TextEncoder().encode('nope')).ok).toBe(false);
    expect(parseResultFile(bytes({ schema_version: 1 })).ok).toBe(false);
    expect(parseResultFile(new Uint8Array(256 * 1024 + 1)).ok).toBe(false);
    const out = decideOutcome({ run: run(), installation, result: { kind: 'unreadable' } });
    expect(out).toMatchObject({ kind: 'unverified', reason: 'Invalid result file', artifact: null });
    const big = decideOutcome({ run: run(), installation, result: { kind: 'too_large' } });
    expect(big).toMatchObject({ kind: 'unverified', reason: 'Invalid result file' });
  });

  /** AC-88: the first failing metadata check names the reason, in spec order. */
  it('AC-88 reports the first failed metadata check in order', () => {
    const inst = { githubRepoId: 11 };
    expect(checkRunMetadata(run(), artifact(), inst)).toBeNull();
    expect(checkRunMetadata(run(), artifact({ repo_id: 12 }), inst)).toMatch(/Repository id/);
    expect(checkRunMetadata(run(), artifact(), { githubRepoId: 12 })).toMatch(/Repository id/);
    expect(checkRunMetadata(run(), artifact({ pr_number: 6 }), inst)).toMatch(/Pull request number/);
    expect(checkRunMetadata(run(), artifact({ head_sha: 'b'.repeat(40) }), inst)).toBe(
      'Head commit does not match the run',
    );
    expect(checkRunMetadata(run(), artifact({ run_id: 1 }), inst)).toMatch(/Run id/);
    expect(checkRunMetadata(run({ attempt: 2 }), artifact(), inst)).toMatch(/Run attempt/);
    expect(checkRunMetadata(run({ path: '.github/workflows/x.yml' }), artifact(), inst)).toMatch(/Workflow path/);
    expect(checkRunMetadata(run({ event: 'push' }), artifact(), inst)).toMatch(/event/);
    expect(checkRunMetadata(run({ headRepoId: 99 }), artifact(), inst)).toMatch(/Head repository/);
    expect(checkRunMetadata(run({ headRepoId: null }), artifact(), inst)).toMatch(/Head repository/);
    expect(checkRunMetadata(run({ event: 'push', attempt: 2 }), artifact(), inst)).toMatch(/Run attempt/);
  });

  /** AC-89: the directories to read are the parents of compared paths, memory excluded. */
  it('AC-89 lists parent directories without the memory file', () => {
    const onlyMemory = version({ files: [{ path: '.devdigest/memory.jsonl', blob_sha: 'x' }] });
    expect(dirsToCheck([version()])).toEqual(['.devdigest/agents', '.devdigest/runner', '.github/workflows']);
    expect(dirsToCheck([onlyMemory])).toEqual(['.github/workflows']);
  });

  /** AC-89: a matching version wins; otherwise the reason names the first missing or differing path. */
  it('AC-89 matches a version or names the first differing path of the latest', () => {
    const v = version();
    expect(matchExportedVersion([v], headShas())).toEqual({ ok: true, version: v });
    expect(matchExportedVersion([v], headShas({ '.devdigest/runner/index.js': 'zz' }))).toEqual({
      ok: false,
      reason: '.devdigest/runner/index.js differs from the exported version',
    });
    const missing = headShas();
    missing.delete('.devdigest/agents/a.yaml');
    expect(matchExportedVersion([v], missing)).toEqual({
      ok: false,
      reason: '.devdigest/agents/a.yaml is missing at the head commit',
    });
    const older = version({ files: [{ path: CI_WORKFLOW_PATH, blob_sha: 'old' }], generated_workflow_blob_sha: 'old' });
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
    expect(ok).toMatchObject({ kind: 'verified', deleteAgentRunId: null });
    const meta = decideOutcome({
      run: run(),
      installation,
      result: { kind: 'file', bytes: bytes(artifact({ run_id: 1 })) },
      headShas: headShas(),
    });
    expect(meta).toMatchObject({ kind: 'unverified', reason: 'Run id does not match the run' });
    const files = decideOutcome({
      run: run(),
      installation,
      result: { kind: 'file', bytes: bytes(artifact()) },
      headShas: headShas({ [CI_WORKFLOW_PATH]: 'edited' }),
    });
    expect(files).toMatchObject({ kind: 'unverified', reason: `${CI_WORKFLOW_PATH} differs from the exported version` });
  });

  /** AC-93 (D17): a retry keeps the earlier agent run while running and deletes it on a final outcome. */
  it('AC-93 keeps then deletes the earlier attempt agent run', () => {
    const earlier = stored();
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
    expect(final).toMatchObject({ kind: 'verified', deleteAgentRunId: 'ar-1' });
  });
});
