import { describe, expect, it } from 'vitest';
import { RunTrace, type CiResultArtifact } from '@devdigest/shared';
import { agentRunWrite, ciRunWrite, ciTrace } from '../src/modules/ci/domain/run-rows.js';
import type { WorkflowRunMeta } from '../src/modules/ci/domain/types.js';

const SHA = 'c'.repeat(40);
const run: WorkflowRunMeta = {
  id: 900,
  attempt: 2,
  status: 'completed',
  conclusion: 'success',
  event: 'pull_request',
  path: '.github/workflows/devdigest-review.yml',
  headSha: SHA,
  headRepoId: 11,
  repoId: 11,
  pullNumbers: [5],
  displayTitle: 'Fix it',
  htmlUrl: 'https://github.com/o/r/actions/runs/900',
  startedAt: null,
  createdAt: '2026-12-18T09:59:00.000Z',
};
const installation = { id: 'inst-1', agentId: 'ag-1', repo: 'o/r', githubRepoId: 11 };
const artifact = {
  schema_version: 2,
  findings_count: 0,
  critical: 0,
  warning: 0,
  suggestion: 0,
  cost_usd: null,
  duration_ms: 1500,
  agent: 'Renamed',
  version: '1.2.3',
  pr_number: 5,
  repo: 'o/r',
  repo_id: 11,
  head_sha: SHA,
  run_id: 900,
  run_attempt: 2,
  verdict: 'APPROVE',
  blockers: 0,
  gate_triggered: false,
  ci_fail_on: 'never',
  provider: 'openrouter',
  model: 'm',
  agent_version: 3,
  skill_versions: { lint: 4 },
  tokens_in: 100,
  tokens_out: 20,
  score: 95,
  grounding: '2/2',
} as CiResultArtifact;
const version = { runner_digest: 'dg', workflow_version: 1 };

describe('run rows', () => {
  /** AC-91: the agent_runs row takes the installation agent, the run start time and the artifact stats. */
  it('AC-91 maps the agent run row from the artifact', () => {
    /** The agent run row takes the installation agent, the run start time and the artifact stats. */
    expect(agentRunWrite(artifact, installation, run)).toEqual({
      agentId: 'ag-1',
      ranAt: '2026-12-18T09:59:00.000Z',
      provider: 'openrouter',
      model: 'm',
      durationMs: 1500,
      tokensIn: 100,
      tokensOut: 20,
      costUsd: null,
      findingsCount: 0,
      blockers: 0,
      score: 95,
      grounding: '2/2',
    });
  });

  /** AC-92: the trace passes RunTrace, holds config and stats, and has no prompt, tool or model text. */
  it('AC-92 builds a RunTrace without prompt text', () => {
    const trace = ciTrace({ artifact, installation, run, version });
    /** The trace passes the RunTrace schema. */
    expect(RunTrace.safeParse(trace).success).toBe(true);
    /** The trace config holds the agent, source, commit and CI details. */
    expect(trace.config).toMatchObject({
      agent: 'Renamed',
      version: '3',
      source: 'ci',
      pr: 5,
      commit_sha: SHA,
      dependencies: { runner_version: '1.2.3', runner_digest: 'dg', skills: [{ slug: 'lint', version: 4 }] },
      ci: { repo: 'o/r', pr_number: 5, github_run_id: 900, run_attempt: 2, workflow_version: 1 },
    });
    /** The trace stats hold duration, findings and grounding. */
    expect(trace.stats).toMatchObject({ duration_ms: 1500, findings: 0, grounding: '2/2' });
    /** The trace has an empty prompt assembly. */
    expect(trace.prompt_assembly).toEqual({ system: '', user: '' });
    /** The trace has no tool calls, memory, specs or log. */
    expect([trace.tool_calls, trace.memory_pulled, trace.specs_read, trace.log]).toEqual([[], [], [], []]);
    /** The trace has no raw model output. */
    expect(trace.raw_output).toBe('');
  });

  /** AC-92: a null agent version stays null. */
  it('AC-92 keeps a null agent version null', () => {
    const trace = ciTrace({ artifact: { ...artifact, agent_version: null, skill_versions: null }, installation, run, version });
    /** A null agent version stays null in the trace. */
    expect(trace.config.version).toBeNull();
    /** A null skill map gives an empty skill list. */
    expect(trace.config.dependencies?.skills).toEqual([]);
  });

  /** AC-93: a verified row without findings is no_findings with the matched runner digest and artifact agent name. */
  it('AC-93 writes a verified no_findings row', () => {
    const row = ciRunWrite({
      run,
      installation,
      installationAgentName: 'Current',
      agentRunId: 'ar-9',
      outcome: { kind: 'verified', artifact, version: { ...version } as never, deleteAgentRunId: null },
    });
    /** A verified run without findings is stored as no_findings with the artifact agent name and runner digest. */
    expect(row).toMatchObject({
      status: 'no_findings',
      verification: 'verified',
      agentName: 'Renamed',
      agentRunId: 'ar-9',
      runnerDigest: 'dg',
      source: 'gha',
      githubUrl: run.htmlUrl,
      prTitle: 'Fix it',
      ranAt: '2026-12-18T09:59:00.000Z',
      reason: null,
    });
  });

  /** AC-93: running keeps the earlier agent run; failed uses the installation agent name and the reason. */
  it('AC-93 writes running and failed rows', () => {
    const running = ciRunWrite({
      run,
      installation,
      installationAgentName: 'Current',
      agentRunId: 'ar-1',
      outcome: { kind: 'running', agentRunId: 'ar-1' },
    });
    /** A running outcome keeps the earlier agent run and the installation agent name. */
    expect(running).toMatchObject({ status: 'running', verification: null, agentRunId: 'ar-1', agentName: 'Current' });
    const failed = ciRunWrite({
      run,
      installation,
      installationAgentName: 'Current',
      agentRunId: null,
      outcome: { kind: 'failed', reason: 'No result file \u2014 see the job log', deleteAgentRunId: null },
    });
    /** A failed outcome stores the reason and no verification. */
    expect(failed).toMatchObject({ status: 'failed', verification: null, reason: 'No result file \u2014 see the job log' });
  });

  /** AC-88: an unverified row keeps the status of a parsed file, and failed without one. */
  it('AC-88 writes unverified rows', () => {
    const withFile = ciRunWrite({
      run,
      installation,
      installationAgentName: null,
      agentRunId: null,
      outcome: { kind: 'unverified', reason: 'x', artifact: { ...artifact, findings_count: 2 }, deleteAgentRunId: null },
    });
    /** An unverified run with a parsed file keeps the succeeded status and its findings count. */
    expect(withFile).toMatchObject({ status: 'succeeded', verification: 'unverified', runnerDigest: null, findingsCount: 2 });
    const noFile = ciRunWrite({
      run,
      installation,
      installationAgentName: 'Current',
      agentRunId: null,
      outcome: { kind: 'unverified', reason: 'Invalid result file', artifact: null, deleteAgentRunId: null },
    });
    /** An unverified run without a file is stored as failed. */
    expect(noFile).toMatchObject({ status: 'failed', verification: 'unverified', agentName: 'Current', verdict: null });
  });
});
