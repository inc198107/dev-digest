import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PATCH = '@@ -1,2 +1,3 @@\n a\n+b\n c';

/**
 * Eval case routes over a real Postgres (SPEC-05 S-cases.it): creation from a finding, the
 * error envelope, edit/confirm/delete, the finding link in reviews and workspace isolation.
 */
d('eval cases routes (Postgres)', () => {
  let pg: PgFixture;
  let wsId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces).limit(1);
    wsId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  /**
   * @returns A fresh app over the test database, kept off the network.
   */
  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient(), ...offlineOverrides() },
    });
  }

  interface Fixture {
    workspaceId: string;
    agentId: string;
    prId: string;
    reviewId: string;
    accepted: string;
    dismissed: string;
    plain: string;
    outside: string;
  }

  /**
   * Insert an own repo, PR with patches, agent, review and findings.
   * @param opts `patch` overrides the stored patch; `workspaceId` places everything elsewhere.
   * @returns The ids.
   */
  async function fixture(opts: { patch?: string | null; workspaceId?: string } = {}): Promise<Fixture> {
    const db = pg.handle.db;
    const workspaceId = opts.workspaceId ?? wsId;
    const tag = randomUUID().slice(0, 8);
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'o', name: `r-${tag}`, fullName: `o/r-${tag}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'My PR',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'sha1',
        body: 'PR body',
      })
      .returning();
    await db.insert(t.prFiles).values({
      prId: pr!.id,
      path: 'a.ts',
      patch: opts.patch === undefined ? PATCH : opts.patch,
    });
    const [agent] = await db
      .insert(t.agents)
      .values({ workspaceId, name: `ag-${tag}`, provider: 'openai', model: 'm', systemPrompt: 's' })
      .returning();
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, agentId: agent!.id, kind: 'review' })
      .returning();
    const base = {
      reviewId: review!.id,
      file: 'a.ts',
      startLine: 2,
      endLine: 2,
      severity: 'WARNING',
      category: 'bug',
      rationale: 'why',
      confidence: 0.9,
    };
    const rows = await db
      .insert(t.findings)
      .values([
        { ...base, title: 'Accepted `foo` finding', acceptedAt: new Date() },
        { ...base, title: 'Dismissed finding', dismissedAt: new Date() },
        { ...base, title: 'Undecided finding' },
        { ...base, title: 'Outside', startLine: 90, endLine: 91, acceptedAt: new Date() },
      ])
      .returning();
    return {
      workspaceId,
      agentId: agent!.id,
      prId: pr!.id,
      reviewId: review!.id,
      accepted: rows[0]!.id,
      dismissed: rows[1]!.id,
      plain: rows[2]!.id,
      outside: rows[3]!.id,
    };
  }

  /**
   * @returns The id of a second workspace.
   */
  async function otherWorkspace(): Promise<string> {
    const [ws] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID().slice(0, 8)}` })
      .returning();
    return ws!.id;
  }

  /**
   * @param f The fixture ids.
   * @returns The review row, PR row and PR file rows of the fixture, for before/after comparison.
   */
  async function reviewData(f: Fixture) {
    const db = pg.handle.db;
    return {
      review: await db.select().from(t.reviews).where(eq(t.reviews.id, f.reviewId)),
      pull: await db.select().from(t.pullRequests).where(eq(t.pullRequests.id, f.prId)),
      files: await db.select().from(t.prFiles).where(eq(t.prFiles.prId, f.prId)),
    };
  }

  /**
   * @returns The number of eval cases in the database.
   */
  async function caseCount(): Promise<number> {
    const [row] = await pg.handle.db.select({ n: count() }).from(t.evalCases);
    return row!.n;
  }

  it('SPEC-05 AC-4 AC-6 AC-8 AC-9 AC-10 AC-11 AC-26 AC-20 accepted finding gives an active must_find case with a frozen diff', async () => {
    const f = await fixture();
    const app = await makeApp();
    const before = await pg.handle.db.select().from(t.findings).where(eq(t.findings.id, f.accepted));
    const dataBefore = await reviewData(f);
    const res = await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` });
    /** creation answers 201 */
    expect(res.statusCode).toBe(201);
    const body = res.json();
    /** accepted finding gives an active must_find case named by the title, with the PR frozen */
    expect(body).toMatchObject({
      type: 'must_find',
      status: 'active',
      name: 'Accepted `foo` finding',
      agent_id: f.agentId,
      source_finding_id: f.accepted,
      last_result: null,
      input_meta: { number: 1, repo_full_name: expect.stringMatching(/^o\/r-/), title: 'My PR', body: 'PR body', head_sha: 'sha1' },
      expected_output: [{ file: 'a.ts', start_line: 2, end_line: 2, category: 'bug', must_mention: ['foo'] }],
    });
    /** the frozen diff is assembled from the stored patch */
    expect(body.input_diff).toContain('diff --git a/a.ts b/a.ts');
    const after = await pg.handle.db.select().from(t.findings).where(eq(t.findings.id, f.accepted));
    /** creating a case leaves the finding row untouched (AC-20) */
    expect(after).toEqual(before);
    /** and leaves the review row, the PR row and the PR files untouched (AC-20) */
    expect(await reviewData(f)).toEqual(dataBefore);
    await app.close();
  });

  it('SPEC-05 AC-6 dismissed finding gives a draft must_not_flag case; confirm makes it active (AC-49)', async () => {
    const f = await fixture();
    const app = await makeApp();
    const before = await pg.handle.db.select().from(t.findings).where(eq(t.findings.id, f.dismissed));
    const dataBefore = await reviewData(f);
    const created = (await app.inject({ method: 'POST', url: `/findings/${f.dismissed}/eval-case` })).json();
    /** creating a case from a dismissed finding leaves its row, review and PR data unchanged (AC-20) */
    expect(await pg.handle.db.select().from(t.findings).where(eq(t.findings.id, f.dismissed))).toEqual(before);
    expect(await reviewData(f)).toEqual(dataBefore);
    /** dismissed finding gives a draft must_not_flag case */
    expect(created).toMatchObject({ type: 'must_not_flag', status: 'draft' });
    const confirmed = await app.inject({ method: 'POST', url: `/eval-cases/${created.id}/confirm` });
    /** confirm turns the draft into an active case */
    expect(confirmed.json()).toMatchObject({ status: 'active' });
    await app.close();
  });

  it('SPEC-05 AC-12 a PR without patches gives 422 and no row', async () => {
    const f = await fixture({ patch: null });
    const app = await makeApp();
    const n = await caseCount();
    const res = await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` });
    /** empty diff answers 422 */
    expect(res.statusCode).toBe(422);
    /** the error carries a code and a message (AC-140) */
    expect(res.json().error).toMatchObject({ code: 'validation_error', message: expect.any(String) });
    /** no case row was written */
    expect(await caseCount()).toBe(n);
    await app.close();
  });

  it('SPEC-05 AC-13 a finding outside the hunks gives 422', async () => {
    const f = await fixture();
    const app = await makeApp();
    const res = await app.inject({ method: 'POST', url: `/findings/${f.outside}/eval-case` });
    /** a location outside the diff is refused */
    expect(res.statusCode).toBe(422);
    await app.close();
  });

  it('SPEC-05 AC-14 a second create gives 409 with details.case_id', async () => {
    const f = await fixture();
    const app = await makeApp();
    const first = (await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` })).json();
    const res = await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` });
    /** duplicate answers 409 */
    expect(res.statusCode).toBe(409);
    /** the error names the existing case */
    expect(res.json().error).toMatchObject({ code: 'conflict', details: { case_id: first.id } });
    await app.close();
  });

  it('SPEC-05 AC-148 an undecided finding gives 422', async () => {
    const f = await fixture();
    const app = await makeApp();
    const n = await caseCount();
    const res = await app.inject({ method: 'POST', url: `/findings/${f.plain}/eval-case` });
    /** undecided finding answers 422 */
    expect(res.statusCode).toBe(422);
    /** and stores nothing */
    expect(await caseCount()).toBe(n);
    await app.close();
  });

  it('SPEC-05 AC-149 a deleted agent gives 404', async () => {
    const f = await fixture();
    await pg.handle.db.delete(t.agents).where(eq(t.agents.id, f.agentId));
    const app = await makeApp();
    const res = await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` });
    /** review stays but its agent is gone: 404 */
    expect(res.statusCode).toBe(404);
    /** with the not_found code */
    expect(res.json().error.code).toBe('not_found');
    await app.close();
  });

  it('SPEC-05 AC-18 AC-29 AC-38 delete answers 204 then the case is 404; unknown id is 404', async () => {
    const f = await fixture();
    const app = await makeApp();
    const created = (await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` })).json();
    const del = await app.inject({ method: 'DELETE', url: `/eval-cases/${created.id}` });
    /** delete answers 204 */
    expect(del.statusCode).toBe(204);
    const get = await app.inject({ method: 'GET', url: `/eval-cases/${created.id}` });
    /** a deleted case is gone */
    expect(get.statusCode).toBe(404);
    const unknown = await app.inject({ method: 'GET', url: `/eval-cases/${randomUUID()}` });
    /** an unknown id is 404 */
    expect(unknown.statusCode).toBe(404);
    await app.close();
  });

  it('SPEC-05 AC-21 reviews carry eval_case_id on the linked finding only, and null again after delete', async () => {
    const f = await fixture();
    const app = await makeApp();
    const created = (await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` })).json();
    const read = async () => {
      const res = await app.inject({ method: 'GET', url: `/pulls/${f.prId}/reviews` });
      return res.json()[0].findings as Array<{ id: string; eval_case_id: string | null }>;
    };
    const linked = await read();
    /** the linked finding exposes its case id */
    expect(linked.find((x) => x.id === f.accepted)?.eval_case_id).toBe(created.id);
    /** every other finding exposes null */
    expect(linked.filter((x) => x.id !== f.accepted).every((x) => x.eval_case_id === null)).toBe(true);
    await app.inject({ method: 'DELETE', url: `/eval-cases/${created.id}` });
    /** after delete the link is gone */
    expect((await read()).every((x) => x.eval_case_id === null)).toBe(true);
    await app.close();
  });

  it('SPEC-05 AC-44 AC-45 AC-46 AC-106 PUT validates name and expectations and accepts a new category', async () => {
    const f = await fixture();
    const app = await makeApp();
    const created = (await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` })).json();
    const exp = created.expected_output[0];
    const put = (payload: unknown) =>
      app.inject({ method: 'PUT', url: `/eval-cases/${created.id}`, payload: payload as object });
    const blank = await put({ name: ' ', notes: null, expected_output: [exp] });
    /** blank name is 422 */
    expect(blank.statusCode).toBe(422);
    const bad = await put({ name: 'n', notes: null, expected_output: [exp, { ...exp, start_line: 5, end_line: 2 }] });
    /** malformed expectation is 422 naming its position */
    expect(bad.json().error.message).toContain('Expectation 2');
    const outside = await put({
      name: 'n',
      notes: null,
      expected_output: [exp, { ...exp, start_line: 80, end_line: 81 }],
    });
    /** location outside the diff is 422 naming its position */
    expect(outside.json().error.message).toContain('Expectation 2');
    const ok = await put({ name: 'renamed', notes: 'n', expected_output: [{ ...exp, category: 'security' }] });
    /** a new category is accepted */
    expect(ok.statusCode).toBe(200);
    /** and persisted */
    expect(ok.json()).toMatchObject({ name: 'renamed', expected_output: [{ category: 'security' }] });
    await app.close();
  });

  it('SPEC-05 AC-23 AC-26 the agent list returns summaries newest first', async () => {
    const f = await fixture();
    const app = await makeApp();
    await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` });
    await app.inject({ method: 'POST', url: `/findings/${f.dismissed}/eval-case` });
    const res = await app.inject({ method: 'GET', url: `/agents/${f.agentId}/eval-cases` });
    const list = res.json();
    /** two cases listed, newest first */
    expect(list.map((c: { type: string }) => c.type)).toEqual(['must_not_flag', 'must_find']);
    /** summaries omit the heavy fields and a never-run case has no last result */
    expect(list[0]).not.toHaveProperty('input_diff');
    expect(list[0].last_result).toBeNull();
    await app.close();
  });

  it('SPEC-05 AC-138 AC-139 finding, case and agent of another workspace are 404', async () => {
    const other = await otherWorkspace();
    const f = await fixture({ workspaceId: other });
    const app = await makeApp();
    const create = await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` });
    /** a foreign finding is 404 */
    expect(create.statusCode).toBe(404);
    const list = await app.inject({ method: 'GET', url: `/agents/${f.agentId}/eval-cases` });
    /** a foreign agent is 404 */
    expect(list.statusCode).toBe(404);
    const [foreign] = await pg.handle.db
      .insert(t.evalCases)
      .values({
        workspaceId: other,
        ownerKind: 'agent',
        ownerId: f.agentId,
        agentId: f.agentId,
        name: 'x',
        type: 'must_find',
        status: 'active',
        inputDiff: 'd',
        inputFiles: [],
        inputMeta: { number: 1, repo_full_name: 'o/r', title: 't', body: '', head_sha: 's' },
        expectedOutput: [],
      })
      .returning();
    const get = await app.inject({ method: 'GET', url: `/eval-cases/${foreign!.id}` });
    /** a foreign case is 404 */
    expect(get.statusCode).toBe(404);
    await app.close();
  });

  it('SPEC-05 AC-143 deleting the finding keeps the case with a null source_finding_id', async () => {
    const f = await fixture();
    const app = await makeApp();
    const created = (await app.inject({ method: 'POST', url: `/findings/${f.accepted}/eval-case` })).json();
    await pg.handle.db.delete(t.findings).where(eq(t.findings.id, f.accepted));
    const res = await app.inject({ method: 'GET', url: `/eval-cases/${created.id}` });
    /** the case survives with its link cleared */
    expect(res.json()).toMatchObject({ id: created.id, source_finding_id: null });
    await app.close();
  });
});
