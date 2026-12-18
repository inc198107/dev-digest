import { RunTrace, type CiExportedVersion, type CiResultArtifact, type CiRunStatus } from '@devdigest/shared';
import type { RunOutcome } from './ingest.js';
import type { AgentRunWrite, CiRunWrite, InstallationRecord, WorkflowRunMeta } from './types.js';

/**
 * Rows written for an ingested CI run (AC-90 to AC-92, domain ring): pure mappers, no I/O or clock.
 * The result file is untrusted: its strings are stored as data only.
 */

/** Outcomes that produce a `ci_runs` row. */
export type StoredOutcome = Extract<RunOutcome, { kind: 'running' | 'failed' | 'unverified' | 'verified' }>;

/** Input of {@link ciRunWrite}. */
export interface CiRunWriteInput {
  run: WorkflowRunMeta;
  installation: Pick<InstallationRecord, 'id' | 'agentId' | 'repo' | 'githubRepoId'>;
  /** Current name of the installation's agent, used when the result file has none. */
  installationAgentName: string | null;
  outcome: StoredOutcome;
  /** The `agent_runs` row to link: the new one for `verified`, the earlier attempt's for `running`. */
  agentRunId: string | null;
}

/**
 * Status of a row whose result file parsed.
 *
 * @param artifact The parsed result file.
 * @returns `no_findings` when there are no findings, otherwise `succeeded`.
 */
function statusOfArtifact(artifact: CiResultArtifact): CiRunStatus {
  return artifact.findings_count === 0 ? 'no_findings' : 'succeeded';
}

/**
 * Builds the `ci_runs` row of a run.
 *
 * @param input The run, installation and outcome.
 * @returns The row. Status comes from the file when it parsed, else `failed` or `running`.
 */
export function ciRunWrite(input: CiRunWriteInput): CiRunWrite {
  const { run, installation, outcome } = input;
  const artifact = outcome.kind === 'verified' || outcome.kind === 'unverified' ? outcome.artifact : null;
  let status: CiRunStatus = 'failed';
  if (outcome.kind === 'running') status = 'running';
  else if (artifact) status = statusOfArtifact(artifact);
  const skills = artifact?.skill_versions ?? null;
  return {
    ciInstallationId: installation.id,
    agentId: installation.agentId,
    agentRunId: input.agentRunId,
    agentName: artifact?.agent ?? input.installationAgentName,
    repo: installation.repo,
    githubRepoId: installation.githubRepoId,
    githubRunId: run.id,
    runAttempt: run.attempt,
    prNumber: artifact?.pr_number ?? run.pullNumbers[0] ?? null,
    prTitle: run.displayTitle,
    headSha: run.headSha,
    ranAt: run.startedAt ?? run.createdAt,
    status,
    verdict: artifact?.verdict ?? null,
    verification: outcome.kind === 'verified' ? 'verified' : outcome.kind === 'unverified' ? 'unverified' : null,
    reason: outcome.kind === 'failed' || outcome.kind === 'unverified' ? outcome.reason : null,
    findingsCount: artifact?.findings_count ?? null,
    blockers: artifact?.blockers ?? null,
    critical: artifact?.critical ?? null,
    warning: artifact?.warning ?? null,
    suggestion: artifact?.suggestion ?? null,
    costUsd: artifact?.cost_usd ?? null,
    durationMs: artifact?.duration_ms ?? null,
    tokensIn: artifact?.tokens_in ?? null,
    tokensOut: artifact?.tokens_out ?? null,
    provider: artifact?.provider ?? null,
    model: artifact?.model ?? null,
    agentVersion: artifact?.agent_version ?? null,
    runnerVersion: artifact?.version ?? null,
    runnerDigest: outcome.kind === 'verified' ? outcome.version.runner_digest : null,
    skillVersions: skills,
    githubUrl: run.htmlUrl,
    source: 'gha',
  };
}

/**
 * Builds the `agent_runs` row of a verified run (AC-91). Source, status and the null links are set
 * by the store.
 *
 * @param artifact The verified result file.
 * @param installation The installation (its agent owns the row).
 * @param run GitHub's metadata of the run.
 * @returns The row values.
 */
export function agentRunWrite(
  artifact: CiResultArtifact,
  installation: Pick<InstallationRecord, 'agentId'>,
  run: Pick<WorkflowRunMeta, 'startedAt' | 'createdAt'>,
): AgentRunWrite {
  return {
    agentId: installation.agentId,
    ranAt: run.startedAt ?? run.createdAt,
    provider: artifact.provider,
    model: artifact.model,
    durationMs: artifact.duration_ms,
    tokensIn: artifact.tokens_in,
    tokensOut: artifact.tokens_out,
    costUsd: artifact.cost_usd,
    findingsCount: artifact.findings_count,
    blockers: artifact.blockers,
    score: artifact.score,
    grounding: artifact.grounding,
  };
}

/** Input of {@link ciTrace}. */
export interface CiTraceInput {
  artifact: CiResultArtifact;
  installation: Pick<InstallationRecord, 'repo'>;
  run: Pick<WorkflowRunMeta, 'id' | 'attempt' | 'htmlUrl'>;
  /** The exported version that matched the head commit (AC-89). */
  version: Pick<CiExportedVersion, 'runner_digest' | 'workflow_version'>;
}

/**
 * Builds the trace of a verified run (AC-92): config and stats only, no prompt, diff or model output.
 *
 * @param input The verified result file and its context.
 * @returns A trace that passes `RunTrace`.
 * @throws Error when the built trace does not match the contract (a bug, not bad input).
 */
export function ciTrace(input: CiTraceInput): RunTrace {
  const { artifact, installation, run, version } = input;
  const candidate = {
    config: {
      agent: artifact.agent,
      version: artifact.agent_version === null ? null : String(artifact.agent_version),
      provider: artifact.provider,
      model: artifact.model,
      pr: artifact.pr_number,
      source: 'ci' as const,
      commit_sha: artifact.head_sha,
      dependencies: {
        runner_version: artifact.version,
        runner_digest: version.runner_digest,
        skills: Object.entries(artifact.skill_versions ?? {}).map(([slug, v]) => ({ slug, version: v })),
      },
      ci: {
        repo: installation.repo,
        pr_number: artifact.pr_number,
        github_run_id: run.id,
        run_attempt: run.attempt,
        job_url: run.htmlUrl,
        workflow_version: version.workflow_version,
      },
    },
    stats: {
      duration_ms: artifact.duration_ms,
      tokens_in: artifact.tokens_in,
      tokens_out: artifact.tokens_out,
      cost_usd: artifact.cost_usd,
      findings: artifact.findings_count,
      grounding: artifact.grounding,
    },
    prompt_assembly: { system: '', user: '' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: [],
  };
  const parsed = RunTrace.safeParse(candidate);
  if (!parsed.success) throw new Error('CI trace does not match the RunTrace contract');
  return parsed.data;
}
