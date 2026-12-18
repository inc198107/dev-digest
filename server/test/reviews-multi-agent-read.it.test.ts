import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';

/**
 * Integration tests of the multi-agent read routes against a real Postgres (SPEC-06 AC-29..AC-51).
 * The LLM is always a fake; `offlineOverrides` keeps runs off the network. Skipped without Docker.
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

const WITH_FINDING: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded secret.',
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
      rationale: 'A live key is committed.',
      suggestion: null,
      confidence: 0.95,
      kind: 'finding',
    },
  ],
};
const APPROVE: Review = { verdict: 'approve', summary: 'ok', score: 95, findings: [] };
const UNKNOWN_UUID = '99999999-9999-4999-8999-999999999999';

/** A mock model that holds every structured call at a gate until released. */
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
  const name = `multi-read-${repoSeq++}`;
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

d('SPEC-06 multi-agent reads (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let gatedApp: Awaited<ReturnType<typeof buildApp>>;
  let gated: GatedLLM;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        ...offlineOverrides({ openai: new MockLLMProvider('openai', { structured: WITH_FINDING }) }),
      },
    });
    gated = new GatedLLM();
    gatedApp = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        ...offlineOverrides({ openai: gated }),
      },
    });
  });
  afterAll(async () => {
    gated?.releaseAll();
    await app?.close();
    await gatedApp?.close();
    await pg?.stop();
  });

  /** Creates an agent through the API and returns its id. */
  async function mkAgent(model = 'gpt-4.1'): Promise<string> {
    seq += 1;
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: `Reader ${seq}`, provider: 'openai', model, system_prompt: `sys ${seq}` },
    });
    return res.json().id as string;
  }

  const get = (url: string) => app.inject({ method: 'GET', url });

  /** Starts a multi-agent review through `target` and waits for its runs to finish. */
  async function startAndWait(prId: string, agentIds: string[], target = app) {
    const res = await target.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentIds } });
    expect(res.statusCode).toBe(200);
    const maId = res.json().multi_agent_run_id as string;
    for (let i = 0; i < 400; i += 1) {
      const [row] = await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.id, maId));
      if (row?.completedAt) return maId;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('multi-agent run did not complete in 10 s');
  }

  it('SPEC-06 AC-29 AC-30 AC-42 columns follow the request order and carry attribution', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const ids = [await mkAgent(), await mkAgent(), await mkAgent()];
    const maId = await startAndWait(pr.id, ids);
    const res = await get(`/multi-agent-runs/${maId}`);
    expect(res.statusCode).toBe(200);
    const run = res.json();
    /** AC-29: columns are in the order of the request. */
    expect(run.columns.map((c: { agent_id: string }) => c.agent_id)).toEqual(ids);
    /** AC-30: a done column carries status, verdict, score and its finding. */
    expect(run.columns[0]).toMatchObject({ status: 'done', verdict: 'request_changes', score: expect.any(Number) });
    expect(run.columns[0].findings).toHaveLength(1);
    /** AC-42: the finding is attributed to its agent run and the multi-agent run. */
    expect(run.columns[0].findings[0]).toMatchObject({
      agent_id: ids[0],
      run_id: run.columns[0].run_id,
      multi_agent_run_id: maId,
      source: 'local',
    });
    /** AC-42: the group findings carry the same attribution. */
    expect(run.groups.flatMap((g: { findings: { agent_id: string }[] }) => g.findings.map((f) => f.agent_id)).sort()).toEqual(
      [...ids].sort(),
    );
    expect(run).toMatchObject({ id: maId, pr_id: pr.id, agent_count: 3, status: 'done', pr_number: 482 });
  });

  it('SPEC-06 AC-118 AC-119 AC-131 groups are stable and ignore accept decisions', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const maId = await startAndWait(pr.id, [await mkAgent(), await mkAgent()]);
    const first = (await get(`/multi-agent-runs/${maId}`)).json();
    const second = (await get(`/multi-agent-runs/${maId}`)).json();
    /** AC-119: two reads give the same groups. */
    expect(second.groups).toEqual(first.groups);
    /** AC-118: the two matching findings form one group of two. */
    expect(first.groups).toHaveLength(1);
    expect(first.groups[0].flagged_count).toBe(2);
    const findingId = first.groups[0].findings[0].id as string;
    await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` });
    const decided = (await get(`/multi-agent-runs/${maId}`)).json();
    /** AC-131: accepting a finding does not move findings between groups. */
    expect(decided.groups.map((g: { id: string; flagged_count: number }) => [g.id, g.flagged_count])).toEqual(
      first.groups.map((g: { id: string; flagged_count: number }) => [g.id, g.flagged_count]),
    );
  });

  it('SPEC-06 AC-37 AC-38 AC-39 lists newest first, 404 for foreign ids, 422 for non-uuids', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agents = [await mkAgent(), await mkAgent()];
    const older = await startAndWait(pr.id, agents);
    const newer = await startAndWait(pr.id, agents);
    const list = (await get(`/pulls/${pr.id}/multi-agent-runs`)).json();
    /** AC-37: the newest multi-agent run comes first. */
    expect(list.map((s: { id: string }) => s.id)).toEqual([newer, older]);
    expect(list[0]).toMatchObject({ pr_id: pr.id, agent_count: 2, status: 'done' });
    /** AC-38: an unknown run and an unknown PR are 404. */
    expect((await get(`/multi-agent-runs/${UNKNOWN_UUID}`)).statusCode).toBe(404);
    expect((await get(`/pulls/${UNKNOWN_UUID}/multi-agent-runs`)).statusCode).toBe(404);
    /** AC-39: a non-uuid id is 422. */
    expect((await get('/multi-agent-runs/not-a-uuid')).statusCode).toBe(422);
    expect((await get('/pulls/not-a-uuid/multi-agent-runs')).statusCode).toBe(422);
  });

  it('SPEC-06 AC-40 a ci run of the multi-agent run is not a column', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const maId = await startAndWait(pr.id, [await mkAgent(), await mkAgent()]);
    await pg.handle.db.insert(t.agentRuns).values({
      workspaceId,
      prId: pr.id,
      multiAgentRunId: maId,
      source: 'ci',
      status: 'done',
    });
    const run = (await get(`/multi-agent-runs/${maId}`)).json();
    /** AC-40: only the local runs make columns. */
    expect(run.columns).toHaveLength(2);
    expect(run.agent_count).toBe(2);
  });

  it('SPEC-06 AC-46 AC-47 AC-48 AC-49 estimates use the last 10 done local runs on the current model', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agentId = await mkAgent('gpt-4.1');
    const emptyId = await mkAgent('gpt-4.1');
    const base = { workspaceId, agentId, prId: pr.id, status: 'done', provider: 'openai' };
    const rows = [];
    for (let i = 1; i <= 12; i += 1) {
      rows.push({
        ...base,
        model: 'gpt-4.1',
        durationMs: i * 100,
        costUsd: i / 100,
        ranAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      });
    }
    rows.push({ ...base, model: 'gpt-3.5', durationMs: 99999, costUsd: 9, ranAt: new Date(Date.UTC(2026, 0, 2)) });
    rows.push({ ...base, model: 'gpt-4.1', source: 'ci' as const, durationMs: 88888, costUsd: 8, ranAt: new Date(Date.UTC(2026, 0, 3)) });
    await pg.handle.db.insert(t.agentRuns).values(rows);
    const list = (await get('/agents/run-estimates')).json() as {
      agent_id: string;
      model: string;
      sample_size: number;
      median_duration_ms: number | null;
      median_cost_usd: number | null;
    }[];
    const row = list.find((e) => e.agent_id === agentId);
    /** AC-47 AC-48: 12 runs give a sample of 10; the other model and the ci run are ignored. */
    expect(row).toMatchObject({ model: 'gpt-4.1', sample_size: 10, median_duration_ms: 750 });
    expect(row?.median_cost_usd).toBeCloseTo(0.075);
    /** AC-46 AC-49: an agent without runs still has a row with null medians. */
    expect(list.find((e) => e.agent_id === emptyId)).toMatchObject({
      sample_size: 0,
      median_duration_ms: null,
      median_cost_usd: null,
    });
  });

  it('SPEC-06 AC-31 AC-50 queued column, then cancel all cancels every waiting and running run', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const ids = [await mkAgent(), await mkAgent(), await mkAgent(), await mkAgent(), await mkAgent()];
    const res = await gatedApp.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentIds: ids } });
    const maId = res.json().multi_agent_run_id as string;
    await gated.reached(4);
    const running = (await gatedApp.inject({ method: 'GET', url: `/multi-agent-runs/${maId}` })).json();
    /** AC-31: four run, the fifth waits for a slot. */
    expect(running.columns.map((c: { status: string }) => c.status)).toEqual([
      'running',
      'running',
      'running',
      'running',
      'queued',
    ]);
    expect(running.status).toBe('running');
    const cancel = await gatedApp.inject({ method: 'POST', url: `/multi-agent-runs/${maId}/cancel` });
    /** AC-50: all five unfinished runs are cancelled and counted. */
    expect(cancel.json()).toEqual({ cancelled: 5 });
    gated.releaseAll();
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 5 });
    const after = (await gatedApp.inject({ method: 'GET', url: `/multi-agent-runs/${maId}` })).json();
    /** AC-50: every column stays cancelled even after the model answered. */
    expect(after.columns.map((c: { status: string }) => c.status)).toEqual(Array(5).fill('cancelled'));
    expect(after.status).toBe('failed');
  });

  it('SPEC-06 AC-51 cancel all leaves done and failed runs alone', async () => {
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const [parent] = await pg.handle.db
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId: pr.id })
      .returning();
    const mk = (status: string) => ({
      workspaceId,
      prId: pr.id,
      multiAgentRunId: parent!.id,
      status,
      source: 'local' as const,
    });
    await pg.handle.db.insert(t.agentRuns).values([mk('done'), mk('failed'), mk('running')]);
    const res = await app.inject({ method: 'POST', url: `/multi-agent-runs/${parent!.id}/cancel` });
    /** AC-50: only the orphaned running run is cancelled. */
    expect(res.json()).toEqual({ cancelled: 1 });
    const statuses = (
      await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.multiAgentRunId, parent!.id))
    )
      .map((r) => r.status)
      .sort();
    /** AC-51: done and failed keep their status. */
    expect(statuses).toEqual(['cancelled', 'done', 'failed']);
    expect((await app.inject({ method: 'POST', url: `/multi-agent-runs/${UNKNOWN_UUID}/cancel` })).statusCode).toBe(404);
  });

  it('SPEC-06 POST /runs/:id/cancel of another workspace run is 404 and leaves it running; the owner cancels', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'foreign-cancel-ws' }).returning();
    const foreignPr = await setupRepoAndPr(pg.handle.db, other!.id);
    const [foreignRun] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId: other!.id, prId: foreignPr.id, status: 'running', source: 'local' as const })
      .returning();
    const pr = await setupRepoAndPr(pg.handle.db, workspaceId);
    const [ownRun] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'running', source: 'local' as const })
      .returning();
    const statusOf = async (id: string) =>
      (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, id)))[0]?.status;
    const res = await app.inject({ method: 'POST', url: `/runs/${foreignRun!.id}/cancel` });
    /** A run of another workspace is reported like a missing one, with the error envelope. */
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBeTruthy();
    /** The foreign run is untouched. */
    expect(await statusOf(foreignRun!.id)).toBe('running');
    /** The owner's cancel still works. */
    const own = await app.inject({ method: 'POST', url: `/runs/${ownRun!.id}/cancel` });
    expect(own.statusCode).toBe(200);
    expect(await statusOf(ownRun!.id)).toBe('cancelled');
  });
});
