import { describe, expect, it } from 'vitest';
import { ApiFailure } from '../../src/application/ports.js';
import type { ProgressUpdate } from '../../src/application/ports.js';
import { waitForRun } from '../../src/application/run-waiter.js';
import { createFakeApi } from '../fakes/fake-api.js';
import { createFakeClock } from '../fakes/fake-clock.js';
import { run } from '../fixtures/api-responses.js';

const running = run({ status: 'running', review: null });

describe('waitForRun', () => {
  it('returns a terminal run and polls with 2s, 3s, 4.5s, 5s intervals', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    api.runSequence = [running, running, running, running, running, run()];
    const result = await waitForRun(api, 'run-1', { budgetMs: 600_000, clock: fc.clock, sleep: fc.sleep });
    expect(result).toEqual({ state: 'terminal', run: run() });
    expect(fc.sleeps).toEqual([2000, 3000, 4500, 5000, 5000]);
  });

  it('stops at the budget while the run is still going', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    api.runSequence = [running];
    const result = await waitForRun(api, 'run-1', { budgetMs: 10_000, clock: fc.clock, sleep: fc.sleep });
    expect(result).toEqual({ state: 'budget' });
    expect(fc.sleeps.reduce((a, b) => a + b, 0)).toBe(10_000);
  });

  it('reports progress per poll only when a sink is given', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    api.runSequence = [running, running, run()];
    const updates: ProgressUpdate[] = [];
    await waitForRun(api, 'run-1', {
      budgetMs: 60_000,
      clock: fc.clock,
      sleep: fc.sleep,
      progress: { report: (u) => void updates.push(u) },
    });
    expect(updates.map((u) => u.progress)).toEqual([0, 2]);
    expect(updates[0]?.total).toBe(60);

    const quiet = createFakeApi();
    quiet.runSequence = [running, run()];
    const r = await waitForRun(quiet, 'run-1', { budgetMs: 60_000, clock: fc.clock, sleep: fc.sleep });
    expect(r.state).toBe('terminal');
  });

  it('tolerates two transient failures in a row', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    api.failures.getRun = [
      new ApiFailure({ kind: 'rate_limited', route: 'GET /runs/:id', status: 429 }),
      new ApiFailure({ kind: 'unreachable', route: 'GET /runs/:id' }),
    ];
    api.runSequence = [run()];
    const result = await waitForRun(api, 'run-1', { budgetMs: 60_000, clock: fc.clock, sleep: fc.sleep });
    expect(result.state).toBe('terminal');
  });

  it('gives up after three transient failures in a row', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    const f = () => new ApiFailure({ kind: 'timeout', route: 'GET /runs/:id' });
    api.failures.getRun = [f(), f(), f()];
    api.runSequence = [run()];
    const result = await waitForRun(api, 'run-1', { budgetMs: 60_000, clock: fc.clock, sleep: fc.sleep });
    expect(result.state).toBe('unavailable');
  });

  it('a success resets the transient counter', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    const f = () => new ApiFailure({ kind: 'rate_limited', route: 'GET /runs/:id', status: 429 });
    api.failures.getRun = [f(), f()];
    api.runSequence = [running, run()];
    const r = await waitForRun(api, 'run-1', { budgetMs: 60_000, clock: fc.clock, sleep: fc.sleep });
    expect(r.state).toBe('terminal');
  });

  it('does not retry a non-transient failure', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    api.failures.getRun = [new ApiFailure({ kind: 'not_found', route: 'GET /runs/:id', status: 404 })];
    const result = await waitForRun(api, 'run-1', { budgetMs: 60_000, clock: fc.clock, sleep: fc.sleep });
    expect(result.state).toBe('failed_call');
    expect(api.methodsCalled()).toEqual(['getRun']);
  });

  it('abort ends the wait and never calls anything but getRun', async () => {
    const api = createFakeApi();
    const fc = createFakeClock();
    api.runSequence = [running];
    const controller = new AbortController();
    const sleep = async (ms: number, signal?: AbortSignal): Promise<void> => {
      await fc.sleep(ms, signal);
      controller.abort();
    };
    const result = await waitForRun(api, 'run-1', {
      budgetMs: 600_000,
      clock: fc.clock,
      sleep,
      signal: controller.signal,
    });
    expect(result).toEqual({ state: 'aborted' });
    expect(new Set(api.methodsCalled())).toEqual(new Set(['getRun']));
  });
});
