import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { EvalExpectation, EvalPair } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';
import { DrizzleEvalCaseStore } from '../src/modules/eval/infrastructure/cases-repository.js';
import { DrizzleEvalRunStore } from '../src/modules/eval/infrastructure/runs-repository.js';
import { DrizzleEvalUnitOfWork } from '../src/modules/eval/infrastructure/unit-of-work.js';
import type {
  NewEvalCase,
  NewEvalResult,
} from '../src/modules/eval/application/ports.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const META = { number: 1, repo_full_name: 'o/r', title: 'T', body: '', head_sha: 'abc' };
const EXPECTATION: EvalExpectation = {
  file: 'a.ts',
  start_line: 1,
  end_line: 3,
  category: 'bug',
  must_mention: ['x'],
};

/**
 * Storage of the eval module over a real Postgres: ordering, last result, conflicts,
 * the boot reaper, workspace scoping and the cancel/insert race (SPEC-05 S-store).
 */
d('eval storage (Postgres)', () => {
  let pg: PgFixture;
  let cases: DrizzleEvalCaseStore;
  let runs: DrizzleEvalRunStore;
  let uow: DrizzleEvalUnitOfWork;

  beforeAll(async () => {
    pg = await startPg();
    cases = new DrizzleEvalCaseStore(pg.handle.db);
    runs = new DrizzleEvalRunStore(pg.handle.db);
    uow = new DrizzleEvalUnitOfWork(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  /**
   * @returns A fresh workspace id.
   */
  async function newWorkspace(): Promise<string> {
    const [ws] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `eval-it-${randomUUID()}` })
      .returning();
    return ws!.id;
  }

  /**
   * @param ws Workspace id.
   * @returns A fresh agent id in the workspace.
   */
  async function newAgent(ws: string): Promise<string> {
    const [a] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId: ws,
        name: `agent-${randomUUID()}`,
        provider: 'openai',
        model: 'm',
        systemPrompt: 'p',
      })
      .returning();
    return a!.id;
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param over Field overrides.
   * @returns The id of a stored case.
   */
  async function newCase(
    ws: string,
    agentId: string,
    over: Partial<NewEvalCase> = {},
  ): Promise<string> {
    const res = await cases.insert({
      workspaceId: ws,
      agentId,
      type: 'must_find',
      status: 'active',
      name: 'case',
      notes: null,
      inputDiff: 'diff',
      inputFiles: ['a.ts'],
      inputMeta: META,
      expectedOutput: [EXPECTATION],
      sourceFindingId: null,
      now: new Date(),
      ...over,
    });
    if ('conflict' in res) throw new Error('unexpected conflict');
    return res.case.id;
  }

  /**
   * Start a run at a given time, optionally store a result for one case, and finish it.
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param ranAt Start time.
   * @param outcome Result for a case (or none), and the terminal status.
   * @returns The run id.
   */
  async function newRun(
    ws: string,
    agentId: string,
    ranAt: Date,
    outcome: {
      caseId?: string;
      status?: 'passed' | 'failed' | 'error';
      pairs?: EvalPair[];
      final: 'done' | 'cancelled' | 'interrupted' | 'running';
    },
  ): Promise<string> {
    const res = await runs.insertRunning({
      workspaceId: ws,
      agentId,
      casesTotal: 1,
      configSnapshot: {
        agent_version: 1,
        provider: 'openai',
        model: 'm',
        strategy: 'single-pass',
        system_prompt: 'p',
        skills: [],
      },
      configHash: 'h',
      datasetFingerprint: 'd',
      includedCases: [],
      ranAt,
    });
    if ('conflict' in res) throw new Error('unexpected conflict');
    const runId = res.run.id;
    if (outcome.caseId) {
      await uow.run((tx) => tx.insertResultIfRunning(runId, result(outcome.caseId!, outcome)));
    }
    if (outcome.final !== 'running') {
      await runs.finalizeIfRunning(runId, outcome.final, ranAt);
    }
    return runId;
  }

  /**
   * @param caseId Case id.
   * @param o Status and pairs.
   * @returns A stored-result payload.
   */
  function result(
    caseId: string,
    o: { status?: 'passed' | 'failed' | 'error'; pairs?: EvalPair[] },
  ): NewEvalResult {
    return {
      position: 0,
      case_id: caseId,
      case_name: 'case',
      case_type: 'must_find',
      expectations: [EXPECTATION],
      input_fingerprint: 'fp',
      status: o.status ?? 'passed',
      error: null,
      findings: [],
      returned_count: 0,
      dropped_count: 0,
      pairs: o.pairs ?? [],
      unlabelled_count: 0,
      near_miss_count: 0,
      duration_ms: 10,
      cost_usd: null,
    };
  }

  it('SPEC-05 AC-23: lists cases newest first and breaks ties by id descending', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const older = await newCase(ws, agent, { name: 'older', now: new Date('2026-01-01T00:00:00Z') });
    const tieA = await newCase(ws, agent, { name: 'tie-a', now: new Date('2026-01-02T00:00:00Z') });
    const tieB = await newCase(ws, agent, { name: 'tie-b', now: new Date('2026-01-02T00:00:00Z') });
    const list = await cases.listByAgent(ws, agent);
    const tied = [tieA, tieB].sort().reverse();
    expect(list.map((c) => c.id)).toEqual([...tied, older]);
  });

  it('SPEC-05 AC-26: last result is the latest run that executed the case; a later cancelled run without a result changes nothing', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const caseId = await newCase(ws, agent);
    await newRun(ws, agent, new Date('2026-02-01T00:00:00Z'), {
      caseId,
      status: 'passed',
      final: 'done',
    });
    const second = await newRun(ws, agent, new Date('2026-02-02T00:00:00Z'), {
      caseId,
      status: 'failed',
      final: 'done',
    });
    await newRun(ws, agent, new Date('2026-02-03T00:00:00Z'), { final: 'cancelled' });
    const [row] = await cases.listByAgent(ws, agent);
    expect(row!.last_result).toMatchObject({ run_id: second, status: 'failed' });
    const full = await cases.get(ws, caseId);
    expect(full!.last_result!.run_id).toBe(second);
  });

  it('SPEC-05 AC-26: a case that no run executed has last_result null', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    await newCase(ws, agent);
    const [row] = await cases.listByAgent(ws, agent);
    expect(row!.last_result).toBeNull();
  });

  it('SPEC-05 AC-27: last result carries expected, matched and near-miss counts', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const caseId = await newCase(ws, agent, { expectedOutput: [EXPECTATION, EXPECTATION] });
    const pairs: EvalPair[] = [
      { kind: 'match', expectation_index: 0, finding_index: 0, verdict: null },
      { kind: 'near_miss', expectation_index: 1, finding_index: 1, verdict: null },
    ];
    await newRun(ws, agent, new Date('2026-03-01T00:00:00Z'), {
      caseId,
      status: 'failed',
      pairs,
      final: 'done',
    });
    const [row] = await cases.listByAgent(ws, agent);
    expect(row!.last_result).toMatchObject({ expected: 1, matched: 1, near_misses: 1 });
  });

  it('SPEC-05 AC-14: inserting a second case from the same finding returns the existing id', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const { db } = pg.handle;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'o', name: 'r', fullName: `o/r-${randomUUID()}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: 1,
        title: 'T',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'abc',
        status: 'open',
      })
      .returning();
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: pr!.id, agentId: agent, kind: 'review' })
      .returning();
    const [finding] = await db
      .insert(t.findings)
      .values({
        reviewId: review!.id,
        file: 'a.ts',
        startLine: 1,
        endLine: 2,
        severity: 'warning',
        category: 'bug',
        title: 't',
        rationale: 'r',
        confidence: 0.5,
      })
      .returning();
    const first = await newCase(ws, agent, { sourceFindingId: finding!.id });
    const second = await cases.insert({
      workspaceId: ws,
      agentId: agent,
      type: 'must_find',
      status: 'draft',
      name: 'dup',
      notes: null,
      inputDiff: 'd',
      inputFiles: [],
      inputMeta: META,
      expectedOutput: [EXPECTATION],
      sourceFindingId: finding!.id,
      now: new Date(),
    });
    expect(second).toEqual({ conflict: first });
    expect((await cases.linksByFindingIds(ws, [finding!.id])).get(finding!.id)).toBe(first);
  });

  it('SPEC-05 AC-62: activeForRun lists active cases oldest first and skips drafts', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const newer = await newCase(ws, agent, { name: 'n', now: new Date('2026-04-02T00:00:00Z') });
    const older = await newCase(ws, agent, { name: 'o', now: new Date('2026-04-01T00:00:00Z') });
    await newCase(ws, agent, { name: 'draft', status: 'draft' });
    const active = await cases.activeForRun(ws, agent);
    expect(active.map((c) => c.case_id)).toEqual([older, newer]);
  });

  it('SPEC-05 AC-109: lists the runs of an agent newest first without heavy columns', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const a = await newRun(ws, agent, new Date('2026-05-01T00:00:00Z'), { final: 'done' });
    const b = await newRun(ws, agent, new Date('2026-05-02T00:00:00Z'), { final: 'done' });
    const list = await runs.listByAgent(ws, agent);
    expect(list.map((r) => r.id)).toEqual([b, a]);
    expect(list[0]).not.toHaveProperty('config_snapshot');
    expect(list[0]).not.toHaveProperty('included_cases');
    expect(list[0]).toMatchObject({ model: 'm', agent_version: 1 });
  });

  it('SPEC-05 AC-79: the boot reaper turns only running runs into interrupted and keeps results', async () => {
    const ws = await newWorkspace();
    const agentA = await newAgent(ws);
    const agentB = await newAgent(ws);
    const caseId = await newCase(ws, agentA);
    const running = await newRun(ws, agentA, new Date('2026-06-01T00:00:00Z'), {
      caseId,
      status: 'passed',
      final: 'running',
    });
    const done = await newRun(ws, agentB, new Date('2026-06-02T00:00:00Z'), { final: 'done' });
    const count = await runs.markRunningInterrupted(new Date('2026-06-03T00:00:00Z'));
    expect(count).toBeGreaterThanOrEqual(1);
    expect(await runs.statusOf(running)).toBe('interrupted');
    expect(await runs.statusOf(done)).toBe('done');
    const detail = await runs.getDetail(ws, running);
    expect(detail!.results).toHaveLength(1);
  });

  it('SPEC-05 AC-138: reads with another workspace id return undefined and empty lists', async () => {
    const ws = await newWorkspace();
    const other = await newWorkspace();
    const agent = await newAgent(ws);
    const caseId = await newCase(ws, agent);
    const runId = await newRun(ws, agent, new Date('2026-07-01T00:00:00Z'), {
      caseId,
      final: 'done',
    });
    expect(await cases.get(other, caseId)).toBeUndefined();
    expect(await cases.listByAgent(other, agent)).toEqual([]);
    expect(await cases.activeForRun(other, agent)).toEqual([]);
    expect(await cases.getMany(other, [caseId])).toEqual([]);
    expect((await cases.liveExpectations(other, [caseId])).size).toBe(0);
    expect(await runs.getRecord(other, runId)).toBeUndefined();
    expect(await runs.getDetail(other, runId)).toBeUndefined();
    expect(await runs.listByAgent(other, agent)).toEqual([]);
    expect(await runs.forCompare(other, runId, runId)).toBeUndefined();
    expect(await runs.hasRunning(other, agent)).toBe(false);
    expect(await cases.delete(other, caseId)).toBe(false);
    expect(await cases.get(ws, caseId)).toBeDefined();
  });

  it('SPEC-05 AC-64: a second running run for the same agent is a conflict (D3)', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    await newRun(ws, agent, new Date('2026-08-01T00:00:00Z'), { final: 'running' });
    const second = await runs.insertRunning({
      workspaceId: ws,
      agentId: agent,
      casesTotal: 1,
      configSnapshot: {
        agent_version: 1,
        provider: 'openai',
        model: 'm',
        strategy: 'single-pass',
        system_prompt: 'p',
        skills: [],
      },
      configHash: 'h',
      datasetFingerprint: 'd',
      includedCases: [],
      ranAt: new Date(),
    });
    expect(second).toEqual({ conflict: true });
    expect(await runs.hasRunning(ws, agent)).toBe(true);
  });

  it('SPEC-05 AC-79: insertResultIfRunning after cancelIfRunning returns false and stores nothing (D3)', async () => {
    const ws = await newWorkspace();
    const agent = await newAgent(ws);
    const caseId = await newCase(ws, agent);
    const runId = await newRun(ws, agent, new Date('2026-09-01T00:00:00Z'), { final: 'running' });
    expect(await runs.cancelIfRunning(ws, runId, new Date())).toBe(true);
    const stored = await uow.run((tx) => tx.insertResultIfRunning(runId, result(caseId, {})));
    expect(stored).toBe(false);
    expect(await runs.cancelIfRunning(ws, runId, new Date())).toBe(false);
    expect(await runs.statusOf(runId)).toBe('cancelled');
    expect((await runs.getDetail(ws, runId))!.results).toEqual([]);
  });
});
