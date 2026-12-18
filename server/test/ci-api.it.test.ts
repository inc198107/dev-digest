import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { serializerCompiler, validatorCompiler, hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { CiResultArtifact } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { AppError, ExternalServiceError } from '../src/platform/errors.js';
import ciRoutes from '../src/modules/ci/routes.js';
import { CI_RESULT_FILE, CI_WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import { gitBlobSha } from '../src/modules/ci/domain/hashing.js';
import { DrizzleCiStore } from '../src/modules/ci/infrastructure/repository.js';
import { DrizzleCiUnitOfWork } from '../src/modules/ci/infrastructure/unit-of-work.js';
import { FflateZipWriter } from '../src/modules/ci/infrastructure/zip-writer.js';
import type {
  CiAgentConfig,
  CiGitHub,
  CiPorts,
  WorkflowRunMeta,
} from '../src/modules/ci/application/ports.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[ci-api] Docker not available, skipping integration tests.');
}

const FIXED = new Date('2026-12-18T10:00:00.000Z');
const REPO = 'acme/api';
const GITHUB_REPO_ID = 4242;
const PR_NUMBER = 9;
const HEAD_SHA = 'e'.repeat(40);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const INSTALL_BODY = { repo: REPO, target: 'gha', post_as: 'github_review', triggers: ['opened', 'synchronize'] };

/** Mutable behaviour and call log of the fake GitHub gateway. */
interface GithubState {
  /** Blob shas of every committed path, as returned by `blobShasAt`. */
  blobs: Map<string, string>;
  runs: WorkflowRunMeta[];
  artifacts: Map<number, CiResultArtifact>;
  failOpenPull: boolean;
  failArtifactOfRun: number | null;
  /** Names of the methods that write to GitHub, in call order. */
  writes: string[];
}

/**
 * Builds a result file that passes every metadata check of `decideOutcome` for `run`.
 *
 * @param run The workflow run the file belongs to.
 * @returns The parsed-shape artifact.
 */
function artifactFor(run: WorkflowRunMeta): CiResultArtifact {
  return {
    schema_version: 2,
    findings_count: 2,
    critical: 1,
    warning: 1,
    suggestion: 0,
    cost_usd: 0.01,
    duration_ms: 1000,
    agent: 'ci-agent',
    version: '1.0.0',
    pr_number: PR_NUMBER,
    repo: REPO,
    repo_id: GITHUB_REPO_ID,
    head_sha: run.headSha,
    run_id: run.id,
    run_attempt: run.attempt,
    verdict: 'COMMENT',
    blockers: 0,
    gate_triggered: false,
    ci_fail_on: 'critical',
    provider: 'openrouter',
    model: 'vendor/model-x',
    agent_version: 3,
    skill_versions: {},
    tokens_in: 10,
    tokens_out: 5,
    score: 80,
    grounding: 'ok',
  };
}

/**
 * @param id GitHub run id.
 * @param startedAt Start time of the run (ISO).
 * @param attempt Run attempt.
 * @returns A completed, successful `pull_request` run of the CI workflow.
 */
function workflowRun(id: number, startedAt: string, attempt = 1): WorkflowRunMeta {
  return {
    id,
    attempt,
    status: 'completed',
    conclusion: 'success',
    event: 'pull_request',
    path: CI_WORKFLOW_PATH,
    headSha: HEAD_SHA,
    headRepoId: GITHUB_REPO_ID,
    repoId: GITHUB_REPO_ID,
    pullNumbers: [PR_NUMBER],
    displayTitle: 'Add feature',
    htmlUrl: `https://github.com/${REPO}/actions/runs/${id}`,
    startedAt,
    createdAt: startedAt,
  };
}

/**
 * CI HTTP API over real Postgres: the real store and unit of work behind the module routes, with a
 * fake GitHub, runner, skills and agent directory (AC-47, AC-48, AC-52, AC-90, AC-93, AC-94,
 * AC-135, AC-160). The model is never called: CI ingests files, and GitHub is only a fake.
 */
d('CI API (Postgres)', () => {
  let pg: PgFixture;
  let ws: string;
  let otherWs: string;
  let agentId: string;
  let otherAgentId: string;
  let state: GithubState;
  let app: FastifyInstance | undefined;
  let seq = 5000;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    ws = (await seed(db)).workspaceId;
    const [other] = await db.insert(t.workspaces).values({ name: 'ci-api-other' }).returning();
    otherWs = other!.id;
    const mk = async (workspaceId: string, name: string) =>
      (
        await db
          .insert(t.agents)
          .values({ workspaceId, name, provider: 'openrouter', model: 'vendor/model-x', systemPrompt: 'p' })
          .returning()
      )[0]!.id;
    agentId = await mk(ws, 'ci-api-agent');
    otherAgentId = await mk(otherWs, 'ci-api-foreign-agent');
  });

  afterAll(async () => {
    await pg?.stop();
  });

  beforeEach(async () => {
    const db = pg.handle.db;
    await db.delete(t.ciRuns);
    await db.delete(t.ciInstallations);
    await db.delete(t.agentRuns).where(eq(t.agentRuns.source, 'ci'));
    state = { blobs: new Map(), runs: [], artifacts: new Map(), failOpenPull: false, failArtifactOfRun: null, writes: [] };
    app = await build();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  /**
   * @param id Agent id.
   * @returns The exportable OpenRouter agent configuration the fake directory serves.
   */
  const config = (id: string): CiAgentConfig => ({
    id,
    name: 'ci-agent',
    enabled: true,
    provider: 'openrouter',
    model: 'vendor/model-x',
    systemPrompt: 'Be careful.',
    strategy: 'auto',
    ciFailOn: 'critical',
    version: 3,
  });

  /**
   * Registers the ci module on a bare Fastify with the real store and unit of work.
   *
   * @returns The ready app.
   */
  async function build(): Promise<FastifyInstance> {
    const db = pg.handle.db;
    const store = new DrizzleCiStore(db);
    const owners = new Map<string, string>([
      [agentId, ws],
      [otherAgentId, otherWs],
    ]);
    const github: CiGitHub = {
      async getRepo(repo) {
        return { full_name: repo, github_repo_id: GITHUB_REPO_ID, default_branch: 'main', private: true, can_push: true };
      },
      async getRepoById() {
        return { full_name: REPO, github_repo_id: GITHUB_REPO_ID, default_branch: 'main', private: true, can_push: true };
      },
      async secretStatus() {
        return 'set';
      },
      async branchHead(_repo, branch) {
        return branch === 'main' ? 'a'.repeat(40) : null;
      },
      async fileExists() {
        return false;
      },
      async commitToBranch(_repo, input) {
        state.writes.push('commitToBranch');
        const blobShas = Object.fromEntries(input.files.map((f) => [f.path, gitBlobSha(f.bytes)]));
        for (const [path, sha] of Object.entries(blobShas)) state.blobs.set(path, sha);
        return { commitSha: 'c'.repeat(40), blobShas };
      },
      async findOpenPull() {
        return null;
      },
      async openPull() {
        state.writes.push('openPull');
        if (state.failOpenPull) throw new ExternalServiceError('GitHub is unavailable', { reason: 'unavailable', status: 503 });
        return { number: PR_NUMBER, url: `https://github.com/${REPO}/pull/${PR_NUMBER}` };
      },
      async pullState() {
        return 'open';
      },
      async listWorkflowRuns() {
        return state.runs;
      },
      async fetchResultArtifact(_repo, runId) {
        if (state.failArtifactOfRun === runId) {
          throw new ExternalServiceError('GitHub is unavailable', { reason: 'unavailable', status: 503 });
        }
        const artifact = state.artifacts.get(runId);
        if (!artifact) return { kind: 'absent' };
        return { kind: 'zip', bytes: enc(JSON.stringify(artifact)) };
      },
      async blobShasAt() {
        return new Map(state.blobs);
      },
    };
    const ports: CiPorts = {
      store,
      uow: new DrizzleCiUnitOfWork(db),
      agents: {
        async get(workspaceId, id) {
          return owners.get(id) === workspaceId ? config(id) : undefined;
        },
        async namesOf(workspaceId, ids) {
          return new Map(ids.filter((id) => owners.get(id) === workspaceId).map((id) => [id, 'ci-agent']));
        },
      },
      skills: { forAgent: async () => [] },
      runner: { read: async () => ({ available: true, files: [{ path: 'index.js', bytes: enc('main') }] }) },
      github: async () => github,
      artifacts: {
        list: (bytes) => [{ name: CI_RESULT_FILE, size: bytes.byteLength }],
        read: (bytes) => bytes,
      },
      zip: new FflateZipWriter(),
      now: () => FIXED,
    };
    const container = {
      auth: {
        currentUser: async () => ({ id: 'u' }),
        currentWorkspace: async () => ({ id: ws }),
      },
      ciPorts: ports,
    };
    const instance = Fastify();
    instance.setValidatorCompiler(validatorCompiler);
    instance.setSerializerCompiler(serializerCompiler);
    instance.setErrorHandler((err: unknown, _req, reply) => {
      if (hasZodFastifySchemaValidationErrors(err)) {
        void reply.status(422).send({
          error: { code: 'validation_error', message: 'Request validation failed', details: err.validation },
        });
        return;
      }
      if (err instanceof AppError) {
        void reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
        return;
      }
      const e = err as { statusCode?: number; message?: string };
      void reply.status(e.statusCode ?? 500).send({ error: { code: 'internal_error', message: e.message ?? '' } });
    });
    instance.decorate('container', container as never);
    await instance.register(rateLimit, { global: false });
    await instance.register(ciRoutes);
    await instance.ready();
    return instance;
  }

  /**
   * @returns The app of the current test.
   */
  const server = (): FastifyInstance => app!;

  /**
   * Counts the rows of every table the CI feature writes, in the default workspace.
   *
   * @returns Row counts by table.
   */
  async function counts() {
    const db = pg.handle.db;
    return {
      installations: (await db.select().from(t.ciInstallations)).length,
      runs: (await db.select().from(t.ciRuns)).length,
      agentRuns: (await db.select().from(t.agentRuns)).length,
      traces: (await db.select().from(t.runTraces)).length,
    };
  }

  /**
   * Installs the test agent and stores a run per given workflow run, each with a valid result file.
   *
   * @param runs Workflow runs, newest first.
   */
  async function installAndServe(runs: WorkflowRunMeta[]): Promise<void> {
    const res = await server().inject({ method: 'POST', url: `/agents/${agentId}/export-ci`, payload: INSTALL_BODY });
    expect(res.statusCode).toBe(201);
    state.runs = runs;
    for (const run of runs) state.artifacts.set(run.id, artifactFor(run));
  }

  const iso = (msAgo: number) => new Date(FIXED.getTime() - msAgo).toISOString();

  it('AC-47 install stores the installation and its exported version', async () => {
    const res = await server().inject({ method: 'POST', url: `/agents/${agentId}/export-ci`, payload: INSTALL_BODY });
    /** Behavioral contract: a successful install answers 201 with the pull request URL. */
    expect(res.statusCode).toBe(201);
    expect(res.json().pr_url).toBe(`https://github.com/${REPO}/pull/${PR_NUMBER}`);
    const rows = await pg.handle.db.select().from(t.ciInstallations);
    /** Behavioral contract: exactly one installation row is written for the repository. */
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.workspaceId).toBe(ws);
    expect(row.agentId).toBe(agentId);
    expect(row.githubRepoId).toBe(GITHUB_REPO_ID);
    expect(row.prNumber).toBe(PR_NUMBER);
    expect(row.status).toBe('pending');
    /** Behavioral contract: the exported version of this install is appended to the installation. */
    expect(row.exportedVersions as unknown[]).toHaveLength(1);
  });

  it('AC-48 a GitHub failure on openPull leaves no installation row, and a retry succeeds', async () => {
    state.failOpenPull = true;
    const failed = await server().inject({ method: 'POST', url: `/agents/${agentId}/export-ci`, payload: INSTALL_BODY });
    /** Behavioral contract: the GitHub failure is reported to the caller. */
    expect(failed.statusCode).toBe(502);
    /** Behavioral contract: nothing is written to the database when the GitHub step fails. */
    expect(await pg.handle.db.select().from(t.ciInstallations)).toHaveLength(0);

    state.failOpenPull = false;
    const retried = await server().inject({ method: 'POST', url: `/agents/${agentId}/export-ci`, payload: INSTALL_BODY });
    /** Behavioral contract: Retry after the failure installs normally. */
    expect(retried.statusCode).toBe(201);
    expect(await pg.handle.db.select().from(t.ciInstallations)).toHaveLength(1);
  });

  it('AC-52 zip writes nothing to GitHub or to any CI table', async () => {
    const before = await counts();
    const res = await server().inject({ method: 'POST', url: `/agents/${agentId}/export-ci/zip`, payload: INSTALL_BODY });
    /** Behavioral contract: the zip download is served as a zip. */
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/zip');
    /** Behavioral contract: no row of installations, runs, agent runs or traces changes. */
    expect(await counts()).toEqual(before);
    /** Behavioral contract: no GitHub write call is made. */
    expect(state.writes).toEqual([]);
  });

  it('AC-90 a verified run writes one agent run, one trace and one verified ci run', async () => {
    const run = workflowRun(++seq, iso(2 * 3600_000));
    await installAndServe([run]);
    const res = await server().inject({ method: 'POST', url: '/ci/refresh', payload: {} });
    expect(res.statusCode).toBe(200);
    /** Behavioral contract: the refresh reports one ingested run. */
    expect(res.json().ingested).toBe(1);

    const agentRuns = await pg.handle.db.select().from(t.agentRuns);
    /** Behavioral contract: exactly one agent run, with source ci and no PR or multi-agent link. */
    expect(agentRuns).toHaveLength(1);
    const agentRun = agentRuns[0]!;
    expect(agentRun.source).toBe('ci');
    expect(agentRun.prId).toBeNull();
    expect(agentRun.multiAgentRunId).toBeNull();
    /** Behavioral contract: one trace is stored for that agent run. */
    const traces = await pg.handle.db.select().from(t.runTraces);
    expect(traces).toHaveLength(1);
    expect(traces[0]!.runId).toBe(agentRun.id);
    const ciRuns = await pg.handle.db.select().from(t.ciRuns);
    /** Behavioral contract: one verified ci run linked to the agent run. */
    expect(ciRuns).toHaveLength(1);
    expect(ciRuns[0]!.verification).toBe('verified');
    expect(ciRuns[0]!.agentRunId).toBe(agentRun.id);
  });

  it('AC-94 a failure on the second run keeps the first run', async () => {
    const first = workflowRun(++seq, iso(2 * 3600_000));
    const second = workflowRun(++seq, iso(3 * 3600_000));
    await installAndServe([first, second]);
    state.failArtifactOfRun = second.id;
    const res = await server().inject({ method: 'POST', url: '/ci/refresh', payload: {} });
    expect(res.statusCode).toBe(200);
    /** Behavioral contract: the failure is reported as a repository error, not thrown. */
    expect(res.json().errors).toHaveLength(1);
    const stored = await pg.handle.db.select().from(t.ciRuns);
    /** Behavioral contract: the first run stays stored and the failed one is not. */
    expect(stored.map((r) => r.githubRunId)).toEqual([first.id]);
    expect(await pg.handle.db.select().from(t.agentRuns)).toHaveLength(1);
  });

  it('AC-93 a new attempt replaces the row and deletes the earlier agent run', async () => {
    const id = ++seq;
    await installAndServe([workflowRun(id, iso(2 * 3600_000), 1)]);
    await server().inject({ method: 'POST', url: '/ci/refresh', payload: {} });
    const firstAgentRun = (await pg.handle.db.select().from(t.agentRuns))[0]!;

    const second = workflowRun(id, iso(2 * 3600_000), 2);
    state.runs = [second];
    state.artifacts.set(id, artifactFor(second));
    const res = await server().inject({ method: 'POST', url: '/ci/refresh', payload: {} });
    expect(res.statusCode).toBe(200);

    const ciRuns = await pg.handle.db.select().from(t.ciRuns).where(eq(t.ciRuns.githubRunId, id));
    /** Behavioral contract: one row per GitHub run id, holding the newest attempt. */
    expect(ciRuns).toHaveLength(1);
    expect(ciRuns[0]!.runAttempt).toBe(2);
    const agentRuns = await pg.handle.db.select().from(t.agentRuns);
    /** Behavioral contract: the earlier attempt's agent run is gone and one new one exists. */
    expect(agentRuns).toHaveLength(1);
    expect(agentRuns[0]!.id).not.toBe(firstAgentRun.id);
    expect(ciRuns[0]!.agentRunId).toBe(agentRuns[0]!.id);
  });

  it('AC-160 GET /ci/runs?range=24h keeps only the run from 2 hours ago', async () => {
    const recent = workflowRun(++seq, iso(2 * 3600_000));
    const old = workflowRun(++seq, iso(3 * 24 * 3600_000));
    await installAndServe([recent, old]);
    await server().inject({ method: 'POST', url: '/ci/refresh', payload: {} });

    const day = await server().inject({ method: 'GET', url: '/ci/runs?range=24h' });
    expect(day.statusCode).toBe(200);
    /** Behavioral contract: the 24h range returns only the run from 2 hours ago. */
    expect(day.json().items.map((r: { github_run_id: number }) => r.github_run_id)).toEqual([recent.id]);
    const all = await server().inject({ method: 'GET', url: '/ci/runs?range=all' });
    /** Behavioral contract: the all range returns both runs, newest first. */
    expect(all.json().items.map((r: { github_run_id: number }) => r.github_run_id)).toEqual([recent.id, old.id]);
  });

  it('AC-135 an agent and runs of another workspace are 404 and invisible', async () => {
    const run = workflowRun(++seq, iso(3600_000));
    await installAndServe([run]);
    await server().inject({ method: 'POST', url: '/ci/refresh', payload: {} });
    const foreignRunId = ++seq;
    await new DrizzleCiStore(pg.handle.db).replaceRun(otherWs, {
      ciInstallationId: null,
      agentId: otherAgentId,
      agentRunId: null,
      agentName: 'ci-api-foreign-agent',
      repo: 'other/repo',
      githubRepoId: 999,
      githubRunId: foreignRunId,
      runAttempt: 1,
      prNumber: 1,
      prTitle: null,
      headSha: null,
      ranAt: iso(3600_000),
      status: 'succeeded',
      verdict: null,
      verification: null,
      reason: null,
      findingsCount: null,
      blockers: null,
      critical: null,
      warning: null,
      suggestion: null,
      costUsd: null,
      durationMs: null,
      tokensIn: null,
      tokensOut: null,
      provider: null,
      model: null,
      agentVersion: null,
      runnerVersion: null,
      runnerDigest: null,
      skillVersions: null,
      githubUrl: null,
      source: 'gha',
    });
    expect(await pg.handle.db.select().from(t.ciRuns).where(and(eq(t.ciRuns.workspaceId, otherWs)))).toHaveLength(1);

    const statuses = await Promise.all([
      server().inject({ method: 'GET', url: `/agents/${otherAgentId}/ci` }),
      server().inject({ method: 'POST', url: `/agents/${otherAgentId}/export-ci`, payload: INSTALL_BODY }),
      server().inject({ method: 'POST', url: `/agents/${otherAgentId}/export-ci/zip`, payload: INSTALL_BODY }),
      server().inject({ method: 'GET', url: `/ci/runs?agent_id=${otherAgentId}` }),
      server().inject({ method: 'POST', url: '/ci/refresh', payload: { agent_id: otherAgentId } }),
    ]);
    /** Behavioral contract: every route answers 404 for an agent of another workspace. */
    expect(statuses.map((r) => r.statusCode)).toEqual([404, 404, 404, 404, 404]);
    const list = await server().inject({ method: 'GET', url: '/ci/runs' });
    /** Behavioral contract: the list shows own runs only. */
    expect(list.json().items.map((r: { github_run_id: number }) => r.github_run_id)).toEqual([run.id]);
  });
});
