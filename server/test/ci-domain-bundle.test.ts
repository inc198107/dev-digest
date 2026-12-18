import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildExportFiles, toExportedVersion, toPreviewFile } from '../src/modules/ci/domain/bundle.js';
import { gitBlobSha, runnerDigest, sha256Hex } from '../src/modules/ci/domain/hashing.js';
import type { CiAgentConfig, CiSkillForExport, RunnerBundle } from '../src/modules/ci/domain/types.js';

const AGENT: CiAgentConfig = {
  id: 'a1',
  name: 'Code Reviewer',
  enabled: true,
  provider: 'openrouter',
  model: 'vendor/model-x',
  systemPrompt: 'Be careful.',
  strategy: 'auto',
  ciFailOn: 'critical',
  version: 5,
};

const SKILLS: CiSkillForExport[] = [
  { name: 'Zeta Rules', version: 2, text: '### Skill: Zeta Rules\n> d\nbody z\n' },
  { name: 'Alpha Rules', version: 1, text: '### Skill: Alpha Rules\n> d\nbody a\n' },
];

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const RUNNER: RunnerBundle = {
  available: true,
  files: [
    { path: 'package.json', bytes: enc('{"type":"module"}') },
    { path: '1.index.js', bytes: enc('chunk') },
    { path: 'index.js', bytes: enc('main') },
  ],
};

const OPTIONS = { postAs: 'github_review', triggers: ['opened', 'synchronize'] } as const;

describe('ci bundle (AC-17, AC-21..AC-23, AC-47, AC-154)', () => {
  const bundle = buildExportFiles({ agent: AGENT, skills: SKILLS, runner: RUNNER, options: OPTIONS });

  it('AC-17 orders files: manifest, skills in link order, memory, runner by path, workflow', () => {
    /** The path list follows the spec order exactly. */
    expect(bundle.files.map((f) => f.path)).toEqual([
      '.devdigest/agents/code-reviewer.yaml',
      '.devdigest/skills/zeta-rules.md',
      '.devdigest/skills/alpha-rules.md',
      '.devdigest/memory.jsonl',
      '.devdigest/runner/1.index.js',
      '.devdigest/runner/index.js',
      '.devdigest/runner/package.json',
      '.github/workflows/devdigest-review.yml',
    ]);
    /** File kinds follow the same fixed order as the paths. */
    expect(bundle.files.map((f) => f.kind)).toEqual([
      'manifest',
      'skill',
      'skill',
      'memory',
      'runner',
      'runner',
      'runner',
      'workflow',
    ]);
    /** The manifest path points at the slugified agent name. */
    expect(bundle.manifestPath).toBe('.devdigest/agents/code-reviewer.yaml');
    /** The agent slug is the lowercase hyphenated agent name. */
    expect(bundle.agentSlug).toBe('code-reviewer');
  });

  it('AC-21 a skill file holds exactly the skill text it was given', () => {
    const skill = bundle.files.find((f) => f.path.endsWith('zeta-rules.md'));
    /** Contents and bytes equal the input text, with no change. */
    expect(skill?.contents).toBe(SKILLS[0]?.text);
    /** The raw bytes decode to the same text as the contents. */
    expect(Buffer.from(skill?.bytes ?? []).toString('utf8')).toBe(SKILLS[0]?.text);
  });

  it('AC-22 memory.jsonl is an empty file', () => {
    const memory = bundle.files.find((f) => f.kind === 'memory');
    /** Zero bytes, and the known blob sha of the empty file. */
    expect(memory?.sizeBytes).toBe(0);
    /** The blob sha of memory.jsonl is the git sha of the empty blob. */
    expect(memory?.blobSha).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  });

  it('AC-23 runner files carry size and sha256 but no contents; only the workflow is editable', () => {
    const runnerFiles = bundle.files.filter((f) => f.kind === 'runner');
    /** Runner contents are null and hashes match the bytes. */
    expect(runnerFiles.every((f) => f.contents === null)).toBe(true);
    const main = runnerFiles.find((f) => f.path.endsWith('/index.js'));
    /** The runner main file reports its byte length. */
    expect(main?.sizeBytes).toBe(4);
    /** The runner main file reports the sha256 of its bytes. */
    expect(main?.sha256).toBe(createHash('sha256').update('main').digest('hex'));
    /** The workflow is the only file the user may edit. */
    expect(bundle.files.filter((f) => f.editable).map((f) => f.kind)).toEqual(['workflow']);
  });

  it('AC-154 the runner digest is the sha256 of the sha256sum style listing', () => {
    const lines = ['1.index.js', 'index.js', 'package.json']
      .map((p) => {
        const bytes = RUNNER.files.find((f) => f.path === p)?.bytes ?? new Uint8Array();
        return `${createHash('sha256').update(bytes).digest('hex')}  ${p}\n`;
      })
      .join('');
    /** The digest equals the reference computed in the test, whatever the input order. */
    expect(bundle.runnerDigest).toBe(createHash('sha256').update(lines).digest('hex'));
    /** The digest does not depend on the order the runner files arrive in. */
    expect(runnerDigest([...RUNNER.files].reverse())).toBe(bundle.runnerDigest);
  });

  it('AC-154 sorts runner paths bytewise', () => {
    const files = [
      { path: 'b', bytes: enc('2') },
      { path: 'B', bytes: enc('1') },
    ];
    const expected = `${sha256Hex(enc('1'))}  B\n${sha256Hex(enc('2'))}  b\n`;
    /** An uppercase path sorts before a lowercase one. */
    expect(runnerDigest(files)).toBe(sha256Hex(enc(expected)));
  });

  it('AC-47 blob shas match git hash-object', () => {
    /** The empty blob and a known text blob ("hello\\n" is ce013625...). */
    expect(gitBlobSha(new Uint8Array())).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
    /** A non-empty blob hashes to the git hash-object value. */
    expect(gitBlobSha(enc('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });

  it('AC-24 without a runner there are no runner files and no digest', () => {
    const none = buildExportFiles({
      agent: AGENT,
      skills: [],
      runner: { available: false, files: [] },
      options: OPTIONS,
    });
    /** Manifest, memory and workflow only. */
    expect(none.files.map((f) => f.kind)).toEqual(['manifest', 'memory', 'workflow']);
    /** No runner means no runner digest. */
    expect(none.runnerDigest).toBeNull();
  });

  it('AC-47 toExportedVersion lists every file and the generated workflow blob sha', () => {
    const version = toExportedVersion(bundle, { exportedAt: '2026-01-01T00:00:00.000Z', agentVersion: 5, options: OPTIONS });
    /** All files are listed, runner included, with the generated workflow blob sha. */
    expect(version.files).toHaveLength(bundle.files.length);
    /** The exported version lists the paths in bundle order. */
    expect(version.files.map((f) => f.path)).toEqual(bundle.files.map((f) => f.path));
    /** The exported manifest path equals the bundle manifest path. */
    expect(version.manifest_path).toBe(bundle.manifestPath);
    /** The exported runner digest equals the bundle runner digest. */
    expect(version.runner_digest).toBe(bundle.runnerDigest);
    /** The generated workflow blob sha is computed from the generated text. */
    expect(version.generated_workflow_blob_sha).toBe(gitBlobSha(enc(bundle.generatedWorkflow)));
    /** The exported agent version is the agent's version. */
    expect(version.agent_version).toBe(5);
    /** The exported posting mode is the chosen one. */
    expect(version.post_as).toBe('github_review');
    /** The exported triggers are the chosen ones. */
    expect(version.triggers).toEqual(['opened', 'synchronize']);
  });

  it('AC-17 an edited workflow replaces the file text but not the generated one', () => {
    const edited = buildExportFiles({ agent: AGENT, skills: [], runner: RUNNER, options: OPTIONS, workflowOverride: 'name: x\n' });
    const workflow = edited.files.at(-1);
    /** The file carries the edit while the generated text stays available. */
    expect(workflow?.contents).toBe('name: x\n');
    /** The generated workflow text is unchanged by a user edit. */
    expect(edited.generatedWorkflow).toBe(bundle.generatedWorkflow);
  });

  it('AC-23 toPreviewFile maps to the contract fields', () => {
    const preview = toPreviewFile(bundle.files[0]!);
    /** snake_case sizes and the hash are carried over. */
    expect(preview).toEqual({
      path: bundle.files[0]!.path,
      kind: 'manifest',
      contents: bundle.files[0]!.contents,
      editable: false,
      size_bytes: bundle.files[0]!.sizeBytes,
      sha256: bundle.files[0]!.sha256,
    });
  });
});
