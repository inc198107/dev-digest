import { describe, it, expect, afterEach } from 'vitest';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { FindingRecord } from '@devdigest/shared';
import { IdParams } from '../src/modules/_shared/schemas.js';
import { NotFoundError } from '../src/platform/errors.js';
import { MultiAgentRunsService } from '../src/modules/reviews/application/multi-agent-runs.js';
import type {
  MultiAgentRunHead,
  MultiAgentRunReader,
  StoredColumn,
} from '../src/modules/reviews/application/multi-agent-ports.js';
import multiAgentRoutes from '../src/modules/reviews/http/multi-agent-routes.js';

/**
 * Hermetic tests of the multi-agent read use cases over fakes of their own ports, and of the
 * routes on a bare Fastify (SPEC-06 AC-29..AC-51).
 */

const WS = 'w1';
const MA_ID = '33333333-3333-4333-8333-333333333333';
const PR_ID = '22222222-2222-4222-8222-222222222222';

const head: MultiAgentRunHead = {
  id: MA_ID,
  prId: PR_ID,
  repoId: 'repo-1',
  prNumber: 7,
  prTitle: 'Add limits',
  ranAt: new Date('2026-01-15T10:00:00.000Z'),
  completedAt: new Date('2026-01-15T10:00:02.600Z'),
  retryOfId: null,
};

/**
 * @param id Finding id.
 * @param runId Producing run.
 * @param over Field overrides.
 * @returns A finding record.
 */
function finding(id: string, runId: string, over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: 'WARNING',
    category: 'security',
    title: 'Hardcoded secret',
    file: 'src/a.ts',
    start_line: 10,
    end_line: 12,
    rationale: 'r',
    suggestion: null,
    confidence: 0.9,
    kind: 'finding',
    trifecta_components: null,
    evidence: null,
    review_id: `rev-${runId}`,
    accepted_at: null,
    dismissed_at: null,
    run_id: runId,
    ...over,
  } as FindingRecord;
}

/**
 * @param runId Run id.
 * @param over Overrides.
 * @returns A stored column.
 */
function column(runId: string, over: Partial<StoredColumn> = {}): StoredColumn {
  return {
    run_id: runId,
    agent_id: `agent-${runId}`,
    agent_name: `Agent ${runId}`,
    provider: 'openai',
    model: 'gpt-4.1',
    dbStatus: 'done',
    error: null,
    verdict: 'approve',
    summary: 's',
    grounding: null,
    review_id: `rev-${runId}`,
    score: 90,
    duration_ms: 1000,
    tokens_in: 100,
    tokens_out: 50,
    cost_usd: 0.25,
    findings: [],
    ...over,
  };
}

/**
 * @param columns Stored columns the fake returns.
 * @param over Reader overrides.
 * @returns A fake reader over one multi-agent run.
 */
function fakeStore(columns: StoredColumn[], over: Partial<MultiAgentRunReader> = {}): MultiAgentRunReader {
  return {
    getRun: async (ws, id) => (ws === WS && id === MA_ID ? { head, columns } : undefined),
    listForPull: async () => [{ head, columns: columns.map((c) => ({ ...c })) }],
    pullExists: async (ws, prId) => ws === WS && prId === PR_ID,
    runningRunIds: async (ws, id) =>
      ws === WS && id === MA_ID
        ? columns.filter((c) => c.dbStatus === 'running').map((c) => c.run_id)
        : undefined,
    ...over,
  };
}

/**
 * @param store The reader.
 * @param queued Run ids waiting for a slot.
 * @param cancel The cancel behaviour.
 * @returns The service under test.
 */
function service(
  store: MultiAgentRunReader,
  queued: string[] = [],
  cancel: (id: string) => Promise<boolean> = async () => true,
) {
  return new MultiAgentRunsService({
    store,
    queue: { isQueued: (id) => queued.includes(id) },
    control: { cancel: (_ws: string, id: string) => cancel(id) },
    evalLinks: { byFindingIds: async () => new Map() },
  });
}

describe('SPEC-06 multi-agent run reads', () => {
  it('SPEC-06 AC-31 a running run that waits for a slot is a queued column', async () => {
    const svc = service(
      fakeStore([column('r1', { dbStatus: 'running' }), column('r2', { dbStatus: 'running' })]),
      ['r2'],
    );
    const run = await svc.getRun(WS, MA_ID);
    /** the waiting run shows as queued and the working one as running */
    expect(run.columns.map((c) => c.status)).toEqual(['running', 'queued']);
  });

  it('SPEC-06 AC-33 AC-34 AC-35 AC-36 status and totals come from the columns', async () => {
    const svc = service(
      fakeStore([
        column('r1'),
        column('r2', { dbStatus: 'failed', cost_usd: 9, tokens_in: null, tokens_out: 5 }),
      ]),
    );
    const run = await svc.getRun(WS, MA_ID);
    /** one done and one failed column make the run partial (AC-33) */
    expect(run.status).toBe('partial');
    /** wall clock is whole milliseconds between start and completion (AC-34) */
    expect(run.wall_clock_ms).toBe(2600);
    /** tokens sum in plus out, a missing value counting as 0 (AC-35) */
    expect(run.total_tokens).toBe(155);
    /** cost sums done columns only (AC-36) */
    expect(run.total_cost_usd).toBe(0.25);
    /** agent_count is the number of columns */
    expect(run.agent_count).toBe(2);
  });

  it('SPEC-06 AC-36 AC-34 cost and wall clock are null while nothing is known', async () => {
    const open = { ...head, completedAt: null };
    const svc = service(
      fakeStore([column('r1', { dbStatus: 'running', cost_usd: null })], {
        getRun: async () => ({ head: open, columns: [column('r1', { dbStatus: 'running', cost_usd: null })] }),
      }),
    );
    const run = await svc.getRun(WS, MA_ID);
    /** a run that has not completed has no wall clock (AC-34) */
    expect(run.wall_clock_ms).toBeNull();
    /** no done column with a cost gives a null total (AC-36) */
    expect(run.total_cost_usd).toBeNull();
    /** a running column keeps the run running (AC-33) */
    expect(run.status).toBe('running');
  });

  it('SPEC-06 AC-38 an unknown or foreign multi-agent run is not found', async () => {
    const svc = service(fakeStore([]));
    /** a run of another workspace is reported as absent */
    await expect(svc.getRun('other', MA_ID)).rejects.toBeInstanceOf(NotFoundError);
    /** a PR of another workspace is reported as absent */
    await expect(svc.listForPull('other', PR_ID)).rejects.toBeInstanceOf(NotFoundError);
    /** cancelling an unknown run is reported as absent */
    await expect(svc.cancelAll(WS, 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('SPEC-06 AC-37 the PR list gives one summary with status and totals', async () => {
    const svc = service(fakeStore([column('r1'), column('r2')]));
    const list = await svc.listForPull(WS, PR_ID);
    /** each multi-agent run of the PR is summarised with its totals */
    expect(list).toEqual([
      {
        id: MA_ID,
        pr_id: PR_ID,
        ran_at: '2026-01-15T10:00:00.000Z',
        completed_at: '2026-01-15T10:00:02.600Z',
        status: 'done',
        agent_count: 2,
        wall_clock_ms: 2600,
        total_cost_usd: 0.5,
        retry_of_id: null,
      },
    ]);
  });

  it('SPEC-06 AC-118 AC-119 AC-131 groups hold every finding once and do not depend on decisions', async () => {
    const a = [finding('f1', 'r1'), finding('f2', 'r1', { file: 'src/b.ts', title: 'Other' })];
    const b = [finding('f3', 'r2')];
    const build = (accepted: boolean) =>
      service(
        fakeStore([
          column('r1', { findings: a.map((f) => ({ ...f, accepted_at: accepted ? 'x' : null })) }),
          column('r2', { findings: b }),
        ]),
      ).getRun(WS, MA_ID);
    const first = await build(false);
    const second = await build(false);
    const decided = await build(true);
    /** every finding sits in exactly one group (AC-118) */
    expect(first.groups.flatMap((g) => g.findings.map((f) => f.id)).sort()).toEqual(['f1', 'f2', 'f3']);
    /** two reads of the same data give the same groups (AC-119) */
    expect(second.groups).toEqual(first.groups);
    /** accepting a finding does not change the grouping (AC-131) */
    expect(decided.groups.map((g) => [g.id, g.flagged_count])).toEqual(
      first.groups.map((g) => [g.id, g.flagged_count]),
    );
  });

  it('SPEC-06 AC-50 AC-51 cancel all cancels running runs and counts the trues', async () => {
    const cancelled: string[] = [];
    const svc = service(
      fakeStore([
        column('r1', { dbStatus: 'running' }),
        column('r2', { dbStatus: 'running' }),
        column('r3'),
        column('r4', { dbStatus: 'failed' }),
      ]),
      ['r2'],
      async (id) => {
        cancelled.push(id);
        return true;
      },
    );
    const result = await svc.cancelAll(WS, MA_ID);
    /** only the queued and running runs are cancelled, finished ones are left alone (AC-51) */
    expect(cancelled).toEqual(['r1', 'r2']);
    /** the result counts the runs that were cancelled (AC-50) */
    expect(result).toEqual({ cancelled: 2 });
  });

  it('SPEC-06 AC-50 a run that had already finished is not counted', async () => {
    const svc = service(
      fakeStore([column('r1', { dbStatus: 'running' }), column('r2', { dbStatus: 'running' })]),
      [],
      async (id) => id === 'r1',
    );
    /** only a cancel that returned true counts */
    expect(await svc.cancelAll(WS, MA_ID)).toEqual({ cancelled: 1 });
  });
});

const apps: ReturnType<typeof Fastify>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

/**
 * @returns A bare app with the multi-agent routes, a stub `/agents/:id` route and a container
 *   whose `github` and `llm` ports record every call made to them.
 */
async function bare(store: MultiAgentRunReader) {
  const forbiddenCalls: string[] = [];
  const forbidden = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === 'then' || typeof key === 'symbol') return undefined;
          return () => {
            forbiddenCalls.push(`${name}.${String(key)}`);
            throw new Error(`${name} must not be used`);
          };
        },
      },
    );
  const app = Fastify();
  apps.push(app);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler((err: { statusCode?: number; message?: string; validation?: unknown }, _req, reply) => {
    reply.status(err.validation ? 422 : (err.statusCode ?? 500)).send({ error: { message: err.message ?? 'Internal error' } });
  });
  app.decorate('container', {
    auth: { currentUser: async () => ({ id: 'u1' }), currentWorkspace: async () => ({ id: WS }) },
    multiAgentRunsRepo: {
      ...store,
      agentsWithModel: async () => [{ agentId: 'a1', model: 'm1' }],
      lastDoneLocalRuns: async () => new Map(),
    },
    reviewRunQueue: { isQueued: () => false },
    reviewRunControl: { cancel: async () => true },
    evalCaseLinks: { byFindingIds: async () => new Map() },
    github: forbidden('github'),
    llm: forbidden('llm'),
  } as never);
  app.get('/agents/:id', { schema: { params: IdParams } }, async () => ({ stub: true }));
  await app.register(multiAgentRoutes);
  await app.ready();
  return { app, forbiddenCalls };
}

describe('SPEC-06 multi-agent routes', () => {
  it('SPEC-06 AC-29 AC-41 GET /multi-agent-runs/:id answers without touching a model or GitHub', async () => {
    const { app, forbiddenCalls } = await bare(fakeStore([column('r1')]));
    const res = await app.inject({ method: 'GET', url: `/multi-agent-runs/${MA_ID}` });
    /** the response passes the MultiAgentRun schema */
    expect(res.statusCode).toBe(200);
    /** the read never calls the model or GitHub port */
    expect(forbiddenCalls).toEqual([]);
    /** the run id is echoed */
    expect(res.json().id).toBe(MA_ID);
  });

  it('SPEC-06 AC-39 a non-uuid id is a 422', async () => {
    const { app } = await bare(fakeStore([]));
    /** a malformed run id is rejected before the use case */
    expect((await app.inject({ method: 'GET', url: '/multi-agent-runs/not-a-uuid' })).statusCode).toBe(422);
    /** a malformed PR id is rejected before the use case */
    expect((await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/multi-agent-runs' })).statusCode).toBe(422);
  });

  it('SPEC-06 AC-46 the static /agents/run-estimates is not shadowed by /agents/:id', async () => {
    const { app } = await bare(fakeStore([]));
    const res = await app.inject({ method: 'GET', url: '/agents/run-estimates' });
    /** the static route wins over the uuid parameter route */
    expect(res.statusCode).toBe(200);
    /** one estimate per agent, empty sample gives null medians (AC-49) */
    expect(res.json()).toEqual([
      { agent_id: 'a1', model: 'm1', sample_size: 0, median_duration_ms: null, median_cost_usd: null },
    ]);
  });

  it('SPEC-06 AC-50 POST /multi-agent-runs/:id/cancel returns the count', async () => {
    const { app } = await bare(fakeStore([column('r1', { dbStatus: 'running' })]));
    const res = await app.inject({ method: 'POST', url: `/multi-agent-runs/${MA_ID}/cancel` });
    /** the body is the MultiAgentCancelResult */
    expect(res.json()).toEqual({ cancelled: 1 });
  });
});
