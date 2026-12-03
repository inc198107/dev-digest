/**
 * GET /pulls/:id/blast against a real Postgres (Testcontainers). The repo's `clone_path` points to a
 * directory that does not exist, so a green run proves the persistent index (symbols, references,
 * file_rank, file_facts, file_edges, repo_index_state) is the only source. Covers the response
 * schema, cross-file callers, the SQL filter for self-references, endpoints through the import walk,
 * the per-symbol cap, limits, `indexed_sha`, the `partial` index state, 404/422 and workspace
 * scoping. Gated on Docker like the other integration tests.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { BlastRadius } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[blast-route] Docker not available, skipping integration tests.');
}

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** Commit the fixture index was built from. */
const INDEXED_SHA = 'abc123def456';

/** Number of distinct caller files of the second symbol (above the cap of 20). */
const MANY_CALLERS = 25;

/** Clone directory that is never created: any read of the clone would fail. */
const MISSING_CLONE = '/nonexistent/devdigest-blast-clone';

d('GET /pulls/:id/blast (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let repoId: string;
  let prId: string;
  let otherWsPrId: string;

  const blast = (id: string) => app.inject({ method: 'GET', url: `/pulls/${id}/blast` });

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    app = await buildApp({ config: config(), db: pg.handle.db });
    const db = pg.handle.db;

    const [seeded] = await db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    const workspaceId = seeded!.workspaceId;

    const [repo] = await db
      .insert(t.repos)
      .values({
        workspaceId,
        owner: 'blast',
        name: 'fixture',
        fullName: 'blast/fixture',
        clonePath: MISSING_CLONE,
      })
      .returning();
    repoId = repo!.id;

    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: 1,
        title: 'Change helpers',
        author: 'dev',
        branch: 'feat',
        base: 'main',
        headSha: INDEXED_SHA,
        status: 'open',
      })
      .returning();
    prId = pr!.id;
    await db.insert(t.prFiles).values({ prId, path: 'src/helpers.ts', additions: 3, deletions: 1 });

    await db.insert(t.repoIndexState).values({
      repoId,
      lastIndexedSha: INDEXED_SHA,
      indexerVersion: 1,
      status: 'full',
      filesIndexed: 5,
    });

    await db.insert(t.symbols).values([
      { repoId, path: 'src/helpers.ts', name: 'rowsToX', kind: 'function', line: 1, endLine: 10, exported: true },
      { repoId, path: 'src/helpers.ts', name: 'mapRow', kind: 'function', line: 12, endLine: 20, exported: true },
      { repoId, path: 'src/routes.ts', name: 'listRoutes', kind: 'function', line: 1, endLine: 30, exported: true },
      { repoId, path: 'src/models.ts', name: 'loadModels', kind: 'function', line: 1, endLine: 30, exported: true },
    ]);

    const manyFiles = Array.from(
      { length: MANY_CALLERS },
      (_, i) => `src/many/c${String(i + 1).padStart(2, '0')}.ts`,
    );
    await db.insert(t.references).values([
      { repoId, fromPath: 'src/routes.ts', toSymbol: 'rowsToX', line: 10, declFile: 'src/helpers.ts' },
      { repoId, fromPath: 'src/models.ts', toSymbol: 'rowsToX', line: 12, declFile: 'src/helpers.ts' },
      { repoId, fromPath: 'src/helpers.ts', toSymbol: 'rowsToX', line: 5, declFile: 'src/helpers.ts' },
      ...manyFiles.map((fromPath) => ({
        repoId,
        fromPath,
        toSymbol: 'mapRow',
        line: 3,
        declFile: 'src/helpers.ts',
      })),
    ]);

    await db.insert(t.fileRank).values([
      { repoId, filePath: 'src/routes.ts', pagerank: 0.4, hotness: 0, rank: 0.4, percentile: 90 },
      { repoId, filePath: 'src/models.ts', pagerank: 0.2, hotness: 0, rank: 0.2, percentile: 60 },
    ]);

    await db.insert(t.fileFacts).values([
      { repoId, filePath: 'src/routes.ts', endpoints: ['GET /x', 'PUT /x'], crons: [] },
      { repoId, filePath: 'src/app.ts', endpoints: ['GET /health'], crons: [] },
    ]);

    await db.insert(t.fileEdges).values([{ repoId, fromFile: 'src/app.ts', toFile: 'src/models.ts' }]);

    const [otherWs] = await db.insert(t.workspaces).values({ name: 'blast-other-ws' }).returning();
    const [otherRepo] = await db
      .insert(t.repos)
      .values({ workspaceId: otherWs!.id, owner: 'other', name: 'blast', fullName: 'other/blast' })
      .returning();
    const [otherPr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: otherWs!.id,
        repoId: otherRepo!.id,
        number: 7,
        title: 'Hidden',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'ff',
        status: 'open',
      })
      .returning();
    otherWsPrId = otherPr!.id;
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  /** @returns The parsed blast body of the fixture PR, asserting a 200. */
  async function getFixtureBlast(): Promise<BlastRadius> {
    const res = await blast(prId);
    expect(res.statusCode).toBe(200);
    return res.json() as BlastRadius;
  }

  it('answers 200 with a body that satisfies the BlastRadius contract', async () => {
    const res = await blast(prId);
    expect(res.statusCode).toBe(200);
    expect(BlastRadius.safeParse(res.json()).success).toBe(true);
    expect(res.json().degraded).toBe(false);
    expect(res.json().reason).toBeNull();
  });

  it('lists callers from two different files for the changed symbol', async () => {
    const body = await getFixtureBlast();
    const sym = body.downstream.find((x) => x.symbol === 'rowsToX');
    expect(sym).toBeDefined();
    expect(sym!.file).toBe('src/helpers.ts');
    expect(sym!.callers.length).toBeGreaterThanOrEqual(2);
    expect(new Set(sym!.callers.map((c) => c.file))).toEqual(new Set(['src/routes.ts', 'src/models.ts']));
    expect(sym!.total_callers).toBe(2);
  });

  it('excludes the declaring file from the callers (self-reference filtered in SQL)', async () => {
    const body = await getFixtureBlast();
    for (const group of body.downstream) {
      expect(group.callers.map((c) => c.file)).not.toContain('src/helpers.ts');
    }
  });

  it('attributes GET /x on the symbol and GET /health through the second import hop', async () => {
    const body = await getFixtureBlast();
    const sym = body.downstream.find((x) => x.symbol === 'rowsToX');
    expect(sym!.endpoints_affected).toContain('GET /x');
    expect(sym!.endpoints_affected).toContain('PUT /x');
    expect(sym!.endpoints_affected).toContain('GET /health');
  });

  it('caps the second symbol at 20 callers and reports total_callers 25', async () => {
    const body = await getFixtureBlast();
    const sym = body.downstream.find((x) => x.symbol === 'mapRow');
    expect(sym).toBeDefined();
    expect(sym!.callers).toHaveLength(20);
    expect(sym!.total_callers).toBe(MANY_CALLERS);
  });

  it('reports the applied limits', async () => {
    const body = await getFixtureBlast();
    expect(body.limits).toEqual({ max_callers_per_symbol: 20, bfs_depth: 2 });
  });

  it('takes indexed_sha from the index state', async () => {
    const body = await getFixtureBlast();
    expect(body.indexed_sha).toBe(INDEXED_SHA);
  });

  it('marks a partial index as degraded with reason index_partial and still returns callers', async () => {
    const db = pg.handle.db;
    await db.update(t.repoIndexState).set({ status: 'partial' }).where(eq(t.repoIndexState.repoId, repoId));
    try {
      const res = await blast(prId);
      expect(res.statusCode).toBe(200);
      const body = res.json() as BlastRadius;
      expect(BlastRadius.safeParse(body).success).toBe(true);
      expect(body.degraded).toBe(true);
      expect(body.reason).toBe('index_partial');
      expect(body.downstream.find((x) => x.symbol === 'rowsToX')).toBeDefined();
    } finally {
      await db.update(t.repoIndexState).set({ status: 'full' }).where(eq(t.repoIndexState.repoId, repoId));
    }
  });

  it('answers 404 not_found for an unknown PR id', async () => {
    const res = await blast('3f2b8c1e-5d4a-4c7b-9e6f-1a2b3c4d5e6f');
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });

  it('answers 422 for a malformed PR id', async () => {
    const res = await blast('abc');
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
  });

  it('does not expose a PR of another workspace', async () => {
    const res = await blast(otherWsPrId);
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });
});
