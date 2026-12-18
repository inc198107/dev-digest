import { describe, expect, it } from 'vitest';
import type { CiExportInput } from '@devdigest/shared';
import { CiExportService } from '../src/modules/ci/application/export-service.js';
import type {
  CiAgentConfig,
  CiGitHub,
  CiStore,
  InstallationRecord,
  InstallWrite,
  RunnerBundle,
} from '../src/modules/ci/application/ports.js';
import { gitBlobSha } from '../src/modules/ci/domain/hashing.js';
import { CI_BRANCH, CI_PR_TITLE, CI_WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import { AppError, ExternalServiceError, ValidationError } from '../src/platform/errors.js';

const WS = 'ws1';
const FIXED = new Date('2026-12-18T10:00:00.000Z');
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const AGENT: CiAgentConfig = {
  id: 'a1',
  name: 'Code Reviewer',
  enabled: true,
  provider: 'openrouter',
  model: 'vendor/model-x',
  systemPrompt: 'Be careful.',
  strategy: 'auto',
  ciFailOn: 'critical',
  version: 3,
};

const RUNNER: RunnerBundle = { available: true, files: [{ path: 'index.js', bytes: enc('main') }] };

const INPUT: CiExportInput = {
  repo: 'acme/api',
  target: 'gha',
  post_as: 'github_review',
  triggers: ['opened', 'synchronize'],
};

interface Calls {
  commits: Parameters<CiGitHub['commitToBranch']>[];
  opened: Parameters<CiGitHub['openPull']>[];
  all: string[];
}

interface World {
  svc: CiExportService;
  calls: Calls;
  saved: InstallWrite[];
  zipCalls: number;
  setInstalled(r: Partial<InstallationRecord>): void;
  gh: { canPush: boolean; head: string | null; openPull: { number: number; url: string } | null; failOn?: string; existing: Set<string>; delay?: Promise<void> };
}

/**
 * Builds the service over in-memory fakes of every port.
 *
 * @param agent Agent stored in the directory (undefined for none).
 * @param runner Runner bundle.
 * @returns The service and the recorders.
 */
function world(agent: CiAgentConfig | undefined = AGENT, runner: RunnerBundle = RUNNER): World {
  const calls: Calls = { commits: [], opened: [], all: [] };
  const saved: InstallWrite[] = [];
  let installed: InstallationRecord | undefined;
  const gh: World['gh'] = { canPush: true, head: null, openPull: null, existing: new Set() };
  const w = { zipCalls: 0 } as World;
  const github: CiGitHub = {
    async getRepo(repo) {
      calls.all.push('getRepo');
      return { full_name: repo, github_repo_id: 77, default_branch: 'main', private: false, can_push: gh.canPush };
    },
    async getRepoById() {
      throw new Error('unused');
    },
    async secretStatus() {
      return 'not_set';
    },
    async branchHead(_r, branch) {
      calls.all.push('branchHead');
      return branch === CI_BRANCH ? gh.head : 'main-sha';
    },
    async fileExists(_r, path) {
      return gh.existing.has(path);
    },
    async commitToBranch(_r, input) {
      calls.all.push('commit');
      if (gh.failOn === 'scope') throw new ValidationError('scope', { reason: 'github_workflow_scope_missing' });
      if (gh.failOn === 'commit') throw new ExternalServiceError('boom', { reason: 'unavailable' });
      if (gh.delay) await gh.delay;
      calls.commits.push([_r, input]);
      const blobShas: Record<string, string> = {};
      for (const f of input.files) blobShas[f.path] = gitBlobSha(f.bytes);
      return { commitSha: 'c1', blobShas };
    },
    async findOpenPull() {
      return gh.openPull;
    },
    async openPull(_r, input) {
      if (gh.failOn === 'pull') throw new ExternalServiceError('boom', { reason: 'unavailable' });
      calls.opened.push([_r, input]);
      return { number: 9, url: 'https://github.com/acme/api/pull/9' };
    },
    async pullState() {
      return 'open';
    },
    async listWorkflowRuns() {
      return [];
    },
    async fetchResultArtifact() {
      return { kind: 'absent' };
    },
    async blobShasAt() {
      return new Map();
    },
  };
  const store = {
    async installationByRepoId() {
      return installed;
    },
    async saveInstall(_ws: string, input: InstallWrite) {
      saved.push(input);
      return record({ agentId: input.agentId, repo: input.repo, prNumber: input.prNumber, prUrl: input.prUrl, exportedVersions: [input.exportedVersion] });
    },
  } as unknown as CiStore;
  const svc = new CiExportService({
    store,
    uow: { run: (work) => work(store) },
    agents: {
      async get(_ws, id) {
        return agent && agent.id === id ? agent : undefined;
      },
      async namesOf(_ws, ids) {
        return new Map(ids.map((id) => [id, `Agent ${id}`]));
      },
    },
    skills: { async forAgent() { return [{ name: 'Rules', version: 1, text: '### Skill: Rules\nbody\n' }]; } },
    runner: { async read() { return runner; } },
    github: async () => {
      calls.all.push('github');
      if (gh.failOn === 'token') throw new ValidationError('no token', { reason: 'github_token_missing' });
      return github;
    },
    zip: { write: (files) => { w.zipCalls += 1; return enc(files.map((f) => f.path).join('\n')); } },
    now: () => FIXED,
  });
  Object.assign(w, {
    svc,
    calls,
    saved,
    gh,
    setInstalled: (r: Partial<InstallationRecord>) => {
      installed = record(r);
    },
  });
  return w;
}

/**
 * @param over Fields to override.
 * @returns An installation record.
 */
function record(over: Partial<InstallationRecord>): InstallationRecord {
  return {
    id: 'i1',
    workspaceId: WS,
    agentId: 'a1',
    repo: 'acme/api',
    githubRepoId: 77,
    targetType: 'gha',
    baseBranch: 'main',
    branch: CI_BRANCH,
    prNumber: 9,
    prUrl: 'https://github.com/acme/api/pull/9',
    status: 'pending',
    postAs: 'github_review',
    triggers: ['opened', 'synchronize'],
    agentVersion: 3,
    workflowVersion: 1,
    openrouterSecret: null,
    installedAt: FIXED.toISOString(),
    updatedAt: FIXED.toISOString(),
    lastRefreshedAt: null,
    exportedVersions: [],
    ...over,
  };
}

/**
 * @param p Promise expected to reject.
 * @returns The AppError.
 */
async function rejection(p: Promise<unknown>): Promise<AppError> {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error('expected rejection');
}

describe('CiExportService.repoCheck', () => {
  it('AC-10 AC-34 returns install mode with the secret status', async () => {
    const w = world();
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    expect(r.mode).toBe('install');
    expect(r.openrouter_secret).toBe('not_set');
  });
  it('AC-11 a missing token surfaces as the token error', async () => {
    const w = world();
    w.gh.failOn = 'token';
    const e = await rejection(w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' }));
    expect(e.details).toEqual({ reason: 'github_token_missing' });
  });
  it('AC-12 AC-135 unknown agent is not_found and GitHub errors pass through', async () => {
    const w = world();
    const e = await rejection(w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'other' }));
    expect(e.statusCode).toBe(404);
  });
  it('AC-13 a repo without push access is blocked', async () => {
    const w = world();
    w.gh.canPush = false;
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    expect([r.mode, r.blocked_reason]).toEqual(['blocked', 'no_push']);
  });
  it('AC-14 another installed agent blocks and is named', async () => {
    const w = world();
    w.setInstalled({ agentId: 'a2' });
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    expect(r.blocked_reason).toBe('other_agent_installed');
    expect(r.installed_agent).toEqual({ agent_id: 'a2', agent_name: 'Agent a2' });
  });
  it('AC-15 the same agent installed gives update mode', async () => {
    const w = world();
    w.setInstalled({});
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    expect(r.mode).toBe('update');
  });
});

describe('CiExportService.preview', () => {
  it('AC-17 AC-21 AC-24 lists files in order and marks the workflow editable', async () => {
    const w = world();
    const p = await w.svc.preview(WS, 'a1', INPUT);
    expect(p.files.map((f) => f.kind)).toEqual(['manifest', 'skill', 'memory', 'runner', 'workflow']);
    expect(p.files.find((f) => f.kind === 'skill')?.contents).toContain('### Skill: Rules');
    expect(p.base_branch).toBe('main');
    expect(p.violations).toEqual([]);
  });
  it('AC-24 reports an unbuilt runner without failing', async () => {
    const w = world(AGENT, { available: false, files: [] });
    const p = await w.svc.preview(WS, 'a1', INPUT);
    expect(p.runner).toEqual({ available: false, digest: null });
  });
  it('AC-138 AC-139 reject disabled, unsupported provider and target', async () => {
    const off = world({ ...AGENT, enabled: false });
    expect((await rejection(off.svc.preview(WS, 'a1', INPUT))).details).toEqual({ reason: 'agent_disabled' });
    const prov = world({ ...AGENT, provider: 'anthropic' as CiAgentConfig['provider'] });
    expect((await rejection(prov.svc.preview(WS, 'a1', INPUT))).details).toEqual({ reason: 'provider_not_supported' });
    const w = world();
    const e = await rejection(w.svc.preview(WS, 'a1', { ...INPUT, target: 'circle' }));
    expect(e.statusCode).toBe(422);
  });
  it('AC-140 reports violations of an edited workflow', async () => {
    const w = world();
    const p = await w.svc.preview(WS, 'a1', { ...INPUT, workflow: 'on: pull_request_target\njobs: {}\n' });
    expect(p.violations.map((v) => v.rule)).toContain('pull_request_target');
  });
  it('AC-141 another installed agent is a 409', async () => {
    const w = world();
    w.setInstalled({ agentId: 'a2' });
    const e = await rejection(w.svc.preview(WS, 'a1', INPUT));
    expect(e.statusCode).toBe(409);
  });
});

describe('CiExportService.install', () => {
  it('AC-42 AC-43 AC-44 AC-47 commits once to devdigest/ci, opens a PR and saves', async () => {
    const w = world();
    const r = await w.svc.install(WS, 'a1', INPUT);
    expect(w.calls.commits).toHaveLength(1);
    expect(w.calls.commits[0]?.[1].branch).toBe(CI_BRANCH);
    expect(w.calls.commits[0]?.[1].parentSha).toBe('main-sha');
    expect(w.calls.commits[0]?.[1].createBranch).toBe(true);
    expect(w.calls.opened[0]?.[1]).toMatchObject({ head: CI_BRANCH, base: 'main', title: CI_PR_TITLE });
    expect(w.saved).toHaveLength(1);
    expect(w.saved[0]?.exportedVersion.exported_at).toBe(FIXED.toISOString());
    expect(r.pr_url).toBe('https://github.com/acme/api/pull/9');
    expect(r.files.at(-1)?.path).toBe(CI_WORKFLOW_PATH);
  });
  it('AC-45 AC-46 an existing branch and open PR is reused', async () => {
    const w = world();
    w.gh.head = 'ci-head';
    w.gh.openPull = { number: 4, url: 'https://github.com/acme/api/pull/4' };
    const r = await w.svc.install(WS, 'a1', INPUT);
    expect(w.calls.commits[0]?.[1].parentSha).toBe('ci-head');
    expect(w.calls.commits[0]?.[1].createBranch).toBe(false);
    expect(w.calls.opened).toHaveLength(0);
    expect(r.pr_url).toBe('https://github.com/acme/api/pull/4');
  });
  it('AC-46 a branch without a PR gets a new PR', async () => {
    const w = world();
    w.gh.head = 'ci-head';
    await w.svc.install(WS, 'a1', INPUT);
    expect(w.calls.opened).toHaveLength(1);
  });
  it('AC-48 a GitHub failure leaves the store empty', async () => {
    const a = world();
    a.gh.failOn = 'commit';
    await rejection(a.svc.install(WS, 'a1', INPUT));
    expect(a.saved).toHaveLength(0);
    const b = world();
    b.gh.failOn = 'pull';
    await rejection(b.svc.install(WS, 'a1', INPUT));
    expect(b.saved).toHaveLength(0);
  });
  it('AC-141 another installed agent is a 409 with its name and nothing is written', async () => {
    const w = world();
    w.setInstalled({ agentId: 'a2' });
    const e = await rejection(w.svc.install(WS, 'a1', INPUT));
    expect([e.statusCode, e.details]).toEqual([409, { reason: 'other_agent_installed', agent_id: 'a2', agent_name: 'Agent a2' }]);
    expect(w.calls.commits).toHaveLength(0);
  });
  it('AC-142 a parallel install is a 409 with no second write', async () => {
    const w = world();
    let release!: () => void;
    w.gh.delay = new Promise<void>((r) => { release = r; });
    const first = w.svc.install(WS, 'a1', INPUT);
    await new Promise((r) => setTimeout(r, 5));
    const before = w.calls.all.length;
    const e = await rejection(w.svc.install(WS, 'a1', { ...INPUT, repo: 'ACME/api' }));
    expect([e.statusCode, e.details]).toEqual([409, { reason: 'install_in_progress' }]);
    expect(w.calls.all.length).toBe(before);
    release();
    await first;
    expect(w.calls.commits).toHaveLength(1);
    await w.svc.install(WS, 'a1', INPUT);
  });
  it('AC-143 a missing runner is runner_bundle_missing', async () => {
    const w = world(AGENT, { available: false, files: [] });
    const e = await rejection(w.svc.install(WS, 'a1', INPUT));
    expect([e.statusCode, e.details]).toEqual([422, { reason: 'runner_bundle_missing' }]);
  });
  it('AC-140 violations give 422 with details.violations and no write', async () => {
    const w = world();
    const e = await rejection(w.svc.install(WS, 'a1', { ...INPUT, workflow: 'on: pull_request_target\njobs: {}\n' }));
    expect(e.statusCode).toBe(422);
    expect((e.details as { violations: unknown[] }).violations.length).toBeGreaterThan(0);
    expect(w.calls.commits).toHaveLength(0);
  });
  it('AC-138 AC-139 AC-135 guard the agent before any GitHub call', async () => {
    const w = world({ ...AGENT, enabled: false });
    await rejection(w.svc.install(WS, 'a1', INPUT));
    expect((await rejection(world().svc.install(WS, 'zz', INPUT))).statusCode).toBe(404);
    expect((await rejection(world().svc.install(WS, 'a1', { ...INPUT, target: 'cli' }))).statusCode).toBe(422);
    expect(w.calls.all).toHaveLength(0);
  });
  it('AC-144 the workflow scope error reaches the caller and the store stays empty', async () => {
    const w = world();
    w.gh.failOn = 'scope';
    const e = await rejection(w.svc.install(WS, 'a1', INPUT));
    expect([e.statusCode, e.details]).toEqual([422, { reason: 'github_workflow_scope_missing' }]);
    expect(w.saved).toHaveLength(0);
  });
  it('AC-155 a rename deletes the old manifest', async () => {
    const w = world();
    const old = '.devdigest/agents/old-name.yaml';
    w.setInstalled({
      exportedVersions: [{
        exported_at: 'x', agent_version: 1, workflow_version: 1, post_as: 'github_review', triggers: ['opened', 'synchronize'],
        runner_digest: null, generated_workflow_blob_sha: 'x', manifest_path: old, files: [],
      }],
    });
    w.gh.existing.add(old);
    await w.svc.install(WS, 'a1', INPUT);
    expect(w.calls.commits[0]?.[1].deletePaths).toEqual([old]);
  });
});

describe('CiExportService.zip', () => {
  it('AC-51 AC-52 builds devdigest-ci-<slug>.zip without GitHub or store writes', async () => {
    const w = world();
    const z = await w.svc.zip(WS, 'a1', INPUT);
    expect(z.fileName).toBe('devdigest-ci-code-reviewer.zip');
    expect(new TextDecoder().decode(z.bytes)).toContain(CI_WORKFLOW_PATH);
    expect(w.calls.all).toHaveLength(0);
    expect(w.saved).toHaveLength(0);
    expect(w.zipCalls).toBe(1);
  });
  it('AC-143 AC-140 reject a missing runner and violations', async () => {
    const a = world(AGENT, { available: false, files: [] });
    expect((await rejection(a.svc.zip(WS, 'a1', INPUT))).details).toEqual({ reason: 'runner_bundle_missing' });
    const b = world();
    const e = await rejection(b.svc.zip(WS, 'a1', { ...INPUT, workflow: 'on: pull_request_target\njobs: {}\n' }));
    expect((e.details as { violations: unknown[] }).violations.length).toBeGreaterThan(0);
  });
  it('AC-162 rejects a workflow over 20000 characters', async () => {
    const e = await rejection(world().svc.zip(WS, 'a1', { ...INPUT, workflow: 'x'.repeat(20001) }));
    expect(e.statusCode).toBe(422);
  });
});

describe('CiExportService dot-segment repositories', () => {
  const BAD = ['../..', 'acme/..', './api'];

  it('rejects an owner/name with a . or .. segment before any GitHub call (repoCheck, preview, install, zip)', async () => {
    for (const repo of BAD) {
      const w = world();
      const input = { ...INPUT, repo };
      const errors = [
        await rejection(w.svc.repoCheck(WS, { repo, agent_id: 'a1' })),
        await rejection(w.svc.preview(WS, 'a1', input)),
        await rejection(w.svc.install(WS, 'a1', input)),
        await rejection(w.svc.zip(WS, 'a1', input)),
      ];
      for (const e of errors) {
        /** Each entry point answers 422 with the repo_invalid reason. */
        expect(e.details).toEqual({ reason: 'repo_invalid' });
      }
      /** The name never reaches the GitHub adapter. */
      expect(w.calls.all).toHaveLength(0);
    }
  });
});
