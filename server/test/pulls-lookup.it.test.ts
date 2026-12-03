/**
 * GET /pulls/lookup against a real Postgres (Testcontainers): seeded PR resolution, case-insensitive
 * repo names, both 404 reasons, 422 query validation, workspace scoping and route priority over
 * `/pulls/:id`. Gated on Docker like the other integration tests.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

d('GET /pulls/lookup (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let seededRepoId: string;

  const lookup = (repo: string, number: string) =>
    app.inject({ method: 'GET', url: `/pulls/lookup?repo=${encodeURIComponent(repo)}&number=${number}` });

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    app = await buildApp({ config: config(), db: pg.handle.db });

    const db = pg.handle.db;
    const [repo] = await db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    seededRepoId = repo!.id;

    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other-ws' }).returning();
    const [otherRepo] = await db
      .insert(t.repos)
      .values({ workspaceId: otherWs!.id, owner: 'other', name: 'secret', fullName: 'other/secret' })
      .returning();
    await db.insert(t.pullRequests).values({
      workspaceId: otherWs!.id,
      repoId: otherRepo!.id,
      number: 5,
      title: 'Hidden',
      author: 'x',
      branch: 'b',
      base: 'main',
      headSha: 'ff',
      status: 'open',
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('resolves the seeded PR', async () => {
    const res = await lookup('acme/payments-api', '482');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ repo_id: seededRepoId, repo_full_name: 'acme/payments-api', number: 482 });
    expect(typeof body.pr_id).toBe('string');
    expect(typeof body.head_sha).toBe('string');
  });

  it('matches the repo name case-insensitively and keeps the stored casing', async () => {
    const res = await lookup('ACME/Payments-API', '482');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ repo_full_name: 'acme/payments-api', number: 482 });
  });

  it('answers 404 pr_not_synced with repo_id for a connected repo', async () => {
    const res = await lookup('acme/payments-api', '999999');
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toMatchObject({
      code: 'not_found',
      details: { reason: 'pr_not_synced', repo_id: seededRepoId },
    });
  });

  it('answers 404 repo_not_connected for an unknown repo', async () => {
    const res = await lookup('nope/nope', '1');
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toMatchObject({ code: 'not_found', details: { reason: 'repo_not_connected' } });
  });

  it('does not expose a repo or PR of another workspace', async () => {
    const res = await lookup('other/secret', '5');
    expect(res.statusCode).toBe(404);
    expect(res.json().error.details).toEqual({ reason: 'repo_not_connected' });
  });

  it('answers 422 for an invalid repo or number', async () => {
    for (const [repo, number] of [
      ['bad', '1'],
      ['acme/payments-api', '0'],
      ['acme/payments-api', 'x'],
      ['acme/payments-api', '2147483648'],
    ] as const) {
      const res = await lookup(repo, number);
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('validation_error');
    }
  });

  it('is routed to the lookup handler, not the uuid-validated /pulls/:id', async () => {
    const res = await lookup('acme/payments-api', '482');
    expect(res.statusCode).not.toBe(422);
    expect(res.json().pr_id).toBeDefined();
  });
});
