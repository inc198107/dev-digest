/**
 * In-memory bookkeeping of the review runs of this process (SPEC-06 AC-18..AC-23, D5), and the
 * pure FIFO pool the executor runs them through. One {@link ReviewRunQueue} lives per process
 * (a container getter), so the executor, cancel and cancel-all share the same cancelled set.
 */

/**
 * Runs `worker` over `items` with at most `limit` in flight, starting items in list order
 * (first in, first out): the next item starts when a running one settles.
 *
 * @param items The work, in the order it must start.
 * @param limit How many workers may run at once; values below 1 count as 1.
 * @param worker Handles one item. It should not throw; a throw does not stop the other items and
 *   the first one is rethrown after every item has settled.
 * @returns Resolves once every item has settled.
 * @throws The first error a worker threw, after all items settled.
 */
export async function runWithLimit<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  const lanes = Math.max(1, Math.floor(limit));
  let next = 0;
  let failed = false;
  let firstError: unknown;
  const lane = async (): Promise<void> => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      try {
        await worker(items[index] as T, index);
      } catch (err) {
        if (!failed) {
          failed = true;
          firstError = err;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, items.length) }, lane));
  if (failed) throw firstError;
}

/**
 * Tracks which runs of this process wait for a slot, which are running and which were cancelled.
 * A cancel is remembered here and not only on the event bus: `RunBus.complete` erases the bus
 * flag, and a run that is still working or waiting must keep seeing it (D5).
 */
export class ReviewRunQueue {
  private readonly queued = new Set<string>();
  private readonly running = new Set<string>();
  private readonly cancelled = new Set<string>();

  /**
   * Registers runs that wait for a slot.
   * @param runIds Run ids, in request order.
   */
  enqueue(runIds: readonly string[]): void {
    for (const id of runIds) this.queued.add(id);
  }

  /**
   * Moves a run from waiting to running.
   * @param runId The run that got a slot.
   */
  start(runId: string): void {
    this.queued.delete(runId);
    this.running.add(runId);
  }

  /**
   * @param runId A run id.
   * @returns True while the run waits for a slot.
   */
  isQueued(runId: string): boolean {
    return this.queued.has(runId);
  }

  /**
   * @param runId A run id.
   * @returns True while this process waits for the run or executes it.
   */
  isActive(runId: string): boolean {
    return this.queued.has(runId) || this.running.has(runId);
  }

  /**
   * Remembers a cancel. Runs this process does not track are ignored: nothing would ever read
   * the flag or clear it.
   * @param runId The run to cancel.
   */
  markCancelled(runId: string): void {
    if (this.isActive(runId)) this.cancelled.add(runId);
  }

  /**
   * @param runId A run id.
   * @returns True when the run was cancelled and is not settled yet.
   */
  isCancelled(runId: string): boolean {
    return this.cancelled.has(runId);
  }

  /**
   * Forgets a run that reached its final state.
   * @param runId The run that finished, failed or was cancelled.
   */
  settle(runId: string): void {
    this.queued.delete(runId);
    this.running.delete(runId);
    this.cancelled.delete(runId);
  }
}
