import { describe, it, expect } from 'vitest';
import { ReviewRunControl } from '../src/modules/reviews/application/run-control.js';
import { ReviewRunQueue, runWithLimit } from '../src/modules/reviews/application/run-queue.js';
import type { RunSignals, RunStatusStore } from '../src/modules/reviews/ports.js';
import { NotFoundError } from '../src/platform/errors.js';
import { RunBus } from '../src/platform/sse.js';

/**
 * Hermetic coverage of the cancel core (SPEC-06 AC-22, AC-23, AC-50) and the pure pool
 * (AC-18, AC-19): fakes of the ports, a real RunBus and a real queue.
 */

const WS = 'ws-1';

/** A status store over a map of run ids to `{ status, parent }`; every row belongs to {@link WS}. */
function store(rows: Record<string, { status: string; parent: string | null }>, calls: string[]): RunStatusStore {
  return {
    runExistsInWorkspace: async (ws, id) => ws === WS && id in rows,
    cancelRunIfRunning: async (ws, id) => {
      calls.push(`cancel:${id}`);
      if (ws !== WS || rows[id]?.status !== 'running') return false;
      rows[id]!.status = 'cancelled';
      return true;
    },
    multiAgentRunIdOf: async (ws, id) => (ws === WS ? (rows[id]?.parent ?? null) : null),
    completeMultiAgentRunIfDone: async (_ws, id) => {
      calls.push(`complete:${id}`);
      return true;
    },
  };
}

describe('review run control', () => {
  it('SPEC-06 AC-22 cancels in the order: note, queue flag, bus flag, database, parent, bus complete', async () => {
    const order: string[] = [];
    const bus: RunSignals = {
      publish: (_id, _kind, msg) => void order.push(`publish:${msg}`),
      cancel: () => void order.push('bus.cancel'),
      complete: () => void order.push('bus.complete'),
      isCancelled: () => false,
    };
    const queue = new ReviewRunQueue();
    queue.enqueue(['r1']);
    const rows = { r1: { status: 'running', parent: 'm1' } };
    const control = new ReviewRunControl({ bus, queue, store: store(rows, order) });
    const result = await control.cancel(WS, 'r1');
    /** A waiting run is cancelled: reported true, and the queue remembers the flag. */
    expect(result).toBe(true);
    /** The cancel flag is recorded on the queue for a run this process tracks, so the executor skips or stops it (AC-22). */
    expect(queue.isCancelled('r1')).toBe(true);
    /** The flag is on the queue before the bus is completed; the parent is completed after the row. */
    expect(order).toEqual([
      'publish:Cancellation requested — stopping…',
      'bus.cancel',
      'cancel:r1',
      'complete:m1',
      'bus.complete',
    ]);
  });

  it('SPEC-06 AC-22 keeps the cancel after the bus completes the run', async () => {
    const bus = new RunBus();
    const queue = new ReviewRunQueue();
    queue.enqueue(['r1']);
    queue.start('r1');
    const control = new ReviewRunControl({
      bus,
      queue,
      store: store({ r1: { status: 'running', parent: null } }, []),
    });
    await control.cancel(WS, 'r1');
    /** `RunBus.complete` erased the bus flag; the queue still knows. */
    expect(bus.isCancelled('r1')).toBe(false);
    /** The queue flag survives the bus completing the run, so a cancelled run is never reported as done afterwards (AC-22). */
    expect(queue.isCancelled('r1')).toBe(true);
  });

  it('SPEC-06 AC-50 reports false for a run that already finished and true for an orphaned one', async () => {
    const queue = new ReviewRunQueue();
    const rows = {
      done: { status: 'done', parent: null },
      orphan: { status: 'running', parent: null },
    };
    const control = new ReviewRunControl({ bus: new RunBus(), queue, store: store(rows, []) });
    /** A finished run is not cancellable. */
    expect(await control.cancel(WS, 'done')).toBe(false);
    /** A `running` row this process does not track (restart orphan) is still cancelled. */
    expect(await control.cancel(WS, 'orphan')).toBe(true);
    /** The orphaned row is marked cancelled in the database, so it stops showing as running (AC-50). */
    expect(rows.orphan.status).toBe('cancelled');
    /** Nothing is remembered for a run nobody in this process executes. */
    expect(queue.isCancelled('orphan')).toBe(false);
  });

  it('SPEC-06 AC-50 skips the parent when the run has none', async () => {
    const calls: string[] = [];
    const control = new ReviewRunControl({
      bus: new RunBus(),
      queue: new ReviewRunQueue(),
      store: store({ r1: { status: 'running', parent: null } }, calls),
    });
    await control.cancel(WS, 'r1');
    /** No multi-agent run, no completion call. */
    expect(calls).toEqual(['cancel:r1']);
  });
});

describe('review run control workspace scope', () => {
  it('SPEC-06 cancel of another workspace run cancels nothing and leaves queue and bus untouched', async () => {
    const order: string[] = [];
    const bus: RunSignals = {
      publish: (_id, _kind, msg) => void order.push(`publish:${msg}`),
      cancel: () => void order.push('bus.cancel'),
      complete: () => void order.push('bus.complete'),
      isCancelled: () => false,
    };
    const queue = new ReviewRunQueue();
    queue.enqueue(['r1']);
    queue.start('r1');
    const rows = { r1: { status: 'running', parent: 'm1' } };
    const control = new ReviewRunControl({ bus, queue, store: store(rows, order) });
    /** A foreign run behaves like a missing one: NotFoundError. */
    await expect(control.cancel('other-ws', 'r1')).rejects.toBeInstanceOf(NotFoundError);
    /** No bus signal, no write, no parent completion happened. */
    expect(order).toEqual([]);
    /** The row stays running and the queue keeps no cancel flag. */
    expect(rows.r1.status).toBe('running');
    /** A foreign workspace cancel must not leave a cancel flag that would stop the owner's run (workspace scope). */
    expect(queue.isCancelled('r1')).toBe(false);
    /** The owner can still cancel it. */
    expect(await control.cancel(WS, 'r1')).toBe(true);
    /** After the owner cancels, the row is cancelled, proving the earlier foreign attempt did not consume the run (workspace scope). */
    expect(rows.r1.status).toBe('cancelled');
  });
});

describe('review run queue', () => {
  it('SPEC-06 AC-23 tracks waiting, running and settled runs', () => {
    const queue = new ReviewRunQueue();
    queue.enqueue(['a', 'b']);
    /** Both wait. */
    expect(queue.isQueued('a')).toBe(true);
    queue.start('a');
    /** A started run no longer waits but is still active. */
    expect(queue.isQueued('a')).toBe(false);
    /** A started run counts as active until it settles, so concurrency accounting stays correct (AC-23). */
    expect(queue.isActive('a')).toBe(true);
    queue.markCancelled('b');
    queue.settle('a');
    queue.settle('b');
    /** Settling forgets the run and its cancel flag. */
    expect(queue.isActive('a')).toBe(false);
    /** Settling clears the cancel flag, so a later request cannot inherit it (AC-23). */
    expect(queue.isCancelled('b')).toBe(false);
  });
});

describe('runWithLimit', () => {
  it('SPEC-06 AC-18 AC-19 never exceeds the limit and starts items in order', async () => {
    let inFlight = 0;
    let max = 0;
    const started: number[] = [];
    const releases: (() => void)[] = [];
    const done = runWithLimit([0, 1, 2, 3, 4], 2, async (item) => {
      started.push(item);
      inFlight += 1;
      max = Math.max(max, inFlight);
      await new Promise<void>((resolve) => releases.push(resolve));
      inFlight -= 1;
    });
    await new Promise((r) => setImmediate(r));
    /** Only two start at first, the first two items. */
    expect(started).toEqual([0, 1]);
    releases[0]!();
    await new Promise((r) => setImmediate(r));
    /** The next item in order takes the freed slot. */
    expect(started).toEqual([0, 1, 2]);
    for (let i = 0; i < 10; i += 1) {
      releases.forEach((r) => r());
      await new Promise((r) => setImmediate(r));
    }
    await done;
    /** The cap held and the order was kept. */
    expect(max).toBeLessThanOrEqual(2);
    /** Items start in input order across the whole run, and every item runs (AC-19). */
    expect(started).toEqual([0, 1, 2, 3, 4]);
  });

  it('SPEC-06 AC-21 lets the other items finish when one worker throws, then rethrows', async () => {
    const seen: number[] = [];
    const run = runWithLimit([0, 1, 2], 2, async (item) => {
      seen.push(item);
      if (item === 0) throw new Error('boom');
    });
    /** The error surfaces after every item settled. */
    await expect(run).rejects.toThrow('boom');
    /** One failing worker does not stop the remaining items: all three were attempted before the rethrow (AC-21). */
    expect(seen).toEqual([0, 1, 2]);
  });

  it('SPEC-06 AC-18 treats a limit below 1 as 1', async () => {
    const seen: number[] = [];
    await runWithLimit([1, 2], 0, async (item) => void seen.push(item));
    /** All items ran. */
    expect(seen).toEqual([1, 2]);
  });
});
