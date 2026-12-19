import { NotFoundError } from '../../../platform/errors.js';
import type { RunSignals, RunStatusStore } from '../ports.js';
import type { ReviewRunQueue } from './run-queue.js';

/** Narrow dependencies of {@link ReviewRunControl}. */
export interface ReviewRunControlDeps {
  bus: RunSignals;
  queue: ReviewRunQueue;
  store: RunStatusStore;
}

/**
 * Use case: cancel one review run (SPEC-06 AC-22, AC-23, AC-50). The cancel is remembered in the
 * queue before the bus is completed, because completing the bus erases its own flag (D5).
 */
export class ReviewRunControl {
  constructor(private readonly deps: ReviewRunControlDeps) {}

  /**
   * Cancels a run: a waiting run never starts, a running one stops at its next checkpoint and
   * its review is not saved, and an orphaned run (its process died) is just marked cancelled.
   * When the run belongs to a multi-agent run and was its last unfinished one, the multi-agent
   * run is completed too.
   *
   * @param workspaceId Tenant scope; a run of another workspace is treated as absent.
   * @param runId `agent_runs.id`.
   * @returns True when the run was waiting or running (in this process or in the database);
   *   false when it had already finished.
   * @throws NotFoundError when the run is absent in the workspace (nothing is touched).
   */
  async cancel(workspaceId: string, runId: string): Promise<boolean> {
    const { bus, queue, store } = this.deps;
    if (!(await store.runExistsInWorkspace(workspaceId, runId))) throw new NotFoundError('Run not found');
    bus.publish(runId, 'info', 'Cancellation requested — stopping…');
    const wasActive = queue.isActive(runId);
    queue.markCancelled(runId);
    bus.cancel(runId);
    const wasRunning = await store.cancelRunIfRunning(workspaceId, runId);
    const multiAgentRunId = await store.multiAgentRunIdOf(workspaceId, runId);
    if (multiAgentRunId) await store.completeMultiAgentRunIfDone(workspaceId, multiAgentRunId);
    bus.complete(runId);
    return wasActive || wasRunning;
  }
}
