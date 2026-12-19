import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { CiExportedVersion, RunTrace } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { DrizzleCiStore } from '../src/modules/ci/infrastructure/repository.js';
import { DrizzleCiUnitOfWork } from '../src/modules/ci/infrastructure/unit-of-work.js';
import type { CiRunWrite, InstallWrite } from '../src/modules/ci/domain/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[ci-store] Docker not available, skipping integration tests.');
}

const exported = (n: number): CiExportedVersion => ({
  exported_at: `2026-12-0${n}T00:00:00.000Z`,
  agent_version: n,
  workflow_version: 1,
  post_as: 'github_review',
  triggers: ['opened'],
  runner_digest: null,
  generated_workflow_blob_sha: 'a'.repeat(40),
  manifest_path: '.devdigest/agents/x.yaml',
  files: [{ path: '.github/workflows/devdigest-review.yml', blob_sha: 'b'.repeat(40) }],
});

/**
 * CI store over real Postgres: installs, runs, ordering, filters, transactions and workspace
 * isolation (AC-47, AC-90 to AC-93, AC-98, AC-104, AC-116, AC-147, AC-160, AC-161).
 */
d('DrizzleCiStore (Postgres)', () => {
  let pg: PgFixture;
  let ws: string;
  let otherWs: string;
  let agentId: string;
  let agent2Id: string;
  let store: DrizzleCiStore;
  let uow: DrizzleCiUnitOfWork;
  let repoSeq = 100;

  beforeAll(async () => {
    pg = await startPg();
    ws = (await seed(pg.handle.db)).workspaceId;
    const db = pg.handle.db;
    const [other] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    otherWs = other!.id;
    const mk = async (workspaceId: string, name: string) =>
      (
        await db
          .insert(t.agents)
          .values({ workspaceId, name, provider: 'openai', model: 'gpt-x', systemPrompt: 'p' })
          .returning()
      )[0]!.id;
    agentId = await mk(ws, 'ci-agent-1');
    agent2Id = await mk(ws, 'ci-agent-2');
    store = new DrizzleCiStore(db);
    uow = new DrizzleCiUnitOfWork(db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const install = (over: Partial<InstallWrite> = {}): InstallWrite => ({
    agentId,
    repo: 'acme/repo',
    githubRepoId: ++repoSeq,
    baseBranch: 'main',
    prNumber: 1,
    prUrl: 'https://github.com/acme/repo/pull/1',
    postAs: 'github_review',
    triggers: ['opened', 'synchronize'],
    agentVersion: 1,
    workflowVersion: 1,
    exportedVersion: exported(1),
    now: '2026-12-01T00:00:00.000Z',
    ...over,
  });

  let runSeq = 1000;
  const run = (over: Partial<CiRunWrite> = {}): CiRunWrite => ({
    ciInstallationId: null,
    agentId,
    agentRunId: null,
    agentName: 'ci-agent-1',
    repo: 'acme/repo',
    githubRepoId: 101,
    githubRunId: ++runSeq,
    runAttempt: 1,
    prNumber: 1,
    prTitle: 'T',
    headSha: 'c'.repeat(40),
    ranAt: '2026-12-10T10:00:00.000Z',
    status: 'succeeded',
    verdict: 'COMMENT',
    verification: 'verified',
    reason: null,
    findingsCount: 2,
    blockers: 0,
    critical: 0,
    warning: 1,
    suggestion: 1,
    costUsd: 0.01,
    durationMs: 1000,
    tokensIn: 10,
    tokensOut: 5,
    provider: 'openai',
    model: 'gpt-x',
    agentVersion: 1,
    runnerVersion: '1.0.0',
    runnerDigest: 'd'.repeat(64),
    skillVersions: { s: 1 },
    githubUrl: 'https://github.com/acme/repo/actions/runs/1',
    source: 'gha',
    ...over,
  });

  it('inserts an installation as pending and updates it appending the exported version (AC-47)', async () => {
    const w = install();
    const first = await store.saveInstall(ws, w);
    /** Contract: a new installation starts pending with one exported version. */
    expect(first.status).toBe('pending');
    expect(first.exportedVersions).toHaveLength(1);
    const second = await store.saveInstall(
      ws,
      install({ githubRepoId: w.githubRepoId, agentVersion: 2, exportedVersion: exported(2), prNumber: 9 }),
    );
    /** Contract: the same repo updates in place and appends the version at the end. */
    expect(second.id).toBe(first.id);
    expect(second.prNumber).toBe(9);
    expect(second.exportedVersions.map((v) => v.agent_version)).toEqual([1, 2]);
    expect((await store.installationByRepoId(ws, w.githubRepoId))?.id).toBe(first.id);
    expect((await store.installationsOfAgent(ws, agentId)).some((i) => i.id === first.id)).toBe(true);
  });

  it('upserts one run per workspace and GitHub run id (AC-98)', async () => {
    const r = run();
    await store.replaceRun(ws, r);
    await store.replaceRun(ws, { ...r, runAttempt: 2, status: 'failed' });
    const page = await store.listRuns(ws, { since: null, cursor: null, limit: 100 });
    const mine = page.items.filter((i) => i.githubRunId === r.githubRunId);
    /** Contract: a second write with the same run id replaces the first. */
    expect(mine).toHaveLength(1);
    expect(mine[0]?.runAttempt).toBe(2);
    const attempts = await store.storedAttempts(ws, [r.githubRunId]);
    expect(attempts.get(r.githubRunId)?.final).toBe(true);
  });

  it('rolls back all three writes when the unit of work throws (AC-90)', async () => {
    const r = run();
    await expect(
      uow.run(async (s) => {
        const agentRunId = await s.insertCiAgentRun(ws, {
          agentId, ranAt: r.ranAt!, provider: 'openai', model: 'm', durationMs: 1, tokensIn: 1, tokensOut: 1,
          costUsd: null, findingsCount: 0, blockers: 0, score: 100, grounding: 'ok',
        });
        await s.saveCiTrace(agentRunId, { config: { agent: 'a', model: 'm', source: 'ci' } } as RunTrace);
        await s.replaceRun(ws, { ...r, agentRunId });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    /** Contract: nothing of the failed operation is visible afterwards. */
    expect((await store.storedAttempts(ws, [r.githubRunId])).size).toBe(0);
    const ciAgentRuns = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.source, 'ci'));
    expect(ciAgentRuns).toHaveLength(0);
  });

  it('replacing an attempt deletes the old agent_runs row and creates no reviews (AC-91, AC-92, AC-93, AC-147)', async () => {
    const r = run();
    const mkAgentRun = (s: DrizzleCiStore) =>
      s.insertCiAgentRun(ws, {
        agentId, ranAt: r.ranAt!, provider: 'openai', model: 'm', durationMs: 1, tokensIn: 1, tokensOut: 1,
        costUsd: 0.5, findingsCount: 1, blockers: 0, score: 90, grounding: 'ok',
      });
    const oldId = await uow.run(async (s) => {
      const id = await mkAgentRun(s);
      await s.saveCiTrace(id, { config: { agent: 'a', model: 'm', source: 'ci' } } as RunTrace);
      await s.replaceRun(ws, { ...r, agentRunId: id });
      return id;
    });
    const [row] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, oldId));
    /** Contract: a CI agent run is source ci, done, with no PR, batch or multi-agent run. */
    expect(row).toMatchObject({ source: 'ci', status: 'done', prId: null, batchId: null, multiAgentRunId: null });
    expect(await pg.handle.db.select().from(t.runTraces).where(eq(t.runTraces.runId, oldId))).toHaveLength(1);

    const newId = await uow.run(async (s) => {
      const stored = (await s.storedAttempts(ws, [r.githubRunId])).get(r.githubRunId);
      if (stored?.agentRunId) await s.deleteAgentRun(ws, stored.agentRunId);
      const id = await mkAgentRun(s);
      await s.replaceRun(ws, { ...r, runAttempt: 2, agentRunId: id });
      return id;
    });
    /** Contract: the earlier attempt's agent_runs row (and its trace) is gone. */
    expect(await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, oldId))).toHaveLength(0);
    expect(await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, newId))).toHaveLength(1);
    /** Contract: the seed owns its own review rows, so only rows tied to this CI agent or run are asserted. */
    expect(await pg.handle.db.select().from(t.reviews).where(eq(t.reviews.agentId, agentId))).toHaveLength(0);
    expect(await pg.handle.db.select().from(t.reviews).where(eq(t.reviews.runId, newId))).toHaveLength(0);
    expect(
      await pg.handle.db.select().from(t.findings).innerJoin(t.reviews, eq(t.findings.reviewId, t.reviews.id)).where(eq(t.reviews.agentId, agentId)),
    ).toHaveLength(0);
  });

  it('sorts newest first with ties by run id and pages by keyset (AC-104)', async () => {
    const base = 5000;
    const same = '2026-11-01T00:00:00.000Z';
    for (const [i, ranAt] of [[1, same], [2, same], [3, same], [4, '2026-11-02T00:00:00.000Z'], [5, null]] as const) {
      await store.replaceRun(ws, run({ githubRunId: base + i, ranAt, repo: 'order/repo' }));
    }
    const p1 = await store.listRuns(ws, { repo: 'order/repo', since: null, cursor: null, limit: 2 });
    /** Contract: ran_at DESC, ties github_run_id DESC, NULL ran_at last. */
    expect(p1.items.map((i) => i.githubRunId)).toEqual([base + 4, base + 3]);
    const p2 = await store.listRuns(ws, { repo: 'order/repo', since: null, cursor: p1.next, limit: 2 });
    expect(p2.items.map((i) => i.githubRunId)).toEqual([base + 2, base + 1]);
    const p3 = await store.listRuns(ws, { repo: 'order/repo', since: null, cursor: p2.next, limit: 2 });
    expect(p3.items.map((i) => i.githubRunId)).toEqual([base + 5]);
    expect(p3.next).toBeNull();
  });

  it('filters by status table, repo and agent (AC-116)', async () => {
    const repo = 'filters/repo';
    const rows: [number, Partial<CiRunWrite>][] = [
      [6001, { status: 'succeeded', verification: 'verified' }],
      [6002, { status: 'no_findings', verification: 'verified' }],
      [6003, { status: 'running', verification: null }],
      [6004, { status: 'failed', verification: null }],
      [6005, { status: 'succeeded', verification: 'unverified' }],
      [6006, { status: 'failed', verification: 'unverified' }],
      [6007, { status: 'succeeded', verification: 'verified', agentId: agent2Id }],
    ];
    for (const [id, over] of rows) await store.replaceRun(ws, run({ githubRunId: id, repo, ...over }));
    const ids = async (status?: 'running' | 'completed' | 'failed' | 'unverified', agent?: string) =>
      (await store.listRuns(ws, { repo, status, agentId: agent, since: null, cursor: null, limit: 50 })).items
        .map((i) => i.githubRunId)
        .sort();
    /** Contract: each display status maps to its condition on status and verification. */
    expect(await ids('completed')).toEqual([6001, 6002, 6007]);
    expect(await ids('running')).toEqual([6003]);
    expect(await ids('failed')).toEqual([6004]);
    expect(await ids('unverified')).toEqual([6005, 6006]);
    expect(await ids(undefined, agent2Id)).toEqual([6007]);
    expect((await ids()).length).toBe(7);
  });

  it('applies the since bound (AC-160)', async () => {
    const repo = 'since/repo';
    await store.replaceRun(ws, run({ githubRunId: 7001, repo, ranAt: '2026-01-01T00:00:00.000Z' }));
    await store.replaceRun(ws, run({ githubRunId: 7002, repo, ranAt: '2026-12-15T00:00:00.000Z' }));
    const page = await store.listRuns(ws, { repo, since: '2026-12-01T00:00:00.000Z', cursor: null, limit: 50 });
    /** Contract: only runs started at or after the bound. */
    expect(page.items.map((i) => i.githubRunId)).toEqual([7002]);
  });

  it('reports whether the workspace has runs or installations (AC-161)', async () => {
    expect(await store.hasRuns(ws)).toBe(true);
    expect(await store.hasInstallations(ws)).toBe(true);
    /** Contract: an empty workspace reports false for both. */
    expect(await store.hasRuns(otherWs)).toBe(false);
    expect(await store.hasInstallations(otherWs)).toBe(false);
  });

  it('does not show another workspace data', async () => {
    const w = install({ githubRepoId: 9999 });
    await store.saveInstall(ws, w);
    await store.replaceRun(ws, run({ githubRunId: 9001 }));
    /** Contract: every read is workspace-scoped. */
    expect(await store.installationByRepoId(otherWs, 9999)).toBeUndefined();
    expect(await store.installationsOfWorkspace(otherWs)).toEqual([]);
    expect((await store.listRuns(otherWs, { since: null, cursor: null, limit: 50 })).items).toEqual([]);
    expect((await store.storedAttempts(otherWs, [9001])).size).toBe(0);
  });
});
