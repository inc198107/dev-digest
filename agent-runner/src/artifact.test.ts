import { describe, it, expect } from 'vitest';
import { CiResultArtifact } from '@devdigest/shared';
import type { Finding } from '@devdigest/shared';
import { buildResultArtifact, type BuildResultArtifactInput } from './artifact.js';
import { RunnerError } from './errors.js';

const FINDING = {
  severity: 'CRITICAL',
  category: 'security',
  title: 'SQL injection',
  file: 'src/db.ts',
  start_line: 3,
} as unknown as Finding;

function input(overrides: Partial<BuildResultArtifactInput> = {}): BuildResultArtifactInput {
  return {
    findings: [FINDING],
    costUsd: 0.001,
    durationMs: 1200,
    agent: 'Security Reviewer',
    prNumber: 42,
    repo: 'acme/widgets',
    provenance: { repoId: 777, headSha: 'a'.repeat(40), runId: 9001, runAttempt: 2 },
    verdict: 'REQUEST_CHANGES',
    blockers: 1,
    gateTriggered: true,
    ciFailOn: 'critical',
    provider: 'openrouter',
    model: 'deepseek/deepseek-v4-flash',
    agentVersion: 3,
    skillVersions: { 'sql-safety': 2 },
    tokensIn: 100,
    tokensOut: 50,
    score: 20,
    grounding: '1/1 passed',
    ...overrides,
  };
}

describe('buildResultArtifact (CiResultArtifact v2)', () => {
  it('builds a version 2 artifact that carries the provenance and validates against the contract', () => {
    const artifact = buildResultArtifact(input());

    /** the artifact declares schema version 2 */
    expect(artifact.schema_version).toBe(2);
    /** the provenance values passed in are written to the result file unchanged */
    expect(artifact).toMatchObject({ repo_id: 777, head_sha: 'a'.repeat(40), run_id: 9001, run_attempt: 2 });
    /** severity counts, gate outcome and verdict are derived from the inputs */
    expect(artifact).toMatchObject({ findings_count: 1, critical: 1, blockers: 1, gate_triggered: true, verdict: 'REQUEST_CHANGES' });
    /** the built file is accepted by the same contract the studio ingests with */
    expect(CiResultArtifact.safeParse(artifact).success).toBe(true);
  });

  it.each(['repo_id', 'head_sha', 'run_id', 'run_attempt'] as const)(
    'rejects a result file that lacks the provenance field %s',
    (field) => {
      const file: Record<string, unknown> = { ...buildResultArtifact(input()) };
      delete file[field];

      const parsed = CiResultArtifact.safeParse(file);

      /** a file without a provenance field must not validate, so it can never be ingested as verified */
      expect(parsed.success).toBe(false);
    },
  );

  it('rejects a file declaring an older schema version', () => {
    const file = { ...buildResultArtifact(input()), schema_version: 1 };

    /** only version 2 files are accepted by the contract */
    expect(CiResultArtifact.safeParse(file).success).toBe(false);
  });

  it('fails loudly when the provenance is malformed (head_sha is not 40 hex characters)', () => {
    /** a malformed head sha must hard-fail the build instead of writing an unverifiable file */
    expect(() =>
      buildResultArtifact(input({ provenance: { repoId: 1, headSha: 'abc', runId: 1, runAttempt: 1 } })),
    ).toThrow(RunnerError);
  });
});
