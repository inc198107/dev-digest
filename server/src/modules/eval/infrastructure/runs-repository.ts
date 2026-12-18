import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { EvalRunRecord, EvalRunStatus } from '@devdigest/shared';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type {
  CompareSource,
  EvalRunStore,
  InsertRunResult,
  NewEvalRun,
  RunForExecution,
  StoredRunDetail,
} from '../application/ports.js';
import { isUniqueViolation } from './pg-errors.js';
import {
  toConfigSnapshot,
  toFrozenCases,
  toPositionedResult,
  toRunRecord,
  toStoredResult,
} from './mappers.js';

const RUN = t.evalRuns;
const ONE_RUNNING_INDEX = 'eval_runs_one_running_per_agent';

/**
 * The record columns of a run. `agent_version` and `model` are read out of the jsonb snapshot in
 * SQL so the heavy `config_snapshot` and `included_cases` columns never travel in list queries.
 */
const RECORD_COLUMNS = {
  id: RUN.id,
  agentId: RUN.agentId,
  status: RUN.status,
  ranAt: RUN.ranAt,
  finishedAt: RUN.finishedAt,
  casesTotal: RUN.casesTotal,
  casesDone: RUN.casesDone,
  agentVersion: sql<number | null>`(${RUN.configSnapshot}->>'agent_version')::int`,
  model: sql<string | null>`${RUN.configSnapshot}->>'model'`,
  configHash: RUN.configHash,
  datasetFingerprint: RUN.datasetFingerprint,
  recall: RUN.recall,
  precision: RUN.precision,
  citationAccuracy: RUN.citationAccuracy,
  reviewedRecall: RUN.reviewedRecall,
  reviewedPrecision: RUN.reviewedPrecision,
  casesPassed: RUN.casesPassed,
  casesFailed: RUN.casesFailed,
  casesError: RUN.casesError,
  invalidCitations: RUN.invalidCitations,
  nearMisses: RUN.nearMisses,
  unlabelled: RUN.unlabelled,
  pairsTotal: RUN.pairsTotal,
  pairsReviewed: RUN.pairsReviewed,
  durationMs: RUN.durationMs,
  costUsd: RUN.costUsd,
};

/** Drizzle implementation of `EvalRunStore`. */
export class DrizzleEvalRunStore implements EvalRunStore {
  /**
   * @param db The shared client, or a transaction.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns True while the agent has a `running` run.
   */
  async hasRunning(ws: string, agentId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: RUN.id })
      .from(RUN)
      .where(and(eq(RUN.workspaceId, ws), eq(RUN.agentId, agentId), eq(RUN.status, 'running')))
      .limit(1);
    return rows.length > 0;
  }

  /**
   * @param row The run to start.
   * @returns The stored record, or `{ conflict: true }` when the agent already has a running run.
   */
  async insertRunning(row: NewEvalRun): Promise<InsertRunResult> {
    try {
      const [inserted] = await this.db
        .insert(RUN)
        .values({
          workspaceId: row.workspaceId,
          agentId: row.agentId,
          status: 'running',
          ranAt: row.ranAt,
          casesTotal: row.casesTotal,
          configSnapshot: row.configSnapshot,
          configHash: row.configHash,
          datasetFingerprint: row.datasetFingerprint,
          includedCases: row.includedCases,
        })
        .returning({ id: RUN.id });
      const record = await this.getRecord(row.workspaceId, inserted!.id);
      return { run: record! };
    } catch (err) {
      if (isUniqueViolation(err, ONE_RUNNING_INDEX)) return { conflict: true };
      throw err;
    }
  }

  /**
   * @param runId Run id.
   * @returns The status, or undefined when the row is gone.
   */
  async statusOf(runId: string): Promise<EvalRunStatus | undefined> {
    const [row] = await this.db.select({ status: RUN.status }).from(RUN).where(eq(RUN.id, runId)).limit(1);
    return row?.status;
  }

  /**
   * @param runId Run id.
   * @returns The frozen configuration and cases of the run.
   */
  async forExecution(runId: string): Promise<RunForExecution | undefined> {
    const [row] = await this.db
      .select({
        workspaceId: RUN.workspaceId,
        agentId: RUN.agentId,
        configSnapshot: RUN.configSnapshot,
        includedCases: RUN.includedCases,
      })
      .from(RUN)
      .where(eq(RUN.id, runId))
      .limit(1);
    if (!row) return undefined;
    return {
      workspaceId: row.workspaceId,
      agentId: row.agentId,
      snapshot: toConfigSnapshot(row.configSnapshot),
      included: toFrozenCases(row.includedCases),
    };
  }

  /**
   * @param ws Workspace id.
   * @param id Run id.
   * @returns The run record, or undefined.
   */
  async getRecord(ws: string, id: string): Promise<EvalRunRecord | undefined> {
    const [row] = await this.db
      .select(RECORD_COLUMNS)
      .from(RUN)
      .where(and(eq(RUN.workspaceId, ws), eq(RUN.id, id)))
      .limit(1);
    return row ? toRunRecord(row) : undefined;
  }

  /**
   * @param ws Workspace id.
   * @param id Run id.
   * @returns The record, snapshot and stored results in position order, or undefined.
   */
  async getDetail(ws: string, id: string): Promise<StoredRunDetail | undefined> {
    const [row] = await this.db
      .select({ ...RECORD_COLUMNS, configSnapshot: RUN.configSnapshot })
      .from(RUN)
      .where(and(eq(RUN.workspaceId, ws), eq(RUN.id, id)))
      .limit(1);
    if (!row) return undefined;
    const results = await this.resultRows(ws, [id]);
    return {
      ...toRunRecord(row),
      config_snapshot: toConfigSnapshot(row.configSnapshot),
      results: results.map(toStoredResult),
    };
  }

  /**
   * Result rows of runs, read through the join with `eval_runs.workspace_id` (AC-138).
   *
   * @param ws Workspace id.
   * @param runIds Run ids.
   * @returns Result rows ordered by run and position.
   */
  private async resultRows(ws: string, runIds: string[]) {
    const rows = await this.db
      .select({ result: t.evalRunResults })
      .from(t.evalRunResults)
      .innerJoin(RUN, eq(t.evalRunResults.runId, RUN.id))
      .where(and(eq(RUN.workspaceId, ws), inArray(t.evalRunResults.runId, runIds)))
      .orderBy(asc(t.evalRunResults.runId), asc(t.evalRunResults.position));
    return rows.map((r) => r.result);
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns Run records newest first, ties by id (AC-109).
   */
  async listByAgent(ws: string, agentId: string): Promise<EvalRunRecord[]> {
    const rows = await this.db
      .select(RECORD_COLUMNS)
      .from(RUN)
      .where(and(eq(RUN.workspaceId, ws), eq(RUN.agentId, agentId)))
      .orderBy(desc(RUN.ranAt), desc(RUN.id));
    return rows.map(toRunRecord);
  }

  /**
   * @param ws Workspace id.
   * @param limit Maximum number of runs.
   * @returns The most recent runs with `agent_name`.
   */
  async listRecent(ws: string, limit: number): Promise<EvalRunRecord[]> {
    const rows = await this.db
      .select({ ...RECORD_COLUMNS, agentName: t.agents.name })
      .from(RUN)
      .innerJoin(t.agents, eq(RUN.agentId, t.agents.id))
      .where(eq(RUN.workspaceId, ws))
      .orderBy(desc(RUN.ranAt), desc(RUN.id))
      .limit(limit);
    return rows.map(toRunRecord);
  }

  /**
   * @param ws Workspace id.
   * @param agentIds Agent ids.
   * @returns Done runs of those agents, oldest first.
   */
  async listDoneChrono(ws: string, agentIds: string[]): Promise<EvalRunRecord[]> {
    if (agentIds.length === 0) return [];
    const rows = await this.db
      .select(RECORD_COLUMNS)
      .from(RUN)
      .where(and(eq(RUN.workspaceId, ws), eq(RUN.status, 'done'), inArray(RUN.agentId, agentIds)))
      .orderBy(asc(RUN.ranAt), asc(RUN.id));
    return rows.map(toRunRecord);
  }

  /**
   * @param ws Workspace id.
   * @param oldId Id of the older run.
   * @param newId Id of the newer run.
   * @returns Both sides, or undefined when either run is not in the workspace.
   */
  async forCompare(
    ws: string,
    oldId: string,
    newId: string,
  ): Promise<{ old: CompareSource; new: CompareSource } | undefined> {
    const ids = [...new Set([oldId, newId])];
    const runs = await this.db
      .select({
        ...RECORD_COLUMNS,
        configSnapshot: RUN.configSnapshot,
        includedCases: RUN.includedCases,
      })
      .from(RUN)
      .where(and(eq(RUN.workspaceId, ws), inArray(RUN.id, ids)));
    const results = await this.resultRows(ws, ids);
    const side = (id: string): CompareSource | undefined => {
      const row = runs.find((r) => r.id === id);
      if (!row) return undefined;
      const record = toRunRecord(row);
      const snapshot = toConfigSnapshot(row.configSnapshot);
      return {
        record,
        input: {
          included_cases: toFrozenCases(row.includedCases),
          results: results.filter((r) => r.runId === id).map(toPositionedResult),
          config_snapshot: snapshot,
          config_hash: record.config_hash,
          dataset_fingerprint: record.dataset_fingerprint,
        },
      };
    };
    const old = side(oldId);
    const next = side(newId);
    return old && next ? { old, new: next } : undefined;
  }

  /**
   * @param ws Workspace id.
   * @param id Run id.
   * @param now Finish time.
   * @returns True when the run was running and is now cancelled (D3).
   */
  async cancelIfRunning(ws: string, id: string, now: Date): Promise<boolean> {
    const rows = await this.db
      .update(RUN)
      .set({ status: 'cancelled', finishedAt: now })
      .where(and(eq(RUN.workspaceId, ws), eq(RUN.id, id), eq(RUN.status, 'running')))
      .returning({ id: RUN.id });
    return rows.length > 0;
  }

  /**
   * @param runId Run id.
   * @param status Terminal status.
   * @param now Finish time.
   * @returns True when the run was still running and got the status.
   */
  async finalizeIfRunning(runId: string, status: EvalRunStatus, now: Date): Promise<boolean> {
    const rows = await this.db
      .update(RUN)
      .set({ status, finishedAt: now })
      .where(and(eq(RUN.id, runId), eq(RUN.status, 'running')))
      .returning({ id: RUN.id });
    return rows.length > 0;
  }

  /**
   * @param now Finish time.
   * @returns The number of runs moved from `running` to `interrupted` (AC-79).
   */
  async markRunningInterrupted(now: Date): Promise<number> {
    const rows = await this.db
      .update(RUN)
      .set({ status: 'interrupted', finishedAt: now })
      .where(eq(RUN.status, 'running'))
      .returning({ id: RUN.id });
    return rows.length;
  }
}
