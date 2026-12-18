import Fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { serializerCompiler, validatorCompiler, hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import type { CiGitHub, CiPorts, CiStore, RunnerBundle } from '../src/modules/ci/application/ports.js';
import ciRoutes from '../src/modules/ci/routes.js';
import { CI_RATE_LIMITS } from '../src/modules/ci/constants.js';
import { gitBlobSha } from '../src/modules/ci/domain/hashing.js';
import { FflateZipWriter } from '../src/modules/ci/infrastructure/zip-writer.js';
import { AppError, ExternalServiceError, ValidationError } from '../src/platform/errors.js';

const AGENT = '11111111-1111-4111-8111-111111111111';
const FOREIGN = '22222222-2222-4222-8222-222222222222';
const FIXED = new Date('2026-12-18T10:00:00.000Z');
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const SKILL_TEXT = '### Skill: Rules\nuse small functions\n';
const BODY = { repo: 'acme/api', target: 'gha', post_as: 'github_review', triggers: ['opened', 'synchronize'] };

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Knobs of the fake GitHub and agent directory. */
interface Knobs {
  runner: RunnerBundle;
  agentEnabled: boolean;
  provider: 'openrouter' | 'openai';
  githubFailure: 'token' | 'unavailable' | null;
}

/**
 * Registers the ci module on a bare Fastify with a decorated stub container, the real error
 * handler shape of `app.ts` and a real `@fastify/rate-limit`.
 *
 * @param over Overrides of the fake knobs.
 * @returns The app.
 */
async function build(over: Partial<Knobs> = {}): Promise<FastifyInstance> {
  const knobs: Knobs = {
    runner: { available: true, files: [{ path: 'index.js', bytes: enc('main') }] },
    agentEnabled: true,
    provider: 'openrouter',
    githubFailure: null,
    ...over,
  };
  const github: CiGitHub = {
    async getRepo(repo) {
      return { full_name: repo, github_repo_id: 77, default_branch: 'trunk', private: true, can_push: true };
    },
    async getRepoById() {
      throw new Error('unused');
    },
    async secretStatus() {
      return 'not_set';
    },
    async branchHead(_r, branch) {
      return branch === 'trunk' ? 'main-sha' : null;
    },
    async fileExists() {
      return false;
    },
    async commitToBranch(_r, input) {
      return { commitSha: 'c1', blobShas: Object.fromEntries(input.files.map((f) => [f.path, gitBlobSha(f.bytes)])) };
    },
    async findOpenPull() {
      return null;
    },
    async openPull() {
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
      return undefined;
    },
    async installationsOfAgent() {
      return [];
    },
    async installationsOfWorkspace() {
      return [];
    },
    async saveInstall(_ws: string, input: { agentId: string; repo: string; prNumber: number; prUrl: string }) {
      return {
        id: 'i1',
        workspaceId: 'ws',
        agentId: input.agentId,
        repo: input.repo,
        githubRepoId: 77,
        targetType: 'gha',
        baseBranch: 'trunk',
        branch: 'devdigest/ci',
        prNumber: input.prNumber,
        prUrl: input.prUrl,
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
      };
    },
    async lastRunsOfInstallations() {
      return new Map();
    },
    async hasRuns() {
      return false;
    },
    async hasInstallations() {
      return false;
    },
    async listRuns() {
      return { items: [], next: null };
    },
  } as unknown as CiStore;
  const ciPorts: CiPorts = {
    store,
    uow: { run: (work) => work(store) },
    agents: {
      async get(_ws, id) {
        if (id !== AGENT) return undefined;
        return {
          id: AGENT,
          name: 'Code Reviewer',
          enabled: knobs.agentEnabled,
          provider: knobs.provider,
          model: 'vendor/model-x',
          systemPrompt: 'Be careful.',
          strategy: 'auto',
          ciFailOn: 'critical',
          version: 3,
        };
      },
      async namesOf(_ws, ids) {
        return new Map(ids.map((id) => [id, 'Other']));
      },
    },
    skills: {
      async forAgent() {
        return [{ name: 'Rules', version: 1, text: SKILL_TEXT }];
      },
    },
    runner: {
      async read() {
        return knobs.runner;
      },
    },
    github: async () => {
      if (knobs.githubFailure === 'token') throw new ValidationError('no token', { reason: 'github_token_missing' });
      if (knobs.githubFailure === 'unavailable') {
        throw new ExternalServiceError('GitHub is unavailable', { reason: 'unavailable', status: 503 });
      }
      return github;
    },
    artifacts: {
      list: () => [],
      read: () => new Uint8Array(),
    },
    zip: new FflateZipWriter(),
    now: () => FIXED,
  };
  const container = {
    auth: {
      currentUser: async () => ({ id: 'u' }),
      currentWorkspace: async () => ({ id: 'ws' }),
    },
    ciPorts,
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
  app = instance;
  return instance;
}

/**
 * @param a The app.
 * @param method HTTP method.
 * @param url Request path.
 * @param body Optional JSON body.
 * @returns The inject response.
 */
function call(a: FastifyInstance, method: 'GET' | 'POST', url: string, body?: unknown) {
  return a.inject({ method, url, ...(body === undefined ? {} : { payload: body as object }) });
}

/** One entry per rate limited route: how to call it with valid input and its limit. */
const LIMITED = [
  { name: 'repo-check', method: 'GET', url: `/ci/repo-check?repo=acme/api&agent_id=${AGENT}`, body: undefined, max: CI_RATE_LIMITS.repoCheck.max },
  { name: 'preview', method: 'POST', url: `/agents/${AGENT}/export-ci/preview`, body: BODY, max: CI_RATE_LIMITS.preview.max },
  { name: 'install', method: 'POST', url: `/agents/${AGENT}/export-ci`, body: BODY, max: CI_RATE_LIMITS.install.max },
  { name: 'zip', method: 'POST', url: `/agents/${AGENT}/export-ci/zip`, body: BODY, max: CI_RATE_LIMITS.zip.max },
  { name: 'refresh', method: 'POST', url: '/ci/refresh', body: {}, max: CI_RATE_LIMITS.refresh.max },
] as const;

describe('ci routes', () => {
  describe.each(LIMITED)('rate limit of $name (AC-136)', ({ method, url, body, max }) => {
    it(`allows ${max} requests a minute and answers 429 on the next`, async () => {
      const a = await build();
      for (let i = 0; i < max; i += 1) {
        /** Behavioral contract: requests within the limit are not throttled. */
        expect((await call(a, method, url, body)).statusCode).not.toBe(429);
      }
      const over = await call(a, method, url, body);
      /** Behavioral contract: the request over the per-route limit gets 429. */
      expect(over.statusCode).toBe(429);
      /** Behavioral contract: the 429 uses the error envelope. */
      expect(over.json().error.message).toEqual(expect.any(String));
    });
  });

  it('documents the limits 30/30/30/5/6 (AC-136)', () => {
    /** Behavioral contract: the limits table matches the spec. */
    expect(LIMITED.map((l) => l.max)).toEqual([30, 30, 5, 30, 6]);
  });

  describe('missing GitHub token (AC-11, AC-137)', () => {
    it.each(LIMITED.filter((l) => l.name !== 'zip'))('answers 422 github_token_missing on $name', async ({ method, url, body }) => {
      const a = await build({ githubFailure: 'token' });
      const res = await call(a, method, url, body);
      /** Behavioral contract: a missing token is a 422 with the reason the client links from. */
      expect(res.statusCode).toBe(422);
      /** the reason lets the client link to the token settings */
      expect(res.json().error.details.reason).toBe('github_token_missing');
    });

    it('refresh of a workspace with agent filter and no token answers 422', async () => {
      const a = await build({ githubFailure: 'token' });
      const res = await call(a, 'POST', '/ci/refresh', { agent_id: AGENT });
      /** Behavioral contract: the agent-scoped refresh also reports the missing token. */
      expect(res.statusCode).toBe(422);
    });
  });

  describe('agent state (AC-138)', () => {
    it('answers 422 agent_disabled on preview, install and zip', async () => {
      const a = await build({ agentEnabled: false });
      for (const url of [`/agents/${AGENT}/export-ci/preview`, `/agents/${AGENT}/export-ci`, `/agents/${AGENT}/export-ci/zip`]) {
        const res = await call(a, 'POST', url, BODY);
        /** Behavioral contract: a disabled agent cannot be exported. */
        expect(res.statusCode).toBe(422);
        /** the disabled-agent 422 carries agent_disabled */
        expect(res.json().error.details.reason).toBe('agent_disabled');
      }
    });

    it('answers 422 provider_not_supported for a non-OpenRouter agent', async () => {
      const a = await build({ provider: 'openai' });
      const res = await call(a, 'POST', `/agents/${AGENT}/export-ci/preview`, BODY);
      /** Behavioral contract: only OpenRouter agents can run in CI. */
      expect(res.statusCode).toBe(422);
      /** the unsupported-provider 422 carries provider_not_supported */
      expect(res.json().error.details.reason).toBe('provider_not_supported');
    });
  });

  it('rejects target circle with 422 on every export route (AC-139)', async () => {
    const a = await build();
    for (const url of [`/agents/${AGENT}/export-ci/preview`, `/agents/${AGENT}/export-ci`, `/agents/${AGENT}/export-ci/zip`]) {
      const res = await call(a, 'POST', url, { ...BODY, target: 'circle' });
      /** Behavioral contract: only the gha target is accepted. */
      expect(res.statusCode).toBe(422);
    }
  });

  describe('workflow longer than 20 000 characters (AC-162)', () => {
    it.each(['preview', '', 'zip'])('answers 422 with the length issue on /export-ci/%s', async (suffix) => {
      const a = await build();
      const url = `/agents/${AGENT}/export-ci${suffix ? `/${suffix}` : ''}`;
      const res = await call(a, 'POST', url, { ...BODY, workflow: 'x'.repeat(20001) });
      /** Behavioral contract: an over-long edited workflow is rejected before any work. */
      expect(res.statusCode).toBe(422);
      const details = res.json().error.details as { params?: { issue?: { path?: unknown; maximum?: number } } }[];
      const issue = details.map((d) => d.params?.issue).find((i) => i?.maximum === 20000);
      /** Behavioral contract: the issue names the workflow field and the 20 000 maximum. */
      expect(issue?.path).toEqual(['workflow']);
    });

    it('accepts exactly 20 000 characters on the length check', async () => {
      const a = await build();
      const res = await call(a, 'POST', `/agents/${AGENT}/export-ci/preview`, { ...BODY, workflow: 'x'.repeat(20000) });
      /** Behavioral contract: the limit is inclusive; the text then fails the safety check, not the length one. */
      expect(res.statusCode).toBe(200);
      /** the over-long text is checked for safety and found to have violations */
      expect(res.json().violations.length).toBeGreaterThan(0);
    });
  });

  it('reports workflow violations in details.violations (AC-140)', async () => {
    const a = await build();
    const res = await call(a, 'POST', `/agents/${AGENT}/export-ci`, { ...BODY, workflow: 'name: x\non: push\n' });
    /** Behavioral contract: an unsafe edited workflow blocks install with its violations listed. */
    expect(res.statusCode).toBe(422);
    /** the 422 carries the workflow_violations reason */
    expect(res.json().error.details.reason).toBe('workflow_violations');
    /** the violations are listed in the details */
    expect(res.json().error.details.violations.length).toBeGreaterThan(0);
  });

  describe('foreign workspace (AC-135)', () => {
    it.each([
      ['GET', `/ci/repo-check?repo=acme/api&agent_id=${FOREIGN}`, undefined],
      ['POST', `/agents/${FOREIGN}/export-ci/preview`, BODY],
      ['POST', `/agents/${FOREIGN}/export-ci`, BODY],
      ['POST', `/agents/${FOREIGN}/export-ci/zip`, BODY],
      ['GET', `/agents/${FOREIGN}/ci`, undefined],
      ['POST', '/ci/refresh', { agent_id: FOREIGN }],
    ] as const)('answers 404 on %s %s', async (method, url, body) => {
      const a = await build();
      const res = await call(a, method, url, body);
      /** Behavioral contract: an agent of another workspace looks missing. */
      expect(res.statusCode).toBe(404);
    });
  });

  it('maps a GitHub 503 to 502 external_service_error (AC-145)', async () => {
    const a = await build({ githubFailure: 'unavailable' });
    const res = await call(a, 'GET', `/ci/repo-check?repo=acme/api&agent_id=${AGENT}`);
    /** Behavioral contract: an unavailable GitHub is a 502 with the stable code. */
    expect(res.statusCode).toBe(502);
    /** the error envelope uses the external_service_error code */
    expect(res.json().error.code).toBe('external_service_error');
  });

  it('returns branch and visibility on repo-check (AC-10)', async () => {
    const a = await build();
    const res = await call(a, 'GET', `/ci/repo-check?repo=acme/api&agent_id=${AGENT}`);
    /** Behavioral contract: the check reports the default branch and the visibility. */
    expect(res.statusCode).toBe(200);
    /** the repo block reflects the real default branch and visibility */
    expect(res.json().repo).toMatchObject({ default_branch: 'trunk', private: true });
  });

  it('installs with 201 and the CiExport body', async () => {
    const a = await build();
    const res = await call(a, 'POST', `/agents/${AGENT}/export-ci`, BODY);
    /** Behavioral contract: install answers 201 with the installation, files and pull request. */
    expect(res.statusCode).toBe(201);
    const json = res.json();
    /** the installation belongs to the exported agent */
    expect(json.installation.agent_id).toBe(AGENT);
    /** the response points at the opened pull request */
    expect(json.pr_url).toBe('https://github.com/acme/api/pull/9');
  });

  it('puts the skill block of the skills port into the preview skill file (AC-21)', async () => {
    const a = await build();
    const res = await call(a, 'POST', `/agents/${AGENT}/export-ci/preview`, BODY);
    /** the preview answers 200 */
    expect(res.statusCode).toBe(200);
    const skill = (res.json().files as { path: string; contents?: string | null }[]).find((f) => f.path.startsWith('.devdigest/skills/'));
    /** Behavioral contract: the skill file equals the block the skills port returned. */
    expect(skill?.contents).toBe(SKILL_TEXT);
  });

  it('serves the zip with the zip content type and the exported paths (AC-51)', async () => {
    const a = await build();
    const res = await a.inject({ method: 'POST', url: `/agents/${AGENT}/export-ci/zip`, payload: BODY });
    /** Behavioral contract: the zip is a download named after the agent. */
    expect(res.statusCode).toBe(200);
    /** the zip is served with the zip content type */
    expect(res.headers['content-type']).toContain('application/zip');
    /** the zip is a named attachment download */
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="devdigest-ci-[a-z0-9-]+\.zip"$/);
    const names = Object.keys(unzipSync(new Uint8Array(res.rawPayload)));
    /** Behavioral contract: the zip holds the workflow, the manifest and the runner. */
    expect(names).toContain('.github/workflows/devdigest-review.yml');
    /** the zip holds the manifest of the agent */
    expect(names.some((n) => n.startsWith('.devdigest/agents/'))).toBe(true);
    /** the zip holds the runner entry file */
    expect(names).toContain('.devdigest/runner/index.js');
  });

  it('lists runs and the agent state without GitHub (AC-135 wiring)', async () => {
    const a = await build({ githubFailure: 'unavailable' });
    const runs = await call(a, 'GET', '/ci/runs');
    /** Behavioral contract: the runs list reads the store only. */
    expect(runs.statusCode).toBe(200);
    /** with no runs the items list is empty */
    expect(runs.json().items).toEqual([]);
    const state = await call(a, 'GET', `/agents/${AGENT}/ci`);
    /** Behavioral contract: the agent state reads the store only. */
    expect(state.statusCode).toBe(200);
  });
});
