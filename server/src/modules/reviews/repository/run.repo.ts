import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { RunStatus } from '@devdigest/shared';
import type { RunDetail, RunSummary, RunTrace } from '@devdigest/shared';
import type { RunAttribution } from '../helpers.js';

/**
 * Attribution of the runs that produced reviews (agent, source, multi-agent run).
 * @param db - database handle
 * @param workspaceId - tenancy scope; filters `agent_runs.workspace_id`
 * @param runIds - runs to look up
 * @returns run id → attribution; unknown or foreign ids are absent. The agent name is null
 *   when the agent was deleted.
 */
export async function attributionByRunIds(
  db: Db,
  workspaceId: string,
  runIds: string[],
): Promise<Map<string, RunAttribution>> {
  if (runIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: t.agentRuns.id,
      agentId: t.agentRuns.agentId,
      agentName: t.agents.name,
      multiAgentRunId: t.agentRuns.multiAgentRunId,
      source: t.agentRuns.source,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), inArray(t.agentRuns.id, runIds)));
  return new Map(
    rows.map((r) => [
      r.id,
      {
        agent_id: r.agentId,
        agent_name: r.agentName ?? null,
        run_id: r.id,
        multi_agent_run_id: r.multiAgentRunId,
        source: r.source,
      },
    ]),
  );
}

// ---- in-flight / history --------------------------------------------------

/** In-flight runs for a PR (status='running') — the server-side source of
 *  truth for "which agents are running now". Joined with the agent name. */
export async function activeRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<{ run_id: string; agent_id: string | null; agent_name: string | null; ran_at: string | null }[]> {
  const rows = await db
    .select({
      id: t.agentRuns.id,
      agentId: t.agentRuns.agentId,
      ranAt: t.agentRuns.ranAt,
      agentName: t.agents.name,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.prId, prId),
        eq(t.agentRuns.status, 'running'),
      ),
    );
  return rows.map((r) => ({
    run_id: r.id,
    agent_id: r.agentId,
    agent_name: r.agentName ?? null,
    ran_at: r.ranAt ? r.ranAt.toISOString() : null,
  }));
}

/** All runs for a PR (any status), newest first — the PR run history. */
export async function listRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<RunSummary[]> {
  const rows = await db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.prId, prId)))
    .orderBy(desc(t.agentRuns.ranAt));
  return rows.map(({ run, agentName }) => ({
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: agentName ?? null,
    provider: run.provider,
    model: run.model,
    status: run.status,
    error: run.error,
    duration_ms: run.durationMs,
    tokens_in: run.tokensIn,
    tokens_out: run.tokensOut,
    findings_count: run.findingsCount,
    grounding: run.grounding,
    ran_at: run.ranAt ? run.ranAt.toISOString() : null,
    score: run.score,
    blockers: run.blockers,
    cost_usd: run.costUsd,
    multi_agent_run_id: run.multiAgentRunId,
  }));
}

/**
 * USD cost per run id (workspace-scoped).
 * @param db - database handle
 * @param workspaceId - tenancy scope
 * @param runIds - runs to look up
 * @returns run id → `agent_runs.cost_usd` (null when unknown); unknown ids are absent
 */
export async function costByRunIds(
  db: Db,
  workspaceId: string,
  runIds: string[],
): Promise<Map<string, number | null>> {
  if (runIds.length === 0) return new Map();
  const rows = await db
    .select({ id: t.agentRuns.id, costUsd: t.agentRuns.costUsd })
    .from(t.agentRuns)
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), inArray(t.agentRuns.id, runIds)));
  return new Map(rows.map((r) => [r.id, r.costUsd]));
}

/**
 * Delete one agent run (+ its trace via FK cascade) AND the review it produced.
 * Workspace-scoped. `reviews.run_id` has no FK to `agent_runs`, so the review
 * (and its findings, which DO cascade from `reviews`) must be removed explicitly
 * here — otherwise deleting a run from the timeline leaves its findings orphaned
 * in the Review Runs list below.
 */
export async function deleteAgentRun(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  await db
    .delete(t.reviews)
    .where(and(eq(t.reviews.runId, runId), eq(t.reviews.workspaceId, workspaceId)));
  const rows = await db
    .delete(t.agentRuns)
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/**
 * Whether a run exists in the workspace.
 * @param db - database handle
 * @param workspaceId - tenancy scope; filters `agent_runs.workspace_id`
 * @param runId - `agent_runs.id`
 * @returns true when the run belongs to the workspace
 */
export async function runExistsInWorkspace(db: Db, workspaceId: string, runId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: t.agentRuns.id })
    .from(t.agentRuns)
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  return row !== undefined;
}

/** Mark a still-running run of the workspace as cancelled (no-op if it already finished). */
export async function cancelRunIfRunning(db: Db, workspaceId: string, runId: string): Promise<boolean> {
  const rows = await db
    .update(t.agentRuns)
    .set({ status: 'cancelled' })
    .where(
      and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.status, 'running')),
    )
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/** Error text of a run the boot reaper failed (SPEC-06 AC-28). */
export const INTERRUPTED_RUN_ERROR = 'Interrupted: the API restarted before this run finished';

/** On boot: any run still 'running' is orphaned (its process died / restarted),
 *  so mark it failed with {@link INTERRUPTED_RUN_ERROR}. Prevents permanently stuck "running"
 *  runs in the UI. `multi_agent_runs.completed_at` is left untouched. */
export async function reapStaleRunningRuns(db: Db): Promise<number> {
  const rows = await db
    .update(t.agentRuns)
    .set({ status: 'failed', error: INTERRUPTED_RUN_ERROR })
    .where(eq(t.agentRuns.status, 'running'))
    .returning({ id: t.agentRuns.id });
  return rows.length;
}

// ---- observability: agent_runs + run_traces -------------------------------

/** Create an agent_runs row in `running` state; returns its id (= the runId). */
export async function createAgentRun(
  db: Db,
  values: {
    workspaceId: string;
    agentId: string | null;
    prId: string;
    provider: string | null;
    model: string | null;
    /** Shared by every run of one review request (PR-list cost = latest batch). */
    batchId: string | null;
  },
): Promise<string> {
  const [row] = await db
    .insert(t.agentRuns)
    .values({
      workspaceId: values.workspaceId,
      agentId: values.agentId,
      prId: values.prId,
      provider: values.provider,
      model: values.model,
      batchId: values.batchId,
      status: 'running',
      source: 'local',
    })
    .returning({ id: t.agentRuns.id });
  return row!.id;
}

/**
 * Writes a run's terminal status. Only a row still `running` is written, so a run cancelled
 * (or reaped) in the meantime keeps its status (SPEC-06 AC-22, D5).
 * @returns True when the row was written; false when it was no longer `running`.
 */
export async function completeAgentRun(
  db: Db,
  runId: string,
  values: {
    status: 'done' | 'failed' | 'cancelled';
    durationMs: number;
    tokensIn: number;
    tokensOut: number;
    findingsCount: number;
    grounding: string;
    /** Review score (0-100); null on failed/cancelled runs. */
    score?: number | null;
    /** Findings that tripped the agent's gate; 0 on failed/cancelled runs. */
    blockers?: number | null;
    /** Failure reason (status='failed') / cancellation note. Null clears it. */
    error?: string | null;
    /** USD cost of the run; null when unknown and on failed/cancelled runs. */
    costUsd?: number | null;
  },
): Promise<boolean> {
  const rows = await db
    .update(t.agentRuns)
    .set({
      status: values.status,
      durationMs: values.durationMs,
      tokensIn: values.tokensIn,
      tokensOut: values.tokensOut,
      findingsCount: values.findingsCount,
      grounding: values.grounding,
      score: values.score ?? null,
      blockers: values.blockers ?? null,
      error: values.error ?? null,
      costUsd: values.costUsd ?? null,
    })
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.status, 'running')))
    .returning({ id: t.agentRuns.id });
  return rows.length > 0;
}

/** Persist the WHOLE run log as ONE document. PK = runId → agent_runs. */
export async function saveRunTrace(db: Db, runId: string, trace: RunTrace): Promise<void> {
  await db
    .insert(t.runTraces)
    .values({ runId, trace })
    .onConflictDoUpdate({ target: t.runTraces.runId, set: { trace } });
}

export async function getRunTrace(db: Db, runId: string): Promise<RunTrace | undefined> {
  const [row] = await db.select().from(t.runTraces).where(eq(t.runTraces.runId, runId));
  return row ? (row.trace as RunTrace) : undefined;
}

/** A run joined with its agent and the PR it ran on; the review is attached by the caller. */
export type RunDetailBase = Omit<RunDetail, 'review'>;

/**
 * One run with its agent name and PR coordinates (workspace-scoped).
 * @param db - database handle
 * @param workspaceId - tenancy scope; filters `agent_runs.workspace_id`
 * @param runId - `agent_runs.id`
 * @returns the run without its review, or undefined when absent in the workspace
 * @throws Error when `agent_runs.status` holds a value outside {@link RunStatus} (corrupt row)
 */
export async function getRunDetailBase(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<RunDetailBase | undefined> {
  const [row] = await db
    .select({
      run: t.agentRuns,
      agentName: t.agents.name,
      prId: t.pullRequests.id,
      prNumber: t.pullRequests.number,
      repoFullName: t.repos.fullName,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .leftJoin(t.pullRequests, eq(t.pullRequests.id, t.agentRuns.prId))
    .leftJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  if (!row) return undefined;
  const { run } = row;
  const status = RunStatus.safeParse(run.status);
  if (!status.success) {
    throw new Error(`agent_runs ${run.id} has unknown status ${JSON.stringify(run.status)}`);
  }
  return {
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: row.agentName ?? null,
    provider: run.provider,
    model: run.model,
    status: status.data,
    error: run.error,
    duration_ms: run.durationMs,
    tokens_in: run.tokensIn,
    tokens_out: run.tokensOut,
    findings_count: run.findingsCount,
    grounding: run.grounding,
    ran_at: run.ranAt ? run.ranAt.toISOString() : null,
    score: run.score,
    blockers: run.blockers,
    cost_usd: run.costUsd,
    multi_agent_run_id: run.multiAgentRunId,
    pr_id: row.prId ?? null,
    repo_full_name: row.repoFullName ?? null,
    pr_number: row.prNumber ?? null,
  };
}
