import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import type {
  LLMProvider,
  Review,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { offlineOverrides } from './helpers/offline.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n a\n+b\n c';

/** Counting fake of the OpenRouter provider; call number `gateAt` waits until `release()`. */
class CountingLlm implements LLMProvider {
  readonly id = 'openrouter' as const;
  calls = 0;
  private readonly waiters = new Map<number, (() => void)[]>();
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => undefined;

  /**
   * @param gateAt 1-based call that holds until `release()`; 0 holds nothing.
   */
  constructor(private readonly gateAt = 0) {
    if (gateAt > 0) this.gate = new Promise<void>((resolve) => (this.open = resolve));
  }

  /**
   * @param n 1-based call number.
   * @returns Resolves once the n-th call has started.
   */
  reached(n: number): Promise<void> {
    if (this.calls >= n) return Promise.resolve();
    return new Promise((resolve) => {
      const list = this.waiters.get(n) ?? [];
      list.push(resolve);
      this.waiters.set(n, list);
    });
  }

  /** Let the held call answer. */
  release(): void {
    this.open();
  }

  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('not used');
  }
  async embed(): Promise<number[][]> {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const call = ++this.calls;
    for (const resolve of this.waiters.get(call) ?? []) resolve();
    if (call === this.gateAt) await this.gate;
    const review: Review = {
      verdict: 'comment',
      summary: 's',
      score: 80,
      findings: [
        {
          id: 'f0',
          severity: 'WARNING',
          category: 'bug',
          title: 'Problem with foo',
          file: 'a.ts',
          start_line: 2,
          end_line: 2,
          rationale: 'why',
          confidence: 0.9,
          kind: 'finding',
        },
      ],
    };
    return {
      data: review as unknown as T,
      model: req.model,
      tokensIn: 1,
      tokensOut: 1,
      costUsd: 0.01,
      raw: '{}',
      attempts: 1,
    };
  }
}

/** Collects the detached eval loops so tests can await them. */
class Collector {
  private pending: Promise<void>[] = [];

  /**
   * @param task The detached eval loop.
   */
  readonly run = (task: () => Promise<void>): void => {
    this.pending.push(task());
  };

  /** @returns Resolves when every collected loop has finished. */
  async drain(): Promise<void> {
    while (this.pending.length > 0) await Promise.all(this.pending.splice(0));
  }
}

/**
 * SPEC-05 S-runs.it: eval runs over a real Postgres with a counting fake provider and an awaited
 * `background` collector.
 */
d('eval runs routes (Postgres)', () => {
  let pg: PgFixture;
  let wsId: string;
  let clock = Date.parse('2026-01-01T00:00:00Z');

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
   * @param llm The fake provider, or undefined for an app without any provider key.
   * @returns A fresh app over the test database plus its background collector.
   */
  async function makeApp(llm?: LLMProvider) {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    const bg = new Collector();
    const base = { git: new MockGitClient(), github: new MockGitHubClient(), evalBackground: bg.run };
    const app = await buildApp({
      config,
      db: pg.handle.db,
      /**
       * Without an LLM (the AC-65 case) `offlineOverrides()` is deliberately not spread: it would inject a
       * mocked openrouter and defeat the missing-key premise. The empty `MockSecretsProvider` still keeps
       * `~/.devdigest/secrets.json` unread, and `container.llm()` throws `ConfigError` before any client
       * is built, so no real OpenRouter call is possible.
       */
      overrides: llm
        ? { ...base, ...offlineOverrides({ openrouter: llm }) }
        : { ...base, secrets: new MockSecretsProvider() },
    });
    return { app, bg };
  }

  /**
   * @param workspaceId Workspace of the agent.
   * @returns The id of a new openrouter agent.
   */
  async function newAgent(workspaceId = wsId): Promise<string> {
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId,
        name: `ag-${randomUUID().slice(0, 8)}`,
        provider: 'openrouter',
        model: 'm',
        systemPrompt: 'prompt v1',
      })
      .returning();
    return agent!.id;
  }

  /**
   * Insert a case row with strictly increasing creation time.
   * @param agentId Owner agent.
   * @param opts Case type, status, category of the expectation and workspace.
   * @returns The case id.
   */
  async function newCase(
    agentId: string,
    opts: {
      type?: 'must_find' | 'must_not_flag';
      status?: 'draft' | 'active';
      category?: string;
      workspaceId?: string;
    } = {},
  ): Promise<string> {
    clock += 1000;
    const [row] = await pg.handle.db
      .insert(t.evalCases)
      .values({
        workspaceId: opts.workspaceId ?? wsId,
        ownerKind: 'agent',
        ownerId: agentId,
        agentId,
        type: opts.type ?? 'must_find',
        status: opts.status ?? 'active',
        name: `case-${clock}`,
        inputDiff: DIFF,
        inputFiles: ['a.ts'],
        inputMeta: { number: 1, repo_full_name: 'o/r', title: 'PR title', body: 'PR body', head_sha: 's' },
        expectedOutput: [
          {
            file: 'a.ts',
            start_line: 2,
            end_line: 2,
            category: opts.category ?? 'bug',
            must_mention: ['foo'],
          },
        ],
        createdAt: new Date(clock),
      })
      .returning();
    return row!.id;
  }

  /**
   * @param app The app.
   * @param agentId Agent id.
   * @param body Optional start body.
   * @returns The inject response of the start request.
   */
  function start(app: Awaited<ReturnType<typeof makeApp>>['app'], agentId: string, body?: object) {
    return app.inject({
      method: 'POST',
      url: `/agents/${agentId}/eval-runs`,
      ...(body ? { payload: body } : {}),
    });
  }

  /**
   * @param app The app.
   * @param runId Run id.
   * @returns The parsed run detail.
   */
  async function detail(app: Awaited<ReturnType<typeof makeApp>>['app'], runId: string) {
    return (await app.inject({ method: 'GET', url: `/eval-runs/${runId}` })).json();
  }

  it('SPEC-05 AC-56 AC-80 AC-57 AC-58 AC-60 a start answers 202 running while the loop is held, progress is k of N, then done', async () => {
    const llm = new CountingLlm(2);
    const { app, bg } = await makeApp(llm);
    const agentId = await newAgent();
    const caseId = await newCase(agentId);
    await newCase(agentId);

    const res = await start(app, agentId);
    /** 202 with a running record and no progress yet */
    expect(res.statusCode).toBe(202);
    const run = res.json();
    expect(run).toMatchObject({ status: 'running', cases_done: 0, cases_total: 2 });
    expect(run.dataset_fingerprint).toMatch(/^[0-9a-f]{64}$/);

    await llm.reached(2);
    const midway = await detail(app, run.id);
    /** the first case is stored while the second is held: k = 1 of N = 2 */
    expect(midway).toMatchObject({ status: 'running', cases_done: 1, cases_total: 2 });
    expect(midway.results).toHaveLength(1);

    const edit = await app.inject({
      method: 'PUT',
      url: `/eval-cases/${caseId}`,
      payload: {
        name: 'edited',
        notes: null,
        expected_output: [
          { file: 'a.ts', start_line: 2, end_line: 2, category: 'bug', must_mention: ['changed'] },
        ],
      },
    });
    expect(edit.statusCode).toBe(200);

    llm.release();
    await bg.drain();
    const finished = await detail(app, run.id);
    /** the run finished and the frozen copy still holds the original expectations (AC-57) */
    expect(finished.status).toBe('done');
    expect(finished.cases_done).toBe(2);
    expect(finished.results[0].expectations[0].must_mention).toEqual(['foo']);
    expect(finished.results[0].case_changed).toBe(true);
    /** the snapshot froze the agent configuration (AC-58) */
    expect(finished.config_snapshot).toMatchObject({
      provider: 'openrouter',
      model: 'm',
      system_prompt: 'prompt v1',
      skills: [],
    });
    const [row] = await pg.handle.db.select().from(t.evalRuns).where(eq(t.evalRuns.id, run.id));
    expect((row!.includedCases as { expectations: { must_mention: string[] }[] }[])[0]!.expectations[0]!.must_mention).toEqual(['foo']);

    /** an edited dataset gives another dataset fingerprint (AC-60) */
    const second = (await start(app, agentId)).json();
    await bg.drain();
    expect(second.dataset_fingerprint).not.toBe(run.dataset_fingerprint);
    await app.close();
  });

  it('SPEC-05 AC-59 a changed system prompt gives a different config hash', async () => {
    const { app, bg } = await makeApp(new CountingLlm());
    const agentId = await newAgent();
    await newCase(agentId);
    const first = (await start(app, agentId)).json();
    await bg.drain();
    await pg.handle.db.update(t.agents).set({ systemPrompt: 'prompt v2' }).where(eq(t.agents.id, agentId));
    const second = (await start(app, agentId)).json();
    await bg.drain();

    /** the hash covers the whole snapshot */
    expect(second.config_hash).not.toBe(first.config_hash);
    await app.close();
  });

  it('SPEC-05 AC-63 a run writes nothing to agent_runs, reviews, findings, pr_files or pull_requests', async () => {
    const { app, bg } = await makeApp(new CountingLlm());
    const agentId = await newAgent();
    await newCase(agentId);
    const db = pg.handle.db;
    const snapshot = async () => ({
      agentRuns: (await db.select({ n: count() }).from(t.agentRuns))[0]!.n,
      reviews: (await db.select({ n: count() }).from(t.reviews))[0]!.n,
      findings: (await db.select({ n: count() }).from(t.findings))[0]!.n,
      prFiles: (await db.select({ n: count() }).from(t.prFiles))[0]!.n,
      pulls: await db.select().from(t.pullRequests),
    });
    const before = await snapshot();
    const run = (await start(app, agentId)).json();
    await bg.drain();
    const after = await snapshot();

    /** the review tables are untouched */
    expect((await detail(app, run.id)).status).toBe('done');
    expect(after).toEqual(before);
    await app.close();
  });

  it('SPEC-05 AC-64 a second start while a run is running answers 409', async () => {
    const llm = new CountingLlm(1);
    const { app, bg } = await makeApp(llm);
    const agentId = await newAgent();
    await newCase(agentId);
    const first = await start(app, agentId);
    await llm.reached(1);
    const second = await start(app, agentId);

    /** the one running run per agent is enforced */
    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('conflict');
    llm.release();
    await bg.drain();
    await app.close();
  });

  it('SPEC-05 AC-65 without a provider key the start answers config_error and writes no run', async () => {
    const { app } = await makeApp();
    const agentId = await newAgent();
    await newCase(agentId);
    const res = await start(app, agentId);

    /** the missing key is reported before any row is written */
    expect(res.json().error.code).toBe('config_error');
    const [n] = await pg.handle.db.select({ n: count() }).from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId));
    expect(n!.n).toBe(0);
    await app.close();
  });

  it('SPEC-05 AC-67 AC-69 AC-70 AC-71 start validation: no cases, over 50, foreign case, draft case', async () => {
    const { app, bg } = await makeApp(new CountingLlm());
    const agentId = await newAgent();
    const none = await start(app, agentId);
    /** no active cases */
    expect(none.statusCode).toBe(422);

    const otherAgent = await newAgent();
    const foreign = await newCase(otherAgent);
    const draft = await newCase(agentId, { status: 'draft' });
    await newCase(agentId);
    const foreignRes = await start(app, agentId, { case_ids: [foreign] });
    const unknownRes = await start(app, agentId, { case_ids: [randomUUID()] });
    const draftRes = await start(app, agentId, { case_ids: [draft] });
    /** a case of another agent or an unknown id is 404, a draft is 422 */
    expect(foreignRes.statusCode).toBe(404);
    expect(unknownRes.statusCode).toBe(404);
    expect(draftRes.statusCode).toBe(422);

    const big = await newAgent();
    await pg.handle.db.insert(t.evalCases).values(
      Array.from({ length: 51 }, (_, i) => ({
        workspaceId: wsId,
        ownerKind: 'agent' as const,
        ownerId: big,
        agentId: big,
        type: 'must_find' as const,
        status: 'active' as const,
        name: `b${i}`,
        inputDiff: DIFF,
        inputFiles: ['a.ts'],
        inputMeta: { number: 1, repo_full_name: 'o/r', title: 'T', body: '', head_sha: 's' },
        expectedOutput: [],
      })),
    );
    const over = await start(app, big);
    /** 51 cases are over the limit and the message names 50 */
    expect(over.statusCode).toBe(422);
    expect(over.json().error.message).toContain('50');
    await bg.drain();
    await app.close();
  });

  it('SPEC-05 AC-75 cancel marks the run cancelled, keeps stored results and starts no further case', async () => {
    const llm = new CountingLlm(2);
    const { app, bg } = await makeApp(llm);
    const agentId = await newAgent();
    await newCase(agentId);
    await newCase(agentId);
    await newCase(agentId);
    const run = (await start(app, agentId)).json();
    await llm.reached(2);
    const cancel = await app.inject({ method: 'POST', url: `/eval-runs/${run.id}/cancel` });
    /** the cancel answers the cancelled record */
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json().status).toBe('cancelled');

    llm.release();
    await bg.drain();
    const after = await detail(app, run.id);
    /** the finished first case stays, the held one is dropped, the third never started */
    expect(after.status).toBe('cancelled');
    expect(after.results).toHaveLength(1);
    expect(llm.calls).toBe(2);

    const again = await app.inject({ method: 'POST', url: `/eval-runs/${run.id}/cancel` });
    /** cancelling a terminal run returns it unchanged */
    expect(again.json().status).toBe('cancelled');
    await app.close();
  });

  it('SPEC-05 AC-79 a run left running becomes interrupted on the next boot, its results stay', async () => {
    const agentId = await newAgent();
    const caseId = await newCase(agentId);
    const [run] = await pg.handle.db
      .insert(t.evalRuns)
      .values({
        workspaceId: wsId,
        agentId,
        status: 'running',
        casesTotal: 2,
        casesDone: 1,
        configSnapshot: { agent_version: 1, provider: 'openrouter', model: 'm', strategy: 'single-pass', system_prompt: 'p', skills: [] },
        configHash: 'h',
        datasetFingerprint: 'd',
        includedCases: [],
      })
      .returning();
    await pg.handle.db.insert(t.evalRunResults).values({
      runId: run!.id,
      caseId,
      position: 0,
      caseName: 'c',
      caseType: 'must_find',
      expectations: [],
      inputFingerprint: 'fp',
      status: 'passed',
      findings: [],
      pairs: [],
    });

    const { app } = await makeApp(new CountingLlm());
    const after = await detail(app, run!.id);
    /** reaped before listen, finished_at set, result kept */
    expect(after.status).toBe('interrupted');
    expect(after.finished_at).not.toBeNull();
    expect(after.results).toHaveLength(1);
    await app.close();
  });

  it('SPEC-05 AC-99 AC-100 AC-101 AC-108 verdicts change reviewed metrics only, null clears, wrong_issue on a near-miss is 422', async () => {
    const { app, bg } = await makeApp(new CountingLlm());
    const agentId = await newAgent();
    const firstCase = await newCase(agentId);
    await newCase(agentId, { category: 'security' });
    const run = (await start(app, agentId)).json();
    await bg.drain();
    const done = await detail(app, run.id);
    const [matchResult, nearResult] = done.results;
    /** one match and one near-miss */
    expect(matchResult.pairs[0].kind).toBe('match');
    expect(nearResult.pairs[0].kind).toBe('near_miss');
    expect(done.metrics.reviewed_recall).toBe(0.5);

    const put = (result_id: string, verdict: string | null) =>
      app.inject({ method: 'PUT', url: `/eval-runs/${run.id}/verdicts`, payload: { result_id, pair_index: 0, verdict } });
    const wrong = await put(matchResult.id, 'wrong_issue');
    const wrongBody = wrong.json();
    /** the verdict is stored, mechanical fields and metrics are unchanged, reviewed ones move */
    expect(wrong.statusCode).toBe(200);
    expect(wrongBody.results[0].pairs[0]).toMatchObject({ kind: 'match', verdict: 'wrong_issue' });
    expect(wrongBody.results[0].status).toBe(matchResult.status);
    expect(wrongBody.metrics.recall).toBe(done.metrics.recall);
    expect(wrongBody.metrics.reviewed_recall).toBe(0);

    const cleared = (await put(matchResult.id, null)).json();
    /** null removes the verdict and restores the reviewed metric */
    expect(cleared.results[0].pairs[0].verdict).toBeNull();
    expect(cleared.metrics.reviewed_recall).toBe(0.5);

    /** wrong_issue does not apply to a near-miss */
    expect((await put(nearResult.id, 'wrong_issue')).statusCode).toBe(422);
    const okNear = await put(nearResult.id, 'actually_correct');
    expect(okNear.statusCode).toBe(200);
    expect(okNear.json().metrics.reviewed_recall).toBe(1);

    await app.inject({
      method: 'PUT',
      url: `/eval-cases/${firstCase}`,
      payload: {
        name: 'x',
        notes: null,
        expected_output: [{ file: 'a.ts', start_line: 2, end_line: 2, category: 'bug', must_mention: ['other'] }],
      },
    });
    const changed = await detail(app, run.id);
    /** an edited case is flagged, the untouched one is not */
    expect(changed.results.map((r: { case_changed: boolean }) => r.case_changed)).toEqual([true, false]);
    await app.close();
  });

  it('SPEC-05 AC-109 AC-110 AC-116 AC-117 AC-120 AC-33 history lists runs newest first, compare shows both snapshots and a config difference', async () => {
    const { app, bg } = await makeApp(new CountingLlm());
    const agentId = await newAgent();
    await newCase(agentId);
    await newCase(agentId);
    const first = (await start(app, agentId)).json();
    await bg.drain();
    await pg.handle.db.update(t.agents).set({ systemPrompt: 'prompt v2' }).where(eq(t.agents.id, agentId));
    const second = (await start(app, agentId)).json();
    await bg.drain();

    const history = (await app.inject({ method: 'GET', url: `/agents/${agentId}/eval-runs` })).json();
    /** newest first, with the history fields and a headline with previous and deltas */
    expect(history.runs.map((r: { id: string }) => r.id)).toEqual([second.id, first.id]);
    expect(history.runs[0]).toMatchObject({ agent_version: 1, model: 'm', cases_total: 2 });
    expect(history.runs[0].config_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(history.headline).not.toBeNull();
    expect(history.previous).not.toBeNull();
    expect(history.deltas).toMatchObject({ recall: 0 });
    expect(history.trend).toHaveLength(2);
    expect(history.last_known_cost_usd).toBeCloseTo(0.02);

    const cmp = (
      await app.inject({ method: 'GET', url: `/eval-runs/compare?old=${first.id}&new=${second.id}` })
    ).json();
    /** different prompts: config differs, both snapshots are in the response, dataset is the same */
    expect(cmp.config.same).toBe(false);
    expect(cmp.old.config_snapshot.system_prompt).toBe('prompt v1');
    expect(cmp.new.config_snapshot.system_prompt).toBe('prompt v2');
    expect(cmp.dataset.same).toBe(true);
    expect(cmp.comparable_cases).toBe(2);
    await app.close();
  });

  it('SPEC-05 AC-33 AC-125 AC-126 AC-128 the dashboard headline is the latest done run, single-case runs included', async () => {
    const { app, bg } = await makeApp(new CountingLlm());
    const agentId = await newAgent();
    const quiet = await newAgent();
    const c1 = await newCase(agentId);
    await newCase(agentId);
    const full = (await start(app, agentId)).json();
    await bg.drain();
    const single = (await start(app, agentId, { case_ids: [c1] })).json();
    await bg.drain();

    const dash = (await app.inject({ method: 'GET', url: '/evals/dashboard' })).json();
    const row = dash.agents.find((a: { agent_id: string }) => a.agent_id === agentId);
    const noRuns = dash.agents.find((a: { agent_id: string }) => a.agent_id === quiet);
    const singleRecord = (await detail(app, single.id));
    /** headline = the single-case run, with its version and start time; trend over both done runs */
    expect(row.headline).not.toBeNull();
    expect(row.headline_version).toBe(1);
    expect(row.headline_ran_at).toBe(singleRecord.ran_at);
    expect(row.recall_trend).toHaveLength(2);
    expect(full.id).not.toBe(single.id);
    /** an agent without runs has no headline, version or date */
    expect(noRuns).toMatchObject({ headline: null, headline_version: null, headline_ran_at: null, recall_trend: [] });
    /** recent runs: at most 6, newest first, with the agent name; the alert is always null */
    expect(dash.recent_runs.length).toBeLessThanOrEqual(6);
    expect(dash.recent_runs[0].id).toBe(single.id);
    expect(dash.recent_runs[0].agent_name).toBeTruthy();
    expect(dash.alert).toBeNull();
    await app.close();
  });

  it('SPEC-05 AC-125 the dashboard returns agents in the order of the Agents list', async () => {
    const { app } = await makeApp(new CountingLlm());
    const first = await newAgent();
    const second = await newAgent();
    const listed = (await app.inject({ method: 'GET', url: '/agents' })).json() as { id: string }[];
    const dash = (await app.inject({ method: 'GET', url: '/evals/dashboard' })).json();
    /** the dashboard rows follow the Agents list order and include both new agents */
    const dashIds = dash.agents.map((a: { agent_id: string }) => a.agent_id);
    expect(dashIds).toEqual(listed.map((a) => a.id));
    expect(dashIds.indexOf(first)).toBeGreaterThanOrEqual(0);
    expect(dashIds.indexOf(first)).toBeLessThan(dashIds.indexOf(second));
    await app.close();
  });

  it('SPEC-05 AC-128 the dashboard returns at most 6 recent runs, newest first, across agents', async () => {
    const { app } = await makeApp(new CountingLlm());
    const agentA = await newAgent();
    const agentB = await newAgent();
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) {
      const [row] = await pg.handle.db
        .insert(t.evalRuns)
        .values({
          workspaceId: wsId,
          agentId: i % 2 === 0 ? agentA : agentB,
          status: 'done',
          ranAt: new Date(Date.UTC(2030, 0, 1 + i)),
          configSnapshot: { agent_version: 1, provider: 'openrouter', model: 'm', strategy: 'single-pass', system_prompt: 'p', skills: [] },
          configHash: 'h',
          datasetFingerprint: 'd',
          includedCases: [],
        })
        .returning();
      ids.push(row!.id);
    }
    const dash = (await app.inject({ method: 'GET', url: '/evals/dashboard' })).json();
    /** exactly 6 runs, the 6 newest, newest first, from both agents */
    expect(dash.recent_runs.map((r: { id: string }) => r.id)).toEqual(ids.slice(2).reverse());
    await app.close();
  });

  it('SPEC-05 AC-138 AC-139 AC-140 another workspace\'s run, agent and case answer 404 with the error envelope', async () => {
    const { app } = await makeApp(new CountingLlm());
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: `o-${randomUUID().slice(0, 8)}` }).returning();
    const foreignAgent = await newAgent(otherWs!.id);
    const foreignCase = await newCase(foreignAgent, { workspaceId: otherWs!.id });
    const [foreignRun] = await pg.handle.db
      .insert(t.evalRuns)
      .values({
        workspaceId: otherWs!.id,
        agentId: foreignAgent,
        status: 'done',
        configSnapshot: { agent_version: 1, provider: 'openrouter', model: 'm', strategy: 'single-pass', system_prompt: 'p', skills: [] },
        configHash: 'h',
        datasetFingerprint: 'd',
        includedCases: [],
      })
      .returning();
    const ownAgent = await newAgent();
    const requests = [
      { method: 'GET', url: `/eval-runs/${foreignRun!.id}` },
      { method: 'POST', url: `/eval-runs/${foreignRun!.id}/cancel` },
      { method: 'GET', url: `/agents/${foreignAgent}/eval-runs` },
      { method: 'POST', url: `/agents/${foreignAgent}/eval-runs` },
      { method: 'GET', url: `/eval-runs/compare?old=${foreignRun!.id}&new=${foreignRun!.id}` },
      { method: 'POST', url: `/agents/${ownAgent}/eval-runs`, payload: { case_ids: [foreignCase] } },
      {
        method: 'PUT',
        url: `/eval-runs/${foreignRun!.id}/verdicts`,
        payload: { result_id: randomUUID(), pair_index: 0, verdict: null },
      },
    ] as const;
    for (const req of requests) {
      const res = await app.inject(req);
      /** 404 with the standard envelope, no data of the other workspace */
      expect(res.statusCode, `${req.method} ${req.url}`).toBe(404);
      expect(res.json().error.code).toBe('not_found');
    }
    await app.close();
  });

  it('SPEC-05 AC-142 deleting the agent mid-run removes its cases, runs and results and the executor stops quietly', async () => {
    const llm = new CountingLlm(1);
    const { app, bg } = await makeApp(llm);
    const agentId = await newAgent();
    await newCase(agentId);
    await newCase(agentId);
    const run = (await start(app, agentId)).json();
    await llm.reached(1);
    const del = await app.inject({ method: 'DELETE', url: `/agents/${agentId}` });
    expect(del.statusCode).toBe(200);
    llm.release();
    await bg.drain();

    /** nothing of the agent is left and the loop made no further call */
    const runs = await pg.handle.db.select({ n: count() }).from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId));
    const cases = await pg.handle.db.select({ n: count() }).from(t.evalCases).where(eq(t.evalCases.agentId, agentId));
    const results = await pg.handle.db.select({ n: count() }).from(t.evalRunResults).where(eq(t.evalRunResults.runId, run.id));
    expect([runs[0]!.n, cases[0]!.n, results[0]!.n]).toEqual([0, 0, 0]);
    expect(llm.calls).toBe(1);
    await app.close();
  });
});
