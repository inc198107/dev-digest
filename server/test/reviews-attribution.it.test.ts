import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { RunDetail, RunSummary } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * Finding attribution on reads (SPEC-06 AC-42, AC-52). Rows are inserted directly: no review
 * is executed.
 */
d('finding attribution (Testcontainers pg)', () => {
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

  const app = () =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), ...offlineOverrides() },
    });

  async function setupPr() {
    const db = pg.handle.db;
    const name = `attr-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 9,
        title: 'T',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'abc',
        additions: 0,
        deletions: 0,
        filesCount: 0,
        status: 'needs_review',
        body: '',
      })
      .returning();
    return pr!;
  }

  async function addReview(prId: string, agentId: string | null, runId: string | null) {
    const db = pg.handle.db;
    const [rev] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, runId, kind: 'review', verdict: 'approve', summary: 's', score: 80, model: 'm' })
      .returning();
    await db.insert(t.findings).values({
      reviewId: rev!.id,
      file: 'a.ts',
      startLine: 1,
      endLine: 1,
      severity: 'WARNING',
      category: 'bug',
      title: 'title',
      rationale: 'r',
      confidence: 0.9,
    });
    return rev!;
  }

  it('SPEC-06 AC-42 AC-43 AC-44 GET /pulls/:id/reviews and GET /runs/:id attribute every finding', async () => {
    const db = pg.handle.db;
    const a = await app();
    const pr = await setupPr();
    const [agent] = await db
      .insert(t.agents)
      .values({ workspaceId, name: 'AttrAgent', provider: 'openai', model: 'm', systemPrompt: 's' })
      .returning();
    const [multi] = await db.insert(t.multiAgentRuns).values({ workspaceId, prId: pr.id }).returning();
    const [local] = await db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, agentId: agent!.id, status: 'done', multiAgentRunId: multi!.id })
      .returning();
    const [orphanAgentRun] = await db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, agentId: null, status: 'done' })
      .returning();
    const withRun = await addReview(pr.id, agent!.id, local!.id);
    const noRun = await addReview(pr.id, agent!.id, null);
    const deletedAgent = await addReview(pr.id, null, orphanAgentRun!.id);

    const list = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` });
    expect(list.statusCode).toBe(200);
    const byId = new Map((list.json() as { id: string; findings: Record<string, unknown>[] }[]).map((r) => [r.id, r]));
    /** A local run in a multi-agent run attributes agent, run, parent and source. */
    expect(byId.get(withRun.id)!.findings[0]).toMatchObject({
      agent_id: agent!.id,
      agent_name: 'AttrAgent',
      run_id: local!.id,
      multi_agent_run_id: multi!.id,
      source: 'local',
    });
    /** A review without a run keeps its agent and nulls the run fields. */
    expect(byId.get(noRun.id)!.findings[0]).toMatchObject({
      agent_id: agent!.id,
      agent_name: 'AttrAgent',
      run_id: null,
      multi_agent_run_id: null,
      source: null,
    });
    /** A run whose agent was deleted has null agent fields but still a run. */
    expect(byId.get(deletedAgent.id)!.findings[0]).toMatchObject({
      agent_id: null,
      agent_name: null,
      run_id: orphanAgentRun!.id,
      multi_agent_run_id: null,
      source: 'local',
    });

    const detail = await a.inject({ method: 'GET', url: `/runs/${local!.id}` });
    expect(detail.statusCode).toBe(200);
    const body = RunDetail.parse(detail.json());
    /** GET /runs/:id findings carry the same attribution. */
    expect(body.review!.findings[0]).toMatchObject({
      agent_id: agent!.id,
      agent_name: 'AttrAgent',
      run_id: local!.id,
      multi_agent_run_id: multi!.id,
      source: 'local',
    });
    /** The run detail itself exposes its multi-agent run id. */
    expect(body.multi_agent_run_id).toBe(multi!.id);
    await a.close();
    await db.delete(t.reviews).where(eq(t.reviews.prId, pr.id));
  });

  it('SPEC-06 AC-52 GET /pulls/:id/runs returns multi_agent_run_id or null', async () => {
    const db = pg.handle.db;
    const a = await app();
    const pr = await setupPr();
    const [multi] = await db.insert(t.multiAgentRuns).values({ workspaceId, prId: pr.id }).returning();
    const [inMulti] = await db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'done', multiAgentRunId: multi!.id })
      .returning();
    const [alone] = await db.insert(t.agentRuns).values({ workspaceId, prId: pr.id, status: 'done' }).returning();

    const res = await a.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` });
    expect(res.statusCode).toBe(200);
    const runs = (res.json() as unknown[]).map((r) => RunSummary.parse(r));
    /** The run in a multi-agent run reports its id. */
    expect(runs.find((r) => r.run_id === inMulti!.id)!.multi_agent_run_id).toBe(multi!.id);
    /** A standalone run reports null. */
    expect(runs.find((r) => r.run_id === alone!.id)!.multi_agent_run_id).toBeNull();
    await a.close();
  });
});
