import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { RunDetail } from '@devdigest/shared';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
  ],
};

const MISSING_ID = '00000000-0000-0000-0000-000000000000';

d('GET /runs/:id (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(structured: unknown) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        ...offlineOverrides({ openai: new MockLLMProvider('openai', { structured }) }),
      },
    });
  }

  async function setupPr(ws: string) {
    const db = pg.handle.db;
    const name = `runs-detail-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 7,
        title: 'Add rate limiting',
        author: 'marisa.koch',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body: 'Body',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'src/config.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
    });
    return { repo: repo!, pr: pr! };
  }

  it('running run has status running and no review', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupPr(workspaceId);
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'running', provider: 'openai', model: 'gpt-4.1' })
      .returning();

    const res = await app.inject({ method: 'GET', url: `/runs/${run!.id}` });
    expect(res.statusCode).toBe(200);
    const body = RunDetail.parse(res.json());
    expect(body.status).toBe('running');
    expect(body.review).toBeNull();
    expect(body.pr_id).toBe(pr.id);
    expect(body.pr_number).toBe(7);
    expect(body.repo_full_name).toBe(repo.fullName);
    await app.close();
  });

  it('done run carries the review produced by the run, with findings', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupPr(workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'DetailAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    const started = (
      await app.inject({
        method: 'POST',
        url: `/pulls/${pr.id}/review`,
        payload: { agentId: agent.id },
      })
    ).json();
    const runId = started.runs[0].run_id as string;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const res = await app.inject({ method: 'GET', url: `/runs/${runId}` });
    expect(res.statusCode).toBe(200);
    const body = RunDetail.parse(res.json());
    expect(body.status).toBe('done');
    expect(body.agent_name).toBe('DetailAgent');
    expect(body.review).not.toBeNull();
    expect(body.review!.run_id).toBe(runId);
    expect(body.review!.findings.length).toBeGreaterThan(0);
    expect(body.review!.verdict).toBe('request_changes');
    await app.close();
  });

  it('failed run exposes its error', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupPr(workspaceId);
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'failed', error: 'LLM quota exceeded' })
      .returning();
    const res = await app.inject({ method: 'GET', url: `/runs/${run!.id}` });
    expect(res.statusCode).toBe(200);
    const body = RunDetail.parse(res.json());
    expect(body.status).toBe('failed');
    expect(body.error).toBe('LLM quota exceeded');
    expect(body.review).toBeNull();
    await app.close();
  });

  it('a run of another workspace is 404, as is an unknown id', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const [other] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: 'runs-detail-other' })
      .returning();
    const { pr } = await setupPr(other!.id);
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId: other!.id, prId: pr.id, status: 'done' })
      .returning();

    const foreign = await app.inject({ method: 'GET', url: `/runs/${run!.id}` });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().error.code).toBe('not_found');
    const unknown = await app.inject({ method: 'GET', url: `/runs/${MISSING_ID}` });
    expect(unknown.statusCode).toBe(404);
    await app.close();
  });

  it('a corrupt status is a 500, not a bad-input error', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupPr(workspaceId);
    const [run] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'weird' })
      .returning();
    const res = await app.inject({ method: 'GET', url: `/runs/${run!.id}` });
    expect(res.statusCode).toBe(500);
    await app.close();
  });

  it('a non-uuid id is 422', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const res = await app.inject({ method: 'GET', url: '/runs/not-a-uuid' });
    expect(res.statusCode).toBe(422);
    await app.close();
  });
});
