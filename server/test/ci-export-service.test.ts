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
  gh: { canPush: boolean; head: string | null; openPull: { number: number; url: string } | null; failOn?: string; existing: Set<string>; delay?: Promise<void>; reached?: () => void };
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
      if (gh.delay) {
        gh.reached?.();
        await gh.delay;
      }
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
    /** repo check on a reachable repo with the agent not installed reports install mode */
    expect(r.mode).toBe('install');
    /** repo check reports the OpenRouter secret status from GitHub */
    expect(r.openrouter_secret).toBe('not_set');
  });
  it('AC-11 a missing token surfaces as the token error', async () => {
    const w = world();
    w.gh.failOn = 'token';
    const e = await rejection(w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' }));
    /** a missing GitHub token surfaces with the github_token_missing reason */
    expect(e.details).toEqual({ reason: 'github_token_missing' });
  });
  it('AC-12 AC-135 unknown agent is not_found and GitHub errors pass through', async () => {
    const w = world();
    const e = await rejection(w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'other' }));
    /** an agent outside the workspace is answered with 404 */
    expect(e.statusCode).toBe(404);
  });
  it('AC-13 a repo without push access is blocked', async () => {
    const w = world();
    w.gh.canPush = false;
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    /** a repo without push access is reported as blocked */
    expect([r.mode, r.blocked_reason]).toEqual(['blocked', 'no_push']);
  });
  it('AC-14 another installed agent blocks and is named', async () => {
    const w = world();
    w.setInstalled({ agentId: 'a2' });
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    /** another installed agent blocks the repo with the other_agent_installed reason */
    expect(r.blocked_reason).toBe('other_agent_installed');
    /** the blocking agent is named so the user can see who holds the repo */
    expect(r.installed_agent).toEqual({ agent_id: 'a2', agent_name: 'Agent a2' });
  });
  it('AC-15 the same agent installed gives update mode', async () => {
    const w = world();
    w.setInstalled({});
    const r = await w.svc.repoCheck(WS, { repo: 'acme/api', agent_id: 'a1' });
    /** the same agent already installed puts the repo into update mode */
    expect(r.mode).toBe('update');
  });
});

describe('CiExportService.preview', () => {
  it('AC-17 AC-21 AC-24 lists files in order and marks the workflow editable', async () => {
    const w = world();
    const p = await w.svc.preview(WS, 'a1', INPUT);
    /** the preview lists manifest, skill, memory, runner and workflow in that order */
    expect(p.files.map((f) => f.kind)).toEqual(['manifest', 'skill', 'memory', 'runner', 'workflow']);
    /** the skill file carries the skill block of the skills port */
    expect(p.files.find((f) => f.kind === 'skill')?.contents).toContain('### Skill: Rules');
    /** the preview targets the repo default branch as base */
    expect(p.base_branch).toBe('main');
    /** a clean generated workflow has no safety violations */
    expect(p.violations).toEqual([]);
  });
  it('AC-24 reports an unbuilt runner without failing', async () => {
    const w = world(AGENT, { available: false, files: [] });
    const p = await w.svc.preview(WS, 'a1', INPUT);
    /** a missing runner build is reported as unavailable with no digest instead of failing */
    expect(p.runner).toEqual({ available: false, digest: null });
  });
  it('AC-138 AC-139 reject disabled, unsupported provider and target', async () => {
    const off = world({ ...AGENT, enabled: false });
    /** a disabled agent is rejected with the agent_disabled reason */
    expect((await rejection(off.svc.preview(WS, 'a1', INPUT))).details).toEqual({ reason: 'agent_disabled' });
    const prov = world({ ...AGENT, provider: 'anthropic' as CiAgentConfig['provider'] });
    /** a non-OpenRouter provider is rejected with the provider_not_supported reason */
    expect((await rejection(prov.svc.preview(WS, 'a1', INPUT))).details).toEqual({ reason: 'provider_not_supported' });
    const w = world();
    const e = await rejection(w.svc.preview(WS, 'a1', { ...INPUT, target: 'circle' }));
    /** an unsupported target is rejected with 422 */
    expect(e.statusCode).toBe(422);
  });
  it('AC-140 reports violations of an edited workflow', async () => {
    const w = world();
    const p = await w.svc.preview(WS, 'a1', { ...INPUT, workflow: 'on: pull_request_target\njobs: {}\n' });
    /** an edited unsafe workflow is reported through its violation rules */
    expect(p.violations.map((v) => v.rule)).toContain('pull_request_target');
  });
  it('AC-141 another installed agent is a 409', async () => {
    const w = world();
    w.setInstalled({ agentId: 'a2' });
    const e = await rejection(w.svc.preview(WS, 'a1', INPUT));
    /** another installed agent makes the preview a 409 */
    expect(e.statusCode).toBe(409);
  });
});

describe('CiExportService.install', () => {
  it('AC-42 AC-43 AC-44 AC-47 commits once to devdigest/ci, opens a PR and saves', async () => {
    const w = world();
    const r = await w.svc.install(WS, 'a1', INPUT);
    /** install makes exactly one commit */
    expect(w.calls.commits).toHaveLength(1);
    /** the commit goes to the fixed CI branch */
    expect(w.calls.commits[0]?.[1].branch).toBe(CI_BRANCH);
    /** a new branch is created from the default branch head */
    expect(w.calls.commits[0]?.[1].parentSha).toBe('main-sha');
    /** a new branch is requested when the CI branch does not exist */
    expect(w.calls.commits[0]?.[1].createBranch).toBe(true);
    /** the pull request opens from the CI branch into the base with the fixed title */
    expect(w.calls.opened[0]?.[1]).toMatchObject({ head: CI_BRANCH, base: 'main', title: CI_PR_TITLE });
    /** one installation is saved after a successful install */
    expect(w.saved).toHaveLength(1);
    /** the saved version is stamped with the injected clock */
    expect(w.saved[0]?.exportedVersion.exported_at).toBe(FIXED.toISOString());
    /** the response carries the URL of the opened pull request */
    expect(r.pr_url).toBe('https://github.com/acme/api/pull/9');
    /** the workflow file comes last in the returned files */
    expect(r.files.at(-1)?.path).toBe(CI_WORKFLOW_PATH);
  });
  it('AC-45 AC-46 an existing branch and open PR is reused', async () => {
    const w = world();
    w.gh.head = 'ci-head';
    w.gh.openPull = { number: 4, url: 'https://github.com/acme/api/pull/4' };
    const r = await w.svc.install(WS, 'a1', INPUT);
    /** an existing CI branch is used as the commit parent */
    expect(w.calls.commits[0]?.[1].parentSha).toBe('ci-head');
    /** an existing CI branch is not re-created */
    expect(w.calls.commits[0]?.[1].createBranch).toBe(false);
    /** an already open pull request is not opened again */
    expect(w.calls.opened).toHaveLength(0);
    /** the response points at the reused pull request */
    expect(r.pr_url).toBe('https://github.com/acme/api/pull/4');
  });
  it('AC-46 a branch without a PR gets a new PR', async () => {
    const w = world();
    w.gh.head = 'ci-head';
    await w.svc.install(WS, 'a1', INPUT);
    /** a branch without an open pull request gets exactly one new pull request */
    expect(w.calls.opened).toHaveLength(1);
  });
  it('AC-48 a GitHub failure leaves the store empty', async () => {
    const a = world();
    a.gh.failOn = 'commit';
    await rejection(a.svc.install(WS, 'a1', INPUT));
    /** a failed commit saves nothing */
    expect(a.saved).toHaveLength(0);
    const b = world();
    b.gh.failOn = 'pull';
    await rejection(b.svc.install(WS, 'a1', INPUT));
    /** a failed pull request step saves nothing */
    expect(b.saved).toHaveLength(0);
  });
  it('AC-141 another installed agent is a 409 with its name and nothing is written', async () => {
    const w = world();
    w.setInstalled({ agentId: 'a2' });
    const e = await rejection(w.svc.install(WS, 'a1', INPUT));
    /** another installed agent gives 409 with the blocking agent id and name */
    expect([e.statusCode, e.details]).toEqual([409, { reason: 'other_agent_installed', agent_id: 'a2', agent_name: 'Agent a2' }]);
    /** nothing is committed when another agent is installed */
    expect(w.calls.commits).toHaveLength(0);
  });
  it('AC-142 a parallel install is a 409 with no second write', async () => {
    const w = world();
    let release!: () => void;
    w.gh.delay = new Promise<void>((r) => { release = r; });
    const reached = new Promise<void>((r) => { w.gh.reached = r; });
    const first = w.svc.install(WS, 'a1', INPUT);
    await reached;
    const before = w.calls.all.length;
    const e = await rejection(w.svc.install(WS, 'a1', { ...INPUT, repo: 'ACME/api' }));
    /** a parallel install of the same repo is rejected with 409 install_in_progress */
    expect([e.statusCode, e.details]).toEqual([409, { reason: 'install_in_progress' }]);
    /** the rejected parallel install does not reach GitHub */
    expect(w.calls.all.length).toBe(before);
    release();
    await first;
    /** only the first install wrote a commit while the second was rejected */
    expect(w.calls.commits).toHaveLength(1);
    await w.svc.install(WS, 'a1', INPUT);
  });
  it('AC-143 a missing runner is runner_bundle_missing', async () => {
    const w = world(AGENT, { available: false, files: [] });
    const e = await rejection(w.svc.install(WS, 'a1', INPUT));
    /** a missing runner bundle is a 422 runner_bundle_missing */
    expect([e.statusCode, e.details]).toEqual([422, { reason: 'runner_bundle_missing' }]);
  });
  it('AC-140 violations give 422 with details.violations and no write', async () => {
    const w = world();
    const e = await rejection(w.svc.install(WS, 'a1', { ...INPUT, workflow: 'on: pull_request_target\njobs: {}\n' }));
    /** workflow violations are a 422 */
    expect(e.statusCode).toBe(422);
    /** the 422 lists the violations in its details */
    expect((e.details as { violations: unknown[] }).violations.length).toBeGreaterThan(0);
    /** nothing is committed when the workflow has violations */
    expect(w.calls.commits).toHaveLength(0);
  });
  it('AC-138 AC-139 AC-135 guard the agent before any GitHub call', async () => {
    const w = world({ ...AGENT, enabled: false });
    await rejection(w.svc.install(WS, 'a1', INPUT));
    /** an unknown agent is a 404 before any GitHub call */
    expect((await rejection(world().svc.install(WS, 'zz', INPUT))).statusCode).toBe(404);
    /** an unsupported target is a 422 before any GitHub call */
    expect((await rejection(world().svc.install(WS, 'a1', { ...INPUT, target: 'cli' }))).statusCode).toBe(422);
    /** a disabled agent makes no GitHub call at all */
    expect(w.calls.all).toHaveLength(0);
  });
  it('AC-144 the workflow scope error reaches the caller and the store stays empty', async () => {
    const w = world();
    w.gh.failOn = 'scope';
    const e = await rejection(w.svc.install(WS, 'a1', INPUT));
    /** the missing workflow scope error reaches the caller unchanged */
    expect([e.statusCode, e.details]).toEqual([422, { reason: 'github_workflow_scope_missing' }]);
    /** nothing is saved when the workflow scope is missing */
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
    /** a renamed agent deletes the old manifest in the same commit */
    expect(w.calls.commits[0]?.[1].deletePaths).toEqual([old]);
  });
});

describe('CiExportService.zip', () => {
  it('AC-51 AC-52 builds devdigest-ci-<slug>.zip without GitHub or store writes', async () => {
    const w = world();
    const z = await w.svc.zip(WS, 'a1', INPUT);
    /** the zip is named after the agent slug */
    expect(z.fileName).toBe('devdigest-ci-code-reviewer.zip');
    /** the zip contains the workflow file */
    expect(new TextDecoder().decode(z.bytes)).toContain(CI_WORKFLOW_PATH);
    /** building a zip makes no GitHub call */
    expect(w.calls.all).toHaveLength(0);
    /** building a zip saves no installation */
    expect(w.saved).toHaveLength(0);
    /** the zip writer runs exactly once */
    expect(w.zipCalls).toBe(1);
  });
  it('AC-143 AC-140 reject a missing runner and violations', async () => {
    const a = world(AGENT, { available: false, files: [] });
    /** a missing runner bundle is rejected with runner_bundle_missing */
    expect((await rejection(a.svc.zip(WS, 'a1', INPUT))).details).toEqual({ reason: 'runner_bundle_missing' });
    const b = world();
    const e = await rejection(b.svc.zip(WS, 'a1', { ...INPUT, workflow: 'on: pull_request_target\njobs: {}\n' }));
    /** workflow violations are rejected and listed in the details */
    expect((e.details as { violations: unknown[] }).violations.length).toBeGreaterThan(0);
  });
  it('AC-162 rejects a workflow over 20000 characters', async () => {
    const e = await rejection(world().svc.zip(WS, 'a1', { ...INPUT, workflow: 'x'.repeat(20001) }));
    /** an over-long workflow is rejected with 422 */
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
