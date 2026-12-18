import { and, eq, isNull, notExists, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { NewAgentRun, ReviewStartStore } from '../ports.js';

/**
 * Persistence of starting a multi-agent review (SPEC-06). Every function takes a database handle
 * or a transaction, so the unit of work can run them in one transaction (AC-6).
 */

/**
 * Creates the parent row of a multi-agent run (AC-2, AC-14).
 * @param db - database handle or transaction
 * @param input - workspace, PR and the retried run (null for a first attempt)
 * @returns the new `multi_agent_runs.id`
 */
export async function createMultiAgentRun(
  db: DbExecutor,
  input: { workspaceId: string; prId: string; retryOfId: string | null },
): Promise<string> {
  const [row] = await db
    .insert(t.multiAgentRuns)
    .values({ workspaceId: input.workspaceId, prId: input.prId, retryOfId: input.retryOfId })
    .returning({ id: t.multiAgentRuns.id });
  return row!.id;
}

/**
 * Creates a `running` agent run. `ran_at` is `clock_timestamp()`, not the transaction's `now()`,
 * so rows inserted one after another in a transaction get strictly growing times and the request
 * order survives `ORDER BY ran_at, id` (D6).
 * @param db - database handle or transaction
 * @param input - the run to create
 * @returns the new `agent_runs.id`
 */
export async function createAgentRun(db: DbExecutor, input: NewAgentRun): Promise<string> {
  const [row] = await db
    .insert(t.agentRuns)
    .values({
      workspaceId: input.workspaceId,
      agentId: input.agentId,
      prId: input.prId,
      provider: input.provider,
      model: input.model,
      batchId: input.batchId,
      multiAgentRunId: input.multiAgentRunId,
      ranAt: sql`clock_timestamp()`,
      status: 'running',
      source: 'local',
    })
    .returning({ id: t.agentRuns.id });
  return row!.id;
}

/**
 * @param db - database handle
 * @param workspaceId - tenant scope
 * @param id - `multi_agent_runs.id`
 * @returns the run's id and PR, or undefined when it is absent in the workspace
 */
export async function findMultiAgentRunRef(
  db: DbExecutor,
  workspaceId: string,
  id: string,
): Promise<{ id: string; prId: string } | undefined> {
  const [row] = await db
    .select({ id: t.multiAgentRuns.id, prId: t.multiAgentRuns.prId })
    .from(t.multiAgentRuns)
    .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.id, id)));
  return row;
}

/**
 * @param db - database handle
 * @param workspaceId - tenancy scope; filters `agent_runs.workspace_id`
 * @param runId - `agent_runs.id`
 * @returns the run's `multi_agent_run_id`, or null (no such run in the workspace, or a single-agent run)
 */
export async function multiAgentRunIdOf(db: DbExecutor, workspaceId: string, runId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: t.agentRuns.multiAgentRunId })
    .from(t.agentRuns)
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  return row?.id ?? null;
}

/**
 * Stamps `completed_at` with the database clock once no run of the multi-agent run is `running`
 * (AC-27). Idempotent: an already stamped row is left alone.
 * @param db - database handle
 * @param workspaceId - tenancy scope; filters `multi_agent_runs.workspace_id`
 * @param id - `multi_agent_runs.id`
 * @returns true when this call stamped it
 */
export async function completeMultiAgentRunIfDone(db: DbExecutor, workspaceId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(t.multiAgentRuns)
    .set({ completedAt: sql`now()` })
    .where(
      and(
        eq(t.multiAgentRuns.id, id),
        eq(t.multiAgentRuns.workspaceId, workspaceId),
        isNull(t.multiAgentRuns.completedAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(t.agentRuns)
            .where(and(eq(t.agentRuns.multiAgentRunId, id), eq(t.agentRuns.status, 'running'))),
        ),
      ),
    )
    .returning({ id: t.multiAgentRuns.id });
  return rows.length > 0;
}

/** {@link ReviewStartStore} over Drizzle; built on a transaction by the unit of work. */
export class ReviewStartRepository implements ReviewStartStore {
  /**
   * @param db - the shared client, or a transaction when built by the unit of work
   */
  constructor(private readonly db: DbExecutor) {}

  createMultiAgentRun(input: { workspaceId: string; prId: string; retryOfId: string | null }): Promise<string> {
    return createMultiAgentRun(this.db, input);
  }

  createAgentRun(input: NewAgentRun): Promise<string> {
    return createAgentRun(this.db, input);
  }
}
