import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiFailure } from '../../src/application/ports.js';
import type { ToolContext } from '../../src/application/tool.js';
import type { ToolOutcome } from '../../src/domain/outcome.js';
import { silentLogger } from '../../src/logger.js';
import { getFindingsTool, latestReview } from '../../src/tools/get-findings.js';
import { createFakeApi, type FakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';
import { activeRun, finding, maxedReview, pull, repo, review, run } from '../fixtures/api-responses.js';

/** Test-only schema of the tool data (the data guarantee; tools register no outputSchema). */
const outputShape = {
  status: z.enum(['done', 'running']),
  run_id: z.string().nullable().optional(),
  next: z.string().optional(),
  repo: z.string().optional(),
  pr: z.number().optional(),
  agent: z.string().nullable().optional(),
  verdict: z.string().nullable().optional(),
  score: z.number().nullable().optional(),
  summary: z.string().nullable().optional(),
  counts_by_severity: z.record(z.string(), z.number()).optional(),
  findings: z
    .array(
      z.object({
        severity: z.string(),
        category: z.string(),
        title: z.string(),
        file: z.string(),
        start_line: z.number(),
        end_line: z.number(),
        rationale: z.string().optional(),
        suggestion: z.string().nullable().optional(),
        confidence: z.number().optional(),
      }),
    )
    .optional(),
  has_more: z.boolean().optional(),
  next_offset: z.number().nullable().optional(),
  truncated_by_budget: z.boolean().optional(),
  newer_run_id: z.string().optional(),
};

const RUN_ID = '11111111-1111-4111-8111-111111111111';

function setup(): { api: FakeApi; ctx: ToolContext } {
  const api = createFakeApi();
  const fake = createFakeClock();
  const ctx: ToolContext = {
    api,
    config: { apiUrl: 'http://localhost:3001', webUrl: 'http://localhost:3000', runTimeoutMs: 600_000 },
    clock: fake.clock,
    sleep: fake.sleep,
    progress: { report: () => undefined },
    signal: new AbortController().signal,
    logger: silentLogger,
  };
  return { api, ctx };
}

function call(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  return getFindingsTool.handler(args as never, ctx);
}

function okData(outcome: ToolOutcome): Record<string, any> {
  expect(outcome.kind).toBe('ok');
  return (outcome as Extract<ToolOutcome, { kind: 'ok' }>).data;
}

function errorCode(outcome: ToolOutcome): string {
  expect(outcome.kind).toBe('error');
  return (outcome as Extract<ToolOutcome, { kind: 'error' }>).code;
}

function connect(api: FakeApi): void {
  api.repos = [repo()];
  api.pulls = [pull()];
}

describe('get_findings definition', () => {
  it('is read-only and idempotent with a bounded flat input shape', () => {
    expect(getFindingsTool.annotations).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    const input = z.object(getFindingsTool.inputShape);
    expect(input.safeParse({ limit: 0 }).success).toBe(false);
    expect(input.safeParse({ limit: 101 }).success).toBe(false);
    expect(input.safeParse({ limit: 1.5 }).success).toBe(false);
    expect(input.safeParse({ offset: -1 }).success).toBe(false);
    expect(input.safeParse({ pr: 0 }).success).toBe(false);
    expect(input.safeParse({ min_severity: 'HIGH' }).success).toBe(false);
    expect(input.safeParse({ run_id: 'nope' }).success).toBe(false);
    expect(input.safeParse({ run_id: RUN_ID, limit: 100, response_format: 'detailed' }).success).toBe(true);
    expect(getFindingsTool.description.length).toBeLessThanOrEqual(300);
  });
});

describe('argument validation (A27)', () => {
  it.each([
    ['nothing', {}],
    ['run_id with repo', { run_id: RUN_ID, repo: 'acme/payments-api' }],
    ['run_id with pr', { run_id: RUN_ID, pr: 482 }],
    ['run_id with agent', { run_id: RUN_ID, agent: 'x' }],
    ['repo without pr', { repo: 'acme/payments-api' }],
    ['pr without repo', { pr: 482 }],
    ['agent alone', { agent: 'Security Reviewer' }],
    ['limit out of range', { run_id: RUN_ID, limit: 500 }],
    ['negative offset', { run_id: RUN_ID, offset: -3 }],
  ])('rejects %s with a correct-call example', async (_name, args) => {
    const { api, ctx } = setup();
    const out = await call(args, ctx);
    expect(errorCode(out)).toBe('invalid_arguments');
    expect((out as { next: string }).next).toContain('get_findings(repo="acme/payments-api", pr=482)');
    expect(api.calls).toHaveLength(0);
  });

  it('rejects a malformed repo through the resolver', async () => {
    const { ctx } = setup();
    expect(errorCode(await call({ repo: 'not a repo', pr: 1 }, ctx))).toBe('invalid_arguments');
  });
});

describe('run_id mode', () => {
  it('returns the compact payload of a done run', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run()];
    const data = okData(await call({ run_id: RUN_ID }, ctx));
    expect(data).toMatchObject({
      run_id: 'run-1',
      repo: 'acme/payments-api',
      pr: 482,
      agent: 'Security Reviewer',
      status: 'done',
      verdict: 'request_changes',
      score: 72,
      has_more: false,
      next_offset: null,
    });
    expect(data.findings).toHaveLength(1);
    expect(data.findings[0]).not.toHaveProperty('rationale');
    expect(api.methodsCalled()).toEqual(['getRun']);
  });

  it('returns the running status', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ status: 'running', review: null })];
    const out = await call({ run_id: RUN_ID }, ctx);
    expect(okData(out)).toEqual({ status: 'running', run_id: 'run-1', next: 'call get_findings with run_id' });
  });

  it('turns a failed run into run_failed with its error', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ status: 'failed', error: 'OPENROUTER_API_KEY is not set', review: null })];
    const out = await call({ run_id: RUN_ID }, ctx);
    expect(errorCode(out)).toBe('run_failed');
    expect((out as { message: string }).message).toContain('OPENROUTER_API_KEY is not set');
  });

  it('turns a cancelled run into run_cancelled', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ status: 'cancelled', review: null })];
    expect(errorCode(await call({ run_id: RUN_ID }, ctx))).toBe('run_cancelled');
  });

  it('maps a 404 to run_not_found', async () => {
    const { ctx } = setup();
    const out = await call({ run_id: RUN_ID }, ctx);
    expect(errorCode(out)).toBe('run_not_found');
    expect((out as { next: string }).next).toContain('run_agent_on_pr');
  });

  it('reports an unreachable API', async () => {
    const { api, ctx } = setup();
    api.failures.getRun = [new ApiFailure({ kind: 'unreachable', route: 'GET /runs/:id' })];
    expect(errorCode(await call({ run_id: RUN_ID }, ctx))).toBe('api_unreachable');
  });

  it('reports a done run without a review as a bad response', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ review: null })];
    expect(errorCode(await call({ run_id: RUN_ID }, ctx))).toBe('bad_response');
  });

  it('falls back to the run agent name and keeps a null run_id review', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ review: review({ agent_name: null, run_id: null }) })];
    const data = okData(await call({ run_id: RUN_ID }, ctx));
    expect(data.agent).toBe('Security Reviewer');
    expect(data.run_id).toBeNull();
  });
});

describe('repo+pr mode', () => {
  it('returns the latest review without syncing or writing', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.reviews = [
      review({ id: 'old', created_at: '2026-11-19T10:00:00.000Z', verdict: 'approve', score: 99 }),
      review({ id: 'new', created_at: '2026-11-21T10:00:00.000Z', verdict: 'request_changes', score: 55 }),
    ];
    const data = okData(await call({ repo: 'ACME/payments-api', pr: 482 }, ctx));
    expect(data).toMatchObject({ repo: 'acme/payments-api', pr: 482, score: 55, status: 'done' });
    expect(data).not.toHaveProperty('newer_run_id');
    expect(api.methodsCalled()).toEqual(['lookupPull', 'reviewsForPull', 'activeRuns']);
  });

  it('sorts by created_at regardless of API order', async () => {
    const reviews = [
      review({ id: 'b', created_at: '2026-11-21T10:00:00.000Z' }),
      review({ id: 'a', created_at: '2026-11-19T10:00:00.000Z' }),
      review({ id: 'c', created_at: '2026-11-20T10:00:00.000Z' }),
    ];
    expect(latestReview(reviews)?.id).toBe('b');
    expect(latestReview([...reviews].reverse())?.id).toBe('b');
  });

  it('ignores summary reviews and matches the agent case-insensitively', () => {
    const reviews = [
      review({ id: 'sum', kind: 'summary', created_at: '2026-11-30T10:00:00.000Z' }),
      review({ id: 'sec', agent_name: 'Security Reviewer', created_at: '2026-11-20T10:00:00.000Z' }),
      review({ id: 'perf', agent_name: 'Perf Reviewer', created_at: '2026-11-21T10:00:00.000Z' }),
    ];
    expect(latestReview(reviews)?.id).toBe('perf');
    expect(latestReview(reviews, 'security reviewer')?.id).toBe('sec');
    expect(latestReview(reviews, 'nobody')).toBeUndefined();
  });

  it('returns the seeded review with run_id null', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.reviews = [review({ run_id: null })];
    const data = okData(await call({ repo: 'acme/payments-api', pr: 482 }, ctx));
    expect(data.run_id).toBeNull();
    expect(data.findings).toHaveLength(1);
  });

  it('adds newer_run_id when a newer run is still running', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.reviews = [review()];
    api.active = [activeRun({ run_id: 'run-9' })];
    const data = okData(await call({ repo: 'acme/payments-api', pr: 482 }, ctx));
    expect(data.newer_run_id).toBe('run-9');
    expect(data.status).toBe('done');
  });

  it('only counts a running run of the requested agent as newer', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.reviews = [review()];
    api.active = [activeRun({ run_id: 'run-9', agent_name: 'Perf Reviewer' })];
    const data = okData(await call({ repo: 'acme/payments-api', pr: 482, agent: 'security reviewer' }, ctx));
    expect(data).not.toHaveProperty('newer_run_id');
  });

  it('returns running when there is no finished review but a running run', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.active = [activeRun({ run_id: 'run-7' })];
    const out = await call({ repo: 'acme/payments-api', pr: 482 }, ctx);
    expect(okData(out)).toMatchObject({ status: 'running', run_id: 'run-7' });
  });

  it('returns no_review with the next step when nothing exists', async () => {
    const { api, ctx } = setup();
    connect(api);
    const out = await call({ repo: 'acme/payments-api', pr: 482 }, ctx);
    expect(errorCode(out)).toBe('no_review');
    expect((out as { next: string }).next).toContain('run_agent_on_pr(repo="acme/payments-api", pr=482');
  });

  it('lists the agents that did review when the requested one did not', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.reviews = [
      review({ agent_name: 'Security Reviewer' }),
      review({ id: 'r2', agent_name: 'Perf Reviewer' }),
      review({ id: 'r3', agent_name: 'Perf Reviewer', kind: 'summary' }),
    ];
    const out = await call({ repo: 'acme/payments-api', pr: 482, agent: 'Style Bot' }, ctx);
    expect(errorCode(out)).toBe('no_review');
    expect((out as { message: string }).message).toContain("by agent 'Style Bot'");
    expect((out as { message: string }).message).toContain('reviewed by: Perf Reviewer, Security Reviewer');
  });

  it('does not sync when the PR is not imported', async () => {
    const { api, ctx } = setup();
    api.repos = [repo()];
    const out = await call({ repo: 'acme/payments-api', pr: 999 }, ctx);
    expect(errorCode(out)).toBe('pr_not_found');
    expect(api.methodsCalled()).not.toContain('syncRepoPulls');
  });

  it('reports a repo that is not connected', async () => {
    const { ctx } = setup();
    expect(errorCode(await call({ repo: 'acme/other', pr: 1 }, ctx))).toBe('repo_not_connected');
  });

  it('reports a rate limit from the reviews call', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.failures.reviewsForPull = [new ApiFailure({ kind: 'rate_limited', route: 'GET /pulls/:id/reviews', status: 429 })];
    expect(errorCode(await call({ repo: 'acme/payments-api', pr: 482 }, ctx))).toBe('rate_limited');
  });
});

describe('payload options', () => {
  function withFindings(api: FakeApi): void {
    connect(api);
    api.reviews = [
      review({
        findings: [
          finding({ id: 'd', title: 'dismissed one', severity: 'CRITICAL', dismissed_at: '2026-11-20T11:00:00.000Z' }),
          finding({ id: 'w', title: 'warn', severity: 'WARNING', file: 'a.ts' }),
          finding({ id: 'c', title: 'crit', severity: 'CRITICAL', file: 'b.ts' }),
          finding({ id: 's', title: 'sugg', severity: 'SUGGESTION', file: 'c.ts' }),
        ],
      }),
    ];
  }

  it('excludes dismissed findings and sorts by severity', async () => {
    const { api, ctx } = setup();
    withFindings(api);
    const data = okData(await call({ repo: 'acme/payments-api', pr: 482 }, ctx));
    expect(data.findings.map((f: { title: string }) => f.title)).toEqual(['crit', 'warn', 'sugg']);
    expect(data.counts_by_severity).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 1 });
  });

  it('applies min_severity but keeps the unfiltered counts', async () => {
    const { api, ctx } = setup();
    withFindings(api);
    const data = okData(await call({ repo: 'acme/payments-api', pr: 482, min_severity: 'WARNING' }, ctx));
    expect(data.findings).toHaveLength(2);
    expect(data.counts_by_severity.SUGGESTION).toBe(1);
  });

  it('adds rationale, suggestion and confidence when detailed', async () => {
    const { api, ctx } = setup();
    withFindings(api);
    const data = okData(await call({ repo: 'acme/payments-api', pr: 482, response_format: 'detailed' }, ctx));
    expect(data.findings[0]).toMatchObject({
      rationale: expect.any(String),
      suggestion: expect.any(String),
      confidence: 0.81,
    });
  });

  it('paginates with limit and offset and hints the next page', async () => {
    const { api, ctx } = setup();
    withFindings(api);
    const first = await call({ repo: 'acme/payments-api', pr: 482, limit: 2 }, ctx);
    const page1 = okData(first);
    expect(page1.findings.map((f: { title: string }) => f.title)).toEqual(['crit', 'warn']);
    expect(page1).toMatchObject({ has_more: true, next_offset: 2 });
    expect((first as { next?: string }).next).toContain('offset=2');
    const page2 = okData(await call({ repo: 'acme/payments-api', pr: 482, limit: 2, offset: 2 }, ctx));
    expect(page2.findings.map((f: { title: string }) => f.title)).toEqual(['sugg']);
    expect(page2).toMatchObject({ has_more: false, next_offset: null });
  });
});

describe('outputShape', () => {
  const schema = z.object(outputShape);

  it('is compact: no descriptions', () => {
    expect(JSON.stringify(z.toJSONSchema(schema))).not.toContain('description');
  });

  it('accepts the data of every ok outcome', async () => {
    const { api, ctx } = setup();
    connect(api);
    api.reviews = [maxedReview(20)];
    api.active = [activeRun({ run_id: 'run-9' })];
    api.runSequence = [run()];
    const outcomes = [
      await call({ run_id: RUN_ID }, ctx),
      await call({ repo: 'acme/payments-api', pr: 482, response_format: 'detailed', limit: 100 }, ctx),
      await call({ repo: 'acme/payments-api', pr: 482, min_severity: 'CRITICAL', limit: 1 }, ctx),
    ];
    api.reviews = [];
    api.runSequence = [run({ status: 'running', review: null })];
    outcomes.push(await call({ run_id: RUN_ID }, ctx));
    outcomes.push(await call({ repo: 'acme/payments-api', pr: 482 }, ctx));
    expect(outcomes.filter((o) => o.kind === 'ok')).toHaveLength(5);
    for (const o of outcomes) {
      const parsed = schema.safeParse(okData(o));
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }
  });
});
