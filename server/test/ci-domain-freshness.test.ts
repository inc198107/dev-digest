import { describe, expect, it } from 'vitest';
import { buildExportFiles, toExportedVersion } from '../src/modules/ci/domain/bundle.js';
import type { ExportOptions } from '../src/modules/ci/domain/bundle.js';
import { isUpToDate } from '../src/modules/ci/domain/freshness.js';
import type { CiAgentConfig, CiSkillForExport, RunnerBundle } from '../src/modules/ci/domain/types.js';

const AGENT: CiAgentConfig = {
  id: 'a1',
  name: 'Reviewer',
  enabled: true,
  provider: 'openrouter',
  model: 'vendor/model-x',
  systemPrompt: 'Be careful.',
  strategy: 'auto',
  ciFailOn: 'critical',
  version: 1,
};

const SKILLS: CiSkillForExport[] = [{ name: 'Lint', version: 1, text: 'lint body' }];

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const RUNNER: RunnerBundle = {
  available: true,
  files: [
    { path: 'index.js', bytes: enc('main') },
    { path: 'package.json', bytes: enc('{}') },
  ],
};

const OPTIONS: ExportOptions = { postAs: 'github_review', triggers: ['opened', 'synchronize'] };

/**
 * Builds an exported version.
 *
 * @param overrides Parts to change from the baseline.
 * @returns The exported version.
 */
function version(overrides: { skills?: CiSkillForExport[]; runner?: RunnerBundle; workflowOverride?: string } = {}) {
  const bundle = buildExportFiles({
    agent: AGENT,
    skills: overrides.skills ?? SKILLS,
    runner: overrides.runner ?? RUNNER,
    options: OPTIONS,
    workflowOverride: overrides.workflowOverride,
  });
  return toExportedVersion(bundle, { exportedAt: '2026-01-01T00:00:00.000Z', agentVersion: 1, options: OPTIONS });
}

describe('ci freshness (AC-129)', () => {
  const latest = version();

  it('AC-129 is up to date when nothing changed', () => {
    /** Identical builds match. */
    expect(isUpToDate(latest, version())).toBe(true);
  });

  it('AC-129 is out of date after a skill edit', () => {
    /** Skill text changes the skill blob. */
    expect(isUpToDate(latest, version({ skills: [{ name: 'Lint', version: 2, text: 'new lint body' }] }))).toBe(false);
  });

  it('AC-129 is out of date after a runner rebuild', () => {
    const rebuilt: RunnerBundle = { available: true, files: [{ path: 'index.js', bytes: enc('main v2') }, ...RUNNER.files.slice(1)] };
    /** A changed runner file changes its blob. */
    expect(isUpToDate(latest, version({ runner: rebuilt }))).toBe(false);
  });

  it('AC-129 is out of date after a workflow template change', () => {
    /** A different generated workflow blob sha means a template change. */
    expect(isUpToDate({ ...latest, generated_workflow_blob_sha: '0'.repeat(40) }, version())).toBe(false);
  });

  it('AC-129 is out of date when the manifest path moves', () => {
    /** A renamed agent changes the manifest path. */
    expect(isUpToDate({ ...latest, manifest_path: '.devdigest/agents/old.yaml' }, version())).toBe(false);
  });

  it('AC-129 ignores user edits to the workflow', () => {
    /** The committed workflow text differs but the generated one is the same. */
    expect(isUpToDate(version({ workflowOverride: 'name: edited\n' }), version())).toBe(true);
  });

  it('AC-129 ignores the memory file', () => {
    const withoutMemory = { ...latest, files: latest.files.filter((f) => !f.path.endsWith('memory.jsonl')) };
    /** Memory is not compared. */
    expect(isUpToDate(withoutMemory, version())).toBe(true);
  });
});
