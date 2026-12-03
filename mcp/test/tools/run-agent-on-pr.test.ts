import { describe, expect, it } from 'vitest';
import { ApiFailure } from '../../src/application/ports.js';
import type { ProgressUpdate } from '../../src/application/ports.js';
import type { ToolContext } from '../../src/application/tool.js';
import type { ToolOutcome } from '../../src/domain/outcome.js';
import { runAgentOnPr } from '../../src/tools/run-agent-on-pr.js';
import { createFakeApi, type FakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';
import { activeRun, agent, pull, repo, review, run } from '../fixtures/api-responses.js';

const ARGS = { repo: 'acme/payments-api', pr: 482, agent: 'Security Reviewer' };
const running = run({ status: 'running', review: null });

interface Setup {
  api: FakeApi;
  ctx: ToolContext;
  updates: ProgressUpdate[];
  sleeps: number[];
}

function setup(overrides: Partial<ToolContext> = {}): Setup {
  const api = createFakeApi();
  api.agents = [agent()];
  api.repos = [repo()];
  api.pulls = [pull()];
  api.runSequence = [run()];
  const fc = createFakeClock();
  const updates: ProgressUpdate[] = [];
  const noop = () => undefined;
  const ctx: ToolContext = {
    api,
    config: { apiUrl: 'http://localhost:3001', webUrl: 'http://localhost:3000', runTimeoutMs: 20_000 },
    clock: fc.clock,
    sleep: fc.sleep,
    progress: { report: (u) => void updates.push(u) },
    signal: new AbortController().signal,
    logger: { info: noop, warn: noop, error: noop },
    ...overrides,
  };
  return { api, ctx, updates, sleeps: fc.sleeps };
}

async function call(ctx: ToolContext, args = ARGS): Promise<ToolOutcome> {
  return runAgentOnPr.handler(args, ctx);
}

function errorOf(o: ToolOutcome): { code: string; message: string; next: string } {
  expect(o.kind).toBe('error');
  return o as { code: string; message: string; next: string };
}

describe('run_agent_on_pr', () => {
  it('has the D4 annotations and a flat bounded input', () => {
    expect(runAgentOnPr.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(Object.keys(runAgentOnPr.inputShape)).toEqual(['repo', 'pr', 'agent']);
    expect(runAgentOnPr.description.length).toBeLessThanOrEqual(300);
  });

  it('happy path: starts a run and returns the findings payload', async () => {
    const { api, ctx } = setup();
    api.runSequence = [running, run()];
    const o = await call(ctx);
    expect(o.kind).toBe('ok');
    if (o.kind !== 'ok') return;
    expect(o.data).toMatchObject({ status: 'done', run_id: 'run-1', attached: false, repo: 'acme/payments-api', pr: 482 });
    expect(api.methodsCalled()).toContain('startReview');
    expect(api.calls.find((c) => c.method === 'startReview')?.args.slice(0, 2)).toEqual(['pr-482', 'agent-1']);
  });

  it('calls loadPullDetail before startReview', async () => {
    const { api, ctx } = setup();
    await call(ctx);
    const m = api.methodsCalled();
    expect(m.indexOf('loadPullDetail')).toBeGreaterThan(-1);
    expect(m.indexOf('loadPullDetail')).toBeLessThan(m.indexOf('startReview'));
  });

  it('attaches to an active run of the same agent without POSTing', async () => {
    const { api, ctx } = setup();
    api.active = [activeRun({ run_id: 'run-9', agent_id: 'agent-1' })];
    api.runSequence = [run({ run_id: 'run-9', review: review({ run_id: 'run-9' }) })];
    const o = await call(ctx);
    expect(api.methodsCalled()).not.toContain('startReview');
    expect(o.kind === 'ok' && o.data).toMatchObject({ attached: true, run_id: 'run-9' });
  });

  it('starts a new run when only another agent is active', async () => {
    const { api, ctx } = setup();
    api.active = [activeRun({ run_id: 'run-9', agent_id: 'agent-2' })];
    await call(ctx);
    expect(api.methodsCalled()).toContain('startReview');
  });

  it('syncs an unsynced PR and then succeeds', async () => {
    const { api, ctx } = setup();
    api.pulls = [];
    api.pullsAfterSync = [pull()];
    const o = await call(ctx);
    expect(api.methodsCalled()).toContain('syncRepoPulls');
    expect(o.kind).toBe('ok');
  });

  it('reports pr_not_found when the PR is still missing after sync', async () => {
    const { api, ctx } = setup();
    api.pulls = [];
    const e = errorOf(await call(ctx));
    expect(e.code).toBe('pr_not_found');
    expect(api.methodsCalled()).not.toContain('startReview');
  });

  it('reports repo_not_connected and never connects the repo', async () => {
    const { api, ctx } = setup();
    api.repos = [];
    const e = errorOf(await call(ctx));
    expect(e.code).toBe('repo_not_connected');
    expect(api.methodsCalled()).not.toContain('startReview');
  });

  it('reports agent_not_found with the available names, before any side effect', async () => {
    const { api, ctx } = setup();
    const e = errorOf(await call(ctx, { ...ARGS, agent: 'Nope' }));
    expect(e.code).toBe('agent_not_found');
    expect(e.message).toContain('Security Reviewer');
    expect(api.methodsCalled()).toEqual(['listAgents']);
  });

  it('reports agent_disabled', async () => {
    const { api, ctx } = setup();
    api.agents = [agent({ enabled: false })];
    expect(errorOf(await call(ctx)).code).toBe('agent_disabled');
  });

  it('maps a 429 on start to rate_limited without retrying', async () => {
    const { api, ctx } = setup();
    api.failures.startReview = [new ApiFailure({ kind: 'rate_limited', route: 'POST /pulls/:id/review', status: 429 })];
    expect(errorOf(await call(ctx)).code).toBe('rate_limited');
    expect(api.methodsCalled().filter((m) => m === 'startReview')).toHaveLength(1);
    expect(api.methodsCalled()).not.toContain('getRun');
  });

  it('failed run: error with the run error and the settings step', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ status: 'failed', error: 'OPENROUTER_API_KEY is not set', review: null })];
    const e = errorOf(await call(ctx));
    expect(e.code).toBe('run_failed');
    expect(e.message).toContain('OPENROUTER_API_KEY is not set');
    expect(e.next).toContain('http://localhost:3000/settings');
  });

  it('cancelled run: run_cancelled error', async () => {
    const { api, ctx } = setup();
    api.runSequence = [run({ status: 'cancelled', review: null })];
    expect(errorOf(await call(ctx)).code).toBe('run_cancelled');
  });

  it('budget exhausted: running status, not an error', async () => {
    const { api, ctx } = setup();
    api.runSequence = [running];
    const o = await call(ctx);
    expect(o.kind).toBe('ok');
    if (o.kind !== 'ok') return;
    expect(o.data).toMatchObject({ status: 'running', run_id: 'run-1', attached: false });
    expect(o.next).toBe('call get_findings with run_id');
  });

  it('sends progress per poll, and never to a missing sink', async () => {
    const { api, ctx, updates } = setup();
    api.runSequence = [running, running, run()];
    await call(ctx);
    expect(updates.length).toBe(2);

    const quiet = setup({ progress: { report: () => undefined } });
    quiet.api.runSequence = [running, run()];
    expect((await call(quiet.ctx)).kind).toBe('ok');
  });

  it('abort stops waiting without cancelling the run', async () => {
    const controller = new AbortController();
    const { api, ctx } = setup({ signal: controller.signal });
    api.runSequence = [running];
    controller.abort();
    const e = errorOf(await call(ctx));
    expect(e.code).toBe('request_cancelled');
    expect(e.message).toContain('run-1');
    expect(api.methodsCalled()).not.toContain('getRun');
  });

  it('a transient 429 while polling does not fail the wait', async () => {
    const { api, ctx } = setup();
    api.failures.getRun = [new ApiFailure({ kind: 'rate_limited', route: 'GET /runs/:id', status: 429 })];
    api.runSequence = [run()];
    expect((await call(ctx)).kind).toBe('ok');
  });

  it('three transient failures give an error with run_id and the restart step', async () => {
    const { api, ctx } = setup();
    const f = () => new ApiFailure({ kind: 'unreachable', route: 'GET /runs/:id' });
    api.failures.getRun = [f(), f(), f()];
    const e = errorOf(await call(ctx));
    expect(e.message).toContain('run-1');
    expect(e.next).toContain('Restart the API');
    expect(e.next).toContain('get_findings with run_id="run-1"');
  });

  it('never touches forbidden routes', async () => {
    const { api, ctx } = setup();
    await call(ctx);
    const allowed = new Set(['listAgents', 'lookupPull', 'loadPullDetail', 'activeRuns', 'startReview', 'getRun', 'listRepos', 'syncRepoPulls']);
    expect(api.methodsCalled().every((m) => allowed.has(m))).toBe(true);
  });
});
