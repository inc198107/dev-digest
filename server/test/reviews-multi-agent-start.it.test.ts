import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import { DrizzleReviewStartUnitOfWork } from '../src/modules/reviews/repository/unit-of-work.js';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';

/**
 * Integration tests of starting a multi-agent review (SPEC-06 AC-1..AC-16, AC-27, AC-28, AC-32)
 * against a real Postgres. The LLM is always a fake; `offlineOverrides` keeps the run off the
 * network. Skipped without Docker.
 */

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

const APPROVE: Review = { verdict: 'approve', summary: 'ok', score: 95, findings: [] };
const UNKNOWN_UUID = '99999999-9999-4999-8999-999999999999';

/** A mock model that holds every structured call at a gate until released (AC-32). */
class GatedLLM extends MockLLMProvider {
  private gated = true;
  private releases: (() => void)[] = [];
  private started = 0;
  private waiters: { n: number; resolve: () => void }[] = [];

  constructor() {
    super('openai', { structured: APPROVE });
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.started += 1;
    for (const w of this.waiters.filter((x) => this.started >= x.n)) w.resolve();
    if (this.gated) await new Promise<void>((resolve) => this.releases.push(resolve));
    return super.completeStructured(req);
  }

  /** Resolves once `n` model calls have started. */
  reached(n: number): Promise<void> {
    if (this.started >= n) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ n, resolve }));
  }

  /** Lets every held call continue and stops gating later ones. */
  releaseAll(): void {
    this.gated = false;
    for (const r of this.releases) r();
  }
}

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `multi-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      status: 'needs_review',
      body: 'Add rate limiting.',
    })
    .returning();
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return pr!;
}

d('SPEC-06 multi-agent review start (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let gated: GatedLLM;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    gated = new GatedLLM();
    app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        ...offlineOverrides({ openai: new MockLLMProvider('openai', { structured: APPROVE }) }),
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  /** Creates an agent through the API and returns its id. */
  async function mkAgent(enabled = true): Promise<string> {
    seq += 1;
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Multi ${seq}`, provider: 'openai', model: 'gpt-4.1', system_prompt: `sys ${seq}` },
    });
    const id = res.json().id as string;
    if (!enabled) await pg.handle.db.update(t.agents).set({ enabled: false }).where(eq(t.agents.id, id));
    return id;
  }

  const post = (prId: string, payload: unknown) =>
    app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: payload as object });

  const runRows = (prId: string) =>
    pg.handle.db
      .select()
      .from(t.agentRuns)
      .where(eq(t.agentRuns.prId, prId))
      .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id));

  const multiRows = (prId: string) =>
    pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, prId));

  /** Polls until `check` returns a truthy value (a database fact that settles right after the runs). */
  async function until<T>(check: () => Promise<T | undefined | null | false>): Promise<T> {
    for (let i = 0; i < 400; i += 1) {
      const value = await check();
      if (value) return value;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('until: condition not met in 10 s');
  }

  it('SPEC-06 AC-1 AC-2 AC-3 AC-5 AC-27 starts three agents in list order under one parent and batch', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const ids = [await mkAgent(), await mkAgent(), await mkAgent()];
    const res = await post(pr.id, { agentIds: ids });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    /** AC-1: the response lists the runs in the order of `agentIds`. */
    expect(body.runs.map((r: { agent_id: string }) => r.agent_id)).toEqual(ids);
    /** AC-2: a parent row exists and its id is in the response. */
    const parents = await multiRows(pr.id);
    expect(parents).toHaveLength(1);
    expect(body.multi_agent_run_id).toBe(parents[0]!.id);
    expect(parents[0]!.retryOfId).toBeNull();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 3 });
    const rows = await runRows(pr.id);
    /** AC-1: `ran_at` strictly grows in request order, so ORDER BY ran_at keeps the order. */
    expect(rows.map((r) => r.agentId)).toEqual(ids);
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i]!.ranAt.getTime()).toBeGreaterThan(rows[i - 1]!.ranAt.getTime());
    }
    /** AC-3: every run points at the parent. */
    expect(rows.every((r) => r.multiAgentRunId === parents[0]!.id)).toBe(true);
    /** AC-5: one batch id for the whole request. */
    expect(new Set(rows.map((r) => r.batchId)).size).toBe(1);
    expect(rows[0]!.batchId).not.toBeNull();
    /** AC-27: `completed_at` is written once the last run is terminal, not before it started. */
    const completed = await until(async () => {
      const [p] = await multiRows(pr.id);
      return p?.completedAt ?? null;
    });
    expect(completed.getTime()).toBeGreaterThanOrEqual(Math.max(...rows.map((r) => r.ranAt.getTime())));
  });

  it('SPEC-06 AC-4 AC-16 one agent without retryOf creates no parent row', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const id = await mkAgent();
    const res = await post(pr.id, { agentIds: [id] });
    const legacy = await post(pr.id, { agentId: id });
    /** AC-4: no parent and `multi_agent_run_id` is null. */
    expect(res.json().multi_agent_run_id).toBeNull();
    expect(await multiRows(pr.id)).toHaveLength(0);
    /** AC-16: the legacy single-agent body keeps its response fields. */
    const body = legacy.json();
    expect(Object.keys(body).sort()).toEqual(['multi_agent_run_id', 'pr_id', 'reviews', 'runs']);
    expect(body.pr_id).toBe(pr.id);
    expect(body.reviews).toEqual([]);
    expect(body.runs).toHaveLength(1);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });
    expect((await runRows(pr.id)).every((r) => r.multiAgentRunId === null)).toBe(true);
  });

  it('SPEC-06 AC-6 rolls the parent and the runs back together when the work throws', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agentId = await mkAgent();
    const uow = new DrizzleReviewStartUnitOfWork(pg.handle.db);
    await expect(
      uow.run(async (store) => {
        const multiAgentRunId = await store.createMultiAgentRun({ workspaceId, prId: pr.id, retryOfId: null });
        await store.createAgentRun({
          workspaceId,
          agentId,
          prId: pr.id,
          provider: 'openai',
          model: 'gpt-4.1',
          batchId: null,
          multiAgentRunId,
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    /** Nothing was committed. */
    expect(await multiRows(pr.id)).toHaveLength(0);
    expect(await runRows(pr.id)).toHaveLength(0);
  });

  it('SPEC-06 AC-7 AC-12 rejects a wrong field combination with 400 and writes nothing', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const id = await mkAgent();
    const bodies = [
      {},
      { all: false },
      { agentId: id, all: true },
      { agentId: id, agentIds: [id] },
      { agentIds: [id], all: true },
      { agentId: id, retryOf: UNKNOWN_UUID },
      { all: true, retryOf: UNKNOWN_UUID },
    ];
    for (const payload of bodies) {
      const res = await post(pr.id, payload);
      /** Every combination is a 400 with the dedicated code. */
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('invalid_run_request');
    }
    expect(await runRows(pr.id)).toHaveLength(0);
    expect(await multiRows(pr.id)).toHaveLength(0);
  });

  it('SPEC-06 AC-8 rejects a malformed agentIds with 422 validation_error', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const id = await mkAgent();
    const nine = Array.from({ length: 9 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
    const bad = [[], nine, [id, id], ['not-a-uuid']];
    for (const agentIds of bad) {
      const res = await post(pr.id, { agentIds });
      /** Schema violations are 422 before any use case runs. */
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    }
    expect(await runRows(pr.id)).toHaveLength(0);
  });

  it('SPEC-06 AC-10 AC-11 answers 404 for a foreign agent and for an unknown PR, writing nothing', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const id = await mkAgent();
    const foreign = await post(pr.id, { agentIds: [id, UNKNOWN_UUID] });
    /** AC-10: the unknown agent is a 404 and the valid one is not started either. */
    expect(foreign.statusCode).toBe(404);
    expect(await runRows(pr.id)).toHaveLength(0);
    expect(await multiRows(pr.id)).toHaveLength(0);
    const noPr = await post(UNKNOWN_UUID, { agentIds: [id] });
    /** AC-11: an unknown PR is a 404. */
    expect(noPr.statusCode).toBe(404);
  });

  it('SPEC-06 AC-13 AC-14 retryOf must be a run of this workspace and PR; a valid one is linked', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const otherPr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: 'multi-other-ws' }).returning();
    const [foreignPr] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: otherWs!.id, owner: 'x', name: 'y', fullName: 'x/y' })
      .returning()
      .then(async ([r]) =>
        pg.handle.db
          .insert(t.pullRequests)
          .values({
            workspaceId: otherWs!.id,
            repoId: r!.id,
            number: 1,
            title: 't',
            author: 'a',
            branch: 'b',
            base: 'main',
            headSha: 'h',
          })
          .returning(),
      );
    const [foreignMulti] = await pg.handle.db
      .insert(t.multiAgentRuns)
      .values({ workspaceId: otherWs!.id, prId: foreignPr!.id })
      .returning();
    const [otherPrMulti] = await pg.handle.db
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId: otherPr.id })
      .returning();
    const [ownMulti] = await pg.handle.db.insert(t.multiAgentRuns).values({ workspaceId, prId: pr.id }).returning();
    const id = await mkAgent();
    /** AC-13: a run of another workspace and a run of another PR are both 404. */
    expect((await post(pr.id, { agentIds: [id], retryOf: foreignMulti!.id })).statusCode).toBe(404);
    expect((await post(pr.id, { agentIds: [id], retryOf: otherPrMulti!.id })).statusCode).toBe(404);
    expect((await post(pr.id, { agentIds: [id], retryOf: UNKNOWN_UUID })).statusCode).toBe(404);
    expect(await runRows(pr.id)).toHaveLength(0);
    /** The rejections left no new parent row (only the seeded own one). */
    expect(await multiRows(pr.id)).toHaveLength(1);
    const ok = await post(pr.id, { agentIds: [id], retryOf: ownMulti!.id });
    expect(ok.statusCode).toBe(200);
    /** AC-14: one agent plus retryOf still creates a parent, linked to the retried run. */
    const created = (await multiRows(pr.id)).find((m) => m.id === ok.json().multi_agent_run_id)!;
    expect(created.retryOfId).toBe(ownMulti!.id);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
  });

  it('SPEC-06 AC-15 allows a disabled agent named in agentIds', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const disabled = await mkAgent(false);
    const res = await post(pr.id, { agentIds: [disabled] });
    /** A disabled agent runs when it is named explicitly. */
    expect(res.statusCode).toBe(200);
    expect(res.json().runs[0].agent_id).toBe(disabled);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
  });

  it('SPEC-06 AC-28 the boot reaper fails running rows with the interrupted text and leaves completed_at', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agentId = await mkAgent();
    const [multi] = await pg.handle.db.insert(t.multiAgentRuns).values({ workspaceId, prId: pr.id }).returning();
    await pg.handle.db.insert(t.agentRuns).values([
      { workspaceId, prId: pr.id, agentId, status: 'running', multiAgentRunId: multi!.id },
      { workspaceId, prId: pr.id, agentId, status: 'running', multiAgentRunId: multi!.id },
    ]);
    await new ReviewRepository(pg.handle.db).reapStaleRunningRuns();
    const rows = await runRows(pr.id);
    /** Both rows failed with the reaper text. */
    expect(rows.map((r) => r.status)).toEqual(['failed', 'failed']);
    expect(rows.every((r) => r.error === 'Interrupted: the API restarted before this run finished')).toBe(true);
    /** The parent is not completed by the reaper. */
    expect((await multiRows(pr.id))[0]!.completedAt).toBeNull();
  });

  it('SPEC-06 AC-32 a waiting agent reads as running through GET /runs/:id', async () => {
    const gatedApp = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        ...offlineOverrides({ openai: gated }),
      },
    });
    try {
      const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
      const ids = [await mkAgent(), await mkAgent(), await mkAgent(), await mkAgent(), await mkAgent()];
      const res = await gatedApp.inject({
        method: 'POST',
        url: `/pulls/${pr.id}/review`,
        payload: { agentIds: ids },
      });
      const runs = res.json().runs as { run_id: string }[];
      await gated.reached(4);
      const fifth = await gatedApp.inject({ method: 'GET', url: `/runs/${runs[4]!.run_id}` });
      /** The fifth agent has no slot yet; the API still reports it as running. */
      expect(fifth.statusCode).toBe(200);
      expect(fifth.json().status).toBe('running');
      gated.releaseAll();
      await waitForPrRuns(pg.handle.db, pr.id, { expected: 5 });
    } finally {
      gated.releaseAll();
      await gatedApp.close();
    }
  });

  it('SPEC-06 AC-9 all:true over more than 8 enabled agents is 422 too_many_agents and writes nothing', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const created: string[] = [];
    for (;;) {
      const enabled = await pg.handle.db.select().from(t.agents).where(eq(t.agents.enabled, true));
      if (enabled.length > 8) break;
      created.push(await mkAgent());
    }
    try {
      const res = await post(pr.id, { all: true });
      /** More than 8 enabled agents: refused with its own code. */
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('too_many_agents');
      expect(await runRows(pr.id)).toHaveLength(0);
      expect(await multiRows(pr.id)).toHaveLength(0);
    } finally {
      for (const id of created) await pg.handle.db.update(t.agents).set({ enabled: false }).where(eq(t.agents.id, id));
    }
  });
});
