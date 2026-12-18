import type { Finding, GitHubReviewPayload, Provider, CiFailOn } from '@devdigest/shared';
import { CiResultArtifact } from '@devdigest/shared';
import { RunnerError } from './errors.js';

/** Runner version string embedded in every artifact (informational only). */
export const RUNNER_VERSION = '1';

/** Where in GitHub a run happened; every field is required by `CiResultArtifact` v2. */
export interface ArtifactProvenance {
  /** Numeric GitHub repository id. */
  repoId: number;
  /** Full 40-character head commit sha the run reviewed. */
  headSha: string;
  /** GitHub Actions run id. */
  runId: number;
  /** GitHub Actions run attempt (1 for the first attempt). */
  runAttempt: number;
}

/**
 * Stand-in provenance used until the runner reads the real values from the CI
 * environment and the event payload (separate work); it still validates as v2.
 */
export const PLACEHOLDER_PROVENANCE: ArtifactProvenance = {
  repoId: 1,
  headSha: '0'.repeat(40),
  runId: 1,
  runAttempt: 1,
};

export interface BuildResultArtifactInput {
  findings: Finding[];
  costUsd: number | null;
  durationMs: number;
  agent: string;
  prNumber: number;
  /** `owner/name` of the reviewed repository. */
  repo: string;
  provenance: ArtifactProvenance;
  /** Deterministic review event (never the model's own verdict). */
  verdict: GitHubReviewPayload['event'];
  blockers: number;
  gateTriggered: boolean;
  ciFailOn: CiFailOn;
  provider: Provider;
  model: string;
  /** Agent version from the manifest, or null for an older manifest. */
  agentVersion: number | null;
  /** Skill versions (by slug) from the manifest, or null for an older manifest. */
  skillVersions: Record<string, number> | null;
  tokensIn: number;
  tokensOut: number;
  /** Review score, 0..100. */
  score: number;
  /** Grounding summary, e.g. "3/4 passed". */
  grounding: string;
}

function severityCounts(findings: Finding[]): { critical: number; warning: number; suggestion: number } {
  const counts = { critical: 0, warning: 0, suggestion: 0 };
  for (const f of findings) {
    if (f.severity === 'CRITICAL') counts.critical++;
    else if (f.severity === 'WARNING') counts.warning++;
    else counts.suggestion++;
  }
  return counts;
}

/**
 * Build + validate the `devdigest-result.json` artifact (AC-26, version 2).
 * Validated against the SAME `CiResultArtifact` Zod contract the studio's
 * ingest path will `safeParse` on the way back in, so a malformed artifact
 * fails loudly here rather than silently on ingest.
 *
 * @param input - the run's findings, usage, gate outcome and provenance.
 * @returns the validated artifact with `schema_version: 2`.
 * @throws RunnerError when the built candidate does not match the contract.
 */
export function buildResultArtifact(input: BuildResultArtifactInput): CiResultArtifact {
  const counts = severityCounts(input.findings);
  const candidate = {
    schema_version: 2,
    findings_count: input.findings.length,
    critical: counts.critical,
    warning: counts.warning,
    suggestion: counts.suggestion,
    cost_usd: input.costUsd,
    duration_ms: input.durationMs,
    agent: input.agent,
    version: RUNNER_VERSION,
    pr_number: input.prNumber,
    repo: input.repo,
    repo_id: input.provenance.repoId,
    head_sha: input.provenance.headSha,
    run_id: input.provenance.runId,
    run_attempt: input.provenance.runAttempt,
    verdict: input.verdict,
    blockers: input.blockers,
    gate_triggered: input.gateTriggered,
    ci_fail_on: input.ciFailOn,
    provider: input.provider,
    model: input.model,
    agent_version: input.agentVersion,
    skill_versions: input.skillVersions,
    tokens_in: input.tokensIn,
    tokens_out: input.tokensOut,
    score: input.score,
    grounding: input.grounding,
  };
  const result = CiResultArtifact.safeParse(candidate);
  if (!result.success) {
    throw new RunnerError(
      `Internal error: built result artifact failed CiResultArtifact validation: ${result.error.message}`,
    );
  }
  return result.data;
}
