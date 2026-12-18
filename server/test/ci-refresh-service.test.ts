import { describe, expect, it } from 'vitest';
import type { CiExportedVersion, CiRepoInfo, CiResultArtifact, RunTrace } from '@devdigest/shared';
import { CiRefreshService } from '../src/modules/ci/application/refresh-service.js';
import type {
  CiArtifactReader,
  CiGitHub,
  CiRunWrite,
  CiStore,
  InstallationRecord,
  ResultArtifactFetch,
  StoredAttempt,
  WorkflowRunMeta,
} from '../src/modules/ci/application/ports.js';
import { CI_RESULT_FILE, CI_RUN_REASONS, CI_WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import { AppError, ExternalServiceError, NotFoundError } from '../src/platform/errors.js';

const SHA = 'a'.repeat(40);
const NOW = new Date('2026-12-18T12:00:00.000Z');
const WS = 'ws-1';

const enc = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

const artifact = (over: Partial<CiResultArtifact> = {}): CiResultArtifact =>
  ({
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
  }) as CiResultArtifact;

const exported: CiExportedVersion = {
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
    { path: CI_WORKFLOW_PATH, blob_sha: 'w1' },
  ],
};
const goodShas = () => new Map([['.devdigest/agents/a.yaml', 'm1'], [CI_WORKFLOW_PATH, 'w1']]);

const installation = (over: Partial<InstallationRecord> = {}): InstallationRecord => ({
  id: 'inst-1',
  workspaceId: WS,
  agentId: 'agent-1',
  repo: 'o/r',
  githubRepoId: 11,
  targetType: 'gha',
  baseBranch: 'main',
  branch: 'devdigest/ci',
  prNumber: 7,
  prUrl: 'https://github.com/o/r/pull/7',
  status: 'pending',
  postAs: 'github_review',
  triggers: ['opened'],
  agentVersion: 2,
  workflowVersion: 1,
  openrouterSecret: 'unknown',
  installedAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
  lastRefreshedAt: null,
  exportedVersions: [exported],
  ...over,
});

const meta = (over: Partial<WorkflowRunMeta> = {}): WorkflowRunMeta => ({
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

/** In-memory CiStore that records writes; `failReplaceOn` makes the nth replaceRun call throw. */
class FakeStore {
  installs: InstallationRecord[] = [];
  runs = new Map<number, CiRunWrite>();
  agentRuns = new Map<string, unknown>();
  traces = new Map<string, RunTrace>();
  refreshStates: { id: string; repo: string; status: string; secret: string }[] = [];
  replaceCalls = 0;
  failReplaceOn: number | null = null;
  private nextId = 1;

  installationsOfAgent = async (_ws: string, agentId: string) => this.installs.filter((i) => i.agentId === agentId);
  installationsOfWorkspace = async () => this.installs;
  saveRefreshState = async (
    _ws: string,
    id: string,
    input: { repo: string; status: string; openrouterSecret: string },
  ) => {
    this.refreshStates.push({ id, repo: input.repo, status: input.status, secret: input.openrouterSecret });
  };
  storedAttempts = async (_ws: string, ids: number[]) => {
    const out = new Map<number, StoredAttempt>();
    for (const id of ids) {
      const row = this.runs.get(id);
      if (row) {
        out.set(id, {
          githubRunId: id,
          runAttempt: row.runAttempt,
          status: row.status,
          verification: row.verification,
          agentRunId: row.agentRunId,
          final: row.status !== 'running',
        });
      }
    }
    return out;
  };
  replaceRun = async (_ws: string, run: CiRunWrite) => {
    this.replaceCalls += 1;
    if (this.failReplaceOn === this.replaceCalls) throw new Error('store failure');
    this.runs.set(run.githubRunId, run);
  };
  removeRun = async (_ws: string, id: number) => {
    this.runs.delete(id);
  };
  insertCiAgentRun = async (_ws: string, run: unknown) => {
    const id = `ar-new-${this.nextId++}`;
    this.agentRuns.set(id, run);
    return id;
  };
  saveCiTrace = async (id: string, trace: RunTrace) => {
    this.traces.set(id, trace);
  };
  deleteAgentRun = async (_ws: string, id: string) => {
    this.agentRuns.delete(id);
  };
}

interface RepoFixture {
  info: CiRepoInfo;
  workflowOnDefault: boolean;
  pr: 'open' | 'closed';
  runs: WorkflowRunMeta[];
  artifacts: Map<number, ResultArtifactFetch>;
  shas: Map<string, string>;
  failWith?: Error;
}

const repoFixture = (over: Partial<RepoFixture> = {}): RepoFixture => ({
  info: { full_name: 'o/r', github_repo_id: 11, default_branch: 'main', private: false, can_push: true },
  workflowOnDefault: true,
  pr: 'closed',
  runs: [],
  artifacts: new Map(),
  shas: goodShas(),
  ...over,
});

class FakeGitHub {
  calls: string[] = [];
  listArgs: { repo: string; createdFrom: string; perPage: number }[] = [];
  blobCalls = 0;
  constructor(readonly repos: Map<number, RepoFixture>) {}

  private byName(repo: string): RepoFixture {
    for (const f of this.repos.values()) if (f.info.full_name === repo) return f;
    throw new Error(`unknown repo ${repo}`);
  }
  getRepoById = async (id: number) => {
    this.calls.push(`getRepoById:${id}`);
    const f = this.repos.get(id);
    if (!f) throw new Error('unknown id');
    if (f.failWith) throw f.failWith;
    return f.info;
  };
  fileExists = async (repo: string) => this.byName(repo).workflowOnDefault;
  pullState = async (repo: string) => this.byName(repo).pr;
  secretStatus = async () => 'present' as const;
  listWorkflowRuns = async (repo: string, _file: string, input: { createdFrom: string; perPage: number }) => {
    this.listArgs.push({ repo, ...input });
    return this.byName(repo).runs;
  };
  fetchResultArtifact = async (repo: string, runId: number): Promise<ResultArtifactFetch> =>
    this.byName(repo).artifacts.get(runId) ?? { kind: 'absent' };
  blobShasAt = async (repo: string) => {
    this.blobCalls += 1;
    return this.byName(repo).shas;
  };
}

/** Treats the zip bytes as the file itself; empty bytes make the reader throw (corrupt zip). */
const fakeArtifacts: CiArtifactReader = {
  list: (bytes) => {
    if (bytes.byteLength === 0) throw new Error('corrupt zip');
    return [{ name: CI_RESULT_FILE, size: bytes.byteLength }];
  },
  read: (bytes) => bytes,
};

const setup = (fixtures: [number, RepoFixture][], installs: InstallationRecord[]) => {
  const store = new FakeStore();
  store.installs = installs;
  const github = new FakeGitHub(new Map(fixtures));
  const service = new CiRefreshService({
    store: store as unknown as CiStore,
    uow: { run: (work) => work(store as unknown as CiStore) },
    agents: {
      get: async (_ws, id) => (id === 'agent-1' ? ({ id } as never) : undefined),
      namesOf: async () => new Map([['agent-1', 'Reviewer']]),
    },
    github: async () => github as unknown as CiGitHub,
    artifacts: fakeArtifacts,
    now: () => NOW,
  });
  return { store, github, service };
};

const verifiedFixture = (over: Partial<RepoFixture> = {}) =>
  repoFixture({
    runs: [meta()],
    artifacts: new Map([[900, { kind: 'zip', bytes: enc(artifact()) }]]),
    ...over,
  });

describe('CiRefreshService', () => {
  /** AC-79, AC-80, AC-81: status, renamed repo and secret status are saved. */
  it('AC-79 AC-80 AC-81 saves status, the new repo name and the secret status', async () => {
    const fx = repoFixture({ info: { ...repoFixture().info, full_name: 'o/renamed' } });
    const { store, service } = setup([[11, fx]], [installation()]);
    await service.refresh(WS);
    /** The workflow is on the default branch, so the installation is active under its new name. */
    expect(store.refreshStates).toEqual([{ id: 'inst-1', repo: 'o/renamed', status: 'active', secret: 'present' }]);
  });

  /** AC-82: lists 30 runs created since installation, and skips a stored final attempt. */
  it('AC-82 lists 30 runs from installed_at and skips final stored attempts', async () => {
    const { store, github, service } = setup([[11, verifiedFixture()]], [installation()]);
    await service.refresh(WS);
    const first = store.replaceCalls;
    await service.refresh(WS);
    /** Both calls ask for the same window, and the second writes nothing. */
    expect(github.listArgs).toEqual([
      { repo: 'o/r', createdFrom: '2026-12-17T00:00:00.000Z', perPage: 30 },
      { repo: 'o/r', createdFrom: '2026-12-17T00:00:00.000Z', perPage: 30 },
    ]);
    /** the second refresh stores nothing new for a run whose final attempt is already stored */
    expect(store.replaceCalls).toBe(first);
  });

  /** AC-83: an unfinished run is stored as running. */
  it('AC-83 stores a queued run as running', async () => {
    const fx = repoFixture({ runs: [meta({ status: 'queued', conclusion: null })] });
    const { store, service } = setup([[11, fx]], [installation()]);
    const result = await service.refresh(WS);
    /** One running row, counted once. */
    expect(store.runs.get(900)?.status).toBe('running');
    /** the unfinished run is counted once as running */
    expect(result.running).toBe(1);
  });

  /** AC-84: skipped runs and successful runs without a file leave no row. */
  it('AC-84 removes skipped runs and successful runs without a result file', async () => {
    const fx = repoFixture({
      runs: [meta({ id: 1, conclusion: 'skipped' }), meta({ id: 2, conclusion: 'success' })],
    });
    const { store, service } = setup([[11, fx]], [installation()]);
    await service.refresh(WS);
    /** Neither run is stored. */
    expect(store.runs.size).toBe(0);
  });

  /** AC-85, AC-86: cancelled, missing and expired files are Failed with fixed reasons. */
  it('AC-85 AC-86 fails cancelled, failed-without-file and expired runs with the spec reasons', async () => {
    const fx = repoFixture({
      runs: [
        meta({ id: 1, conclusion: 'cancelled' }),
        meta({ id: 2, conclusion: 'failure' }),
        meta({ id: 3, conclusion: 'success' }),
      ],
      artifacts: new Map([[3, { kind: 'expired' }]]),
    });
    const { store, service } = setup([[11, fx]], [installation()]);
    const result = await service.refresh(WS);
    /** Each reason is the verbatim spec text and the failed counter is 3. */
    expect(store.runs.get(1)?.reason).toBe(CI_RUN_REASONS.cancelled);
    /** a failed run without a result file fails with the no-result-file reason */
    expect(store.runs.get(2)?.reason).toBe(CI_RUN_REASONS.noResultFile);
    /** an expired result file fails with the expired reason */
    expect(store.runs.get(3)?.reason).toBe(CI_RUN_REASONS.resultExpired);
    /** three failed runs are counted as failed */
    expect(result.failed).toBe(3);
  });

  /** AC-87: too large, corrupt zip and malformed JSON are Unverified "Invalid result file". */
  it('AC-87 marks too large, corrupt and malformed result files Unverified', async () => {
    const fx = repoFixture({
      runs: [meta({ id: 1 }), meta({ id: 2 }), meta({ id: 3 })],
      artifacts: new Map<number, ResultArtifactFetch>([
        [1, { kind: 'too_large' }],
        [2, { kind: 'zip', bytes: new Uint8Array() }],
        [3, { kind: 'zip', bytes: new TextEncoder().encode('{nope') }],
      ]),
    });
    const { store, service } = setup([[11, fx]], [installation()]);
    const result = await service.refresh(WS);
    /** All three share the invalid-file reason and the unverified counter. */
    for (const id of [1, 2, 3]) {
      /** each invalid result file is marked unverified */
      expect(store.runs.get(id)?.verification).toBe('unverified');
      /** each invalid result file carries the invalid-result-file reason */
      expect(store.runs.get(id)?.reason).toBe(CI_RUN_REASONS.invalidResultFile);
    }
    /** three invalid files are counted as unverified */
    expect(result.unverified).toBe(3);
  });

  /** AC-88: a metadata mismatch is Unverified and GitHub blobs are never read. */
  it('AC-88 marks a metadata mismatch Unverified without reading blobs', async () => {
    const fx = verifiedFixture({
      artifacts: new Map([[900, { kind: 'zip', bytes: enc(artifact({ pr_number: 99 })) }]]),
    });
    const { store, github, service } = setup([[11, fx]], [installation()]);
    await service.refresh(WS);
    /** The reason names the pull request check; no blob call was made. */
    expect(store.runs.get(900)?.verification).toBe('unverified');
    /** the unverified reason names the mismatched pull request */
    expect(store.runs.get(900)?.reason).toContain('Pull request');
    /** GitHub blobs are not read when metadata already mismatches */
    expect(github.blobCalls).toBe(0);
  });

  /** AC-89: a file that differs at the head commit is Unverified and names the path. */
  it('AC-89 marks a differing exported file Unverified', async () => {
    const fx = verifiedFixture({ shas: new Map([['.devdigest/agents/a.yaml', 'zzz'], [CI_WORKFLOW_PATH, 'w1']]) });
    const { store, service } = setup([[11, fx]], [installation()]);
    await service.refresh(WS);
    /** The reason names the first differing path. */
    expect(store.runs.get(900)?.reason).toBe('.devdigest/agents/a.yaml differs from the exported version');
  });

  /** AC-90: a verified run writes ci_runs, agent_runs and a trace together. */
  it('AC-90 stores a verified run with an agent run and a trace', async () => {
    const { store, service } = setup([[11, verifiedFixture()]], [installation()]);
    const result = await service.refresh(WS);
    const row = store.runs.get(900);
    /** The row links the new agent run, which has a trace, and is counted as ingested. */
    expect(row?.verification).toBe('verified');
    /** the verified row links a new agent run */
    expect(row?.agentRunId).toMatch(/^ar-new-/);
    /** the agent run of a verified row has a stored trace */
    expect(store.traces.has(row?.agentRunId ?? '')).toBe(true);
    /** the verified run is counted as ingested */
    expect(result.ingested).toBe(1);
  });

  /** AC-93, D17: a retry keeps the old agent run while running and replaces it when final. */
  it('AC-93 replaces the earlier attempt agent run once the retry is final', async () => {
    const { store, github, service } = setup([[11, verifiedFixture()]], [installation()]);
    await service.refresh(WS);
    const firstAgentRun = store.runs.get(900)?.agentRunId ?? '';
    const fx = github.repos.get(11)!;
    fx.runs = [meta({ attempt: 2, status: 'in_progress', conclusion: null })];
    await service.refresh(WS);
    /** While attempt 2 runs, the row is running and still points at the old agent run. */
    expect(store.runs.get(900)?.status).toBe('running');
    /** while the retry runs, the row keeps the earlier agent run */
    expect(store.runs.get(900)?.agentRunId).toBe(firstAgentRun);
    /** the earlier agent run is not deleted while the retry runs */
    expect(store.agentRuns.has(firstAgentRun)).toBe(true);
    fx.runs = [meta({ attempt: 2 })];
    fx.artifacts = new Map([[900, { kind: 'zip', bytes: enc(artifact({ run_attempt: 2 })) }]]);
    await service.refresh(WS);
    /** Once final, the old agent run is deleted and a new one is linked. */
    expect(store.agentRuns.has(firstAgentRun)).toBe(false);
    /** the final retry row records attempt 2 */
    expect(store.runs.get(900)?.runAttempt).toBe(2);
    /** the final retry row links a new agent run */
    expect(store.runs.get(900)?.agentRunId).not.toBe(firstAgentRun);
    /** only the new agent run remains stored */
    expect(store.agentRuns.size).toBe(1);
  });

  /** AC-94: a store failure on the 2nd run keeps the 1st and surfaces the error. */
  it('AC-94 keeps earlier runs when the store fails on a later one', async () => {
    const fx = repoFixture({
      runs: [meta({ id: 1, status: 'queued', conclusion: null }), meta({ id: 2, status: 'queued', conclusion: null })],
    });
    const { store, service } = setup([[11, fx]], [installation()]);
    store.failReplaceOn = 2;
    /** The refresh rejects with the store error. */
    await expect(service.refresh(WS)).rejects.toThrow('store failure');
    /** The first run stays stored. */
    expect(store.runs.has(1)).toBe(true);
    /** the run after the failing one is not stored */
    expect(store.runs.has(2)).toBe(false);
  });

  /** AC-95: a missing repository is reported and the next installation is still refreshed. */
  it('AC-95 reports not_found and continues with the next installation', async () => {
    const gone = repoFixture({ failWith: new NotFoundError('gone', { reason: 'repo_not_found' }) });
    const ok = repoFixture({
      info: { full_name: 'o/two', github_repo_id: 12, default_branch: 'main', private: false, can_push: true },
    });
    const { store, service } = setup(
      [
        [11, gone],
        [12, ok],
      ],
      [installation(), installation({ id: 'inst-2', githubRepoId: 12, repo: 'o/two' })],
    );
    const result = await service.refresh(WS);
    /** One error for the first repo; the second was refreshed. */
    expect(result.errors.map((e) => [e.repo, e.code])).toEqual([['o/r', 'not_found']]);
    /** only the refreshable installation is stored as refreshed */
    expect(store.refreshStates.map((s) => s.id)).toEqual(['inst-2']);
    /** both installations are counted as checked */
    expect(result.installations_checked).toBe(2);
  });

  /** AC-96: rate limit on the 2nd installation keeps the 1st data and leaves the 3rd untouched. */
  it('AC-96 stops at a rate limit and keeps what was gathered', async () => {
    const mk = (id: number, name: string, extra: Partial<RepoFixture> = {}) =>
      repoFixture({
        info: { full_name: name, github_repo_id: id, default_branch: 'main', private: false, can_push: true },
        ...extra,
      });
    const limited = new ExternalServiceError('limited', { reason: 'rate_limited', retry_at: '2026-12-18T13:00:00.000Z' });
    const { store, github, service } = setup(
      [
        [11, mk(11, 'o/r', { runs: [meta({ status: 'queued', conclusion: null })] })],
        [12, mk(12, 'o/two', { failWith: limited })],
        [13, mk(13, 'o/three')],
      ],
      [
        installation(),
        installation({ id: 'inst-2', githubRepoId: 12, repo: 'o/two' }),
        installation({ id: 'inst-3', githubRepoId: 13, repo: 'o/three' }),
      ],
    );
    const result = await service.refresh(WS);
    /** First installation's run stays, the error carries retry_at, the third was never called. */
    expect(store.runs.has(900)).toBe(true);
    /** the rate limit error carries the code, message and retry_at */
    expect(result.errors).toEqual([
      { repo: 'o/two', code: 'rate_limited', message: 'limited', retry_at: '2026-12-18T13:00:00.000Z' },
    ]);
    /** the installation after the rate limit is never fetched */
    expect(github.calls).not.toContain('getRepoById:13');
  });

  /** AC-97: the second refresh of a workspace starts only after the first finished. */
  it('AC-97 serializes refreshes per workspace', async () => {
    const { github, service } = setup([[11, repoFixture()]], [installation()]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = github.getRepoById;
    let first = true;
    github.getRepoById = async (id: number) => {
      github.calls.push(`enter:${id}`);
      if (first) {
        first = false;
        await gate;
      }
      return original(id);
    };
    const p1 = service.refresh(WS);
    const p2 = service.refresh(WS);
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    /** Only the first refresh reached GitHub while the gate is closed. */
    expect(github.calls.filter((c) => c.startsWith('enter:'))).toHaveLength(1);
    release();
    await Promise.all([p1, p2]);
    /** After the gate opens, the second refresh ran too. */
    expect(github.calls.filter((c) => c.startsWith('enter:'))).toHaveLength(2);
  });

  /** AC-99, AC-135: the result carries the clock and counters; a foreign agent id is 404. */
  it('AC-99 AC-135 returns counters with refreshed_at and rejects an unknown agent', async () => {
    const { service } = setup([[11, repoFixture()]], [installation()]);
    const result = await service.refresh(WS, { agent_id: 'agent-1' });
    /** Counters are zero and the time is the injected clock. */
    expect(result).toEqual({
      refreshed_at: NOW.toISOString(),
      installations_checked: 1,
      ingested: 0,
      unverified: 0,
      failed: 0,
      running: 0,
      errors: [],
    });
    /** An agent outside the workspace gives 404. */
    await expect(service.refresh(WS, { agent_id: 'foreign' })).rejects.toBeInstanceOf(AppError);
    /** a foreign agent id is a 404 AppError */
    await expect(service.refresh(WS, { agent_id: 'foreign' })).rejects.toMatchObject({ statusCode: 404 });
  });
});

