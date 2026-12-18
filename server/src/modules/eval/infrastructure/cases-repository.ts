import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  EvalCasePrMeta,
  type EvalCase,
  type EvalCaseLastResult,
  type EvalCaseSummary,
  type EvalExpectation,
} from '@devdigest/shared';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type {
  EvalCasePatch,
  EvalCaseRef,
  EvalCaseStore,
  FrozenCaseSource,
  InsertCaseResult,
  NewEvalCase,
} from '../application/ports.js';
import { isUniqueViolation } from './pg-errors.js';
import { readJson, toCase, toCaseSummary, toExpectations, toLastResult } from './mappers.js';

const SOURCE_FINDING_INDEX = 'eval_cases_source_finding_id_uniq';

/** Drizzle implementation of `EvalCaseStore`; every query is scoped by workspace. */
export class DrizzleEvalCaseStore implements EvalCaseStore {
  /**
   * @param db The shared client, or a transaction.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * Last result per case: the case's result in the most recently started run that has a result
   * row for it. Runs that stopped before reaching the case have no row and change nothing
   * (SPEC-05 AC-26). Results are read through the join with `eval_runs.workspace_id` (AC-138).
   *
   * @param ws Workspace id.
   * @param caseIds Case ids.
   * @returns Last result by case id; never-run cases are absent.
   */
  private async lastResults(ws: string, caseIds: string[]): Promise<Map<string, EvalCaseLastResult>> {
    const out = new Map<string, EvalCaseLastResult>();
    if (caseIds.length === 0) return out;
    const r = t.evalRunResults;
    const run = t.evalRuns;
    const rows = await this.db
      .selectDistinctOn([r.caseId], {
        caseId: r.caseId,
        runId: run.id,
        ranAt: run.ranAt,
        status: r.status,
        expectations: r.expectations,
        pairs: r.pairs,
        durationMs: r.durationMs,
        costUsd: r.costUsd,
      })
      .from(r)
      .innerJoin(run, eq(r.runId, run.id))
      .where(and(eq(run.workspaceId, ws), inArray(r.caseId, caseIds)))
      .orderBy(r.caseId, desc(run.ranAt), desc(run.id));
    for (const row of rows) {
      if (row.caseId) out.set(row.caseId, toLastResult(row));
    }
    return out;
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns Summaries newest first, ties by id (AC-23), with last results.
   */
  async listByAgent(ws: string, agentId: string): Promise<EvalCaseSummary[]> {
    const rows = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.agentId, agentId)))
      .orderBy(desc(t.evalCases.createdAt), desc(t.evalCases.id));
    const last = await this.lastResults(
      ws,
      rows.map((r) => r.id),
    );
    return rows.map((r) => toCaseSummary(r, last.get(r.id) ?? null));
  }

  /**
   * @param ws Workspace id.
   * @param id Case id.
   * @returns The case with its last result, or undefined.
   */
  async get(ws: string, id: string): Promise<EvalCase | undefined> {
    const [row] = await this.db
      .select()
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .limit(1);
    if (!row) return undefined;
    const last = await this.lastResults(ws, [id]);
    return toCase(row, last.get(id) ?? null);
  }

  /**
   * @param ws Workspace id.
   * @param findingId Source finding id.
   * @returns The id of the case created from the finding, if any.
   */
  async findIdBySourceFinding(ws: string, findingId: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.sourceFindingId, findingId)))
      .limit(1);
    return row?.id;
  }

  /**
   * @param row The case to insert.
   * @returns The stored case, or `{ conflict: id }` when the finding already has a case (AC-14).
   */
  async insert(row: NewEvalCase): Promise<InsertCaseResult> {
    try {
      const [inserted] = await this.db
        .insert(t.evalCases)
        .values({
          workspaceId: row.workspaceId,
          ownerKind: 'agent',
          ownerId: row.agentId,
          agentId: row.agentId,
          type: row.type,
          status: row.status,
          name: row.name,
          notes: row.notes,
          inputDiff: row.inputDiff,
          inputFiles: row.inputFiles,
          inputMeta: row.inputMeta,
          expectedOutput: row.expectedOutput,
          sourceFindingId: row.sourceFindingId,
          createdAt: row.now,
          updatedAt: row.now,
        })
        .returning();
      return { case: toCase(inserted!, null) };
    } catch (err) {
      if (row.sourceFindingId && isUniqueViolation(err, SOURCE_FINDING_INDEX)) {
        const existing = await this.findIdBySourceFinding(row.workspaceId, row.sourceFindingId);
        if (existing) return { conflict: existing };
      }
      throw err;
    }
  }

  /**
   * @param ws Workspace id.
   * @param id Case id.
   * @param patch New name, notes, expectations and update time.
   * @returns The updated case, or undefined when it does not exist.
   */
  async update(ws: string, id: string, patch: EvalCasePatch): Promise<EvalCase | undefined> {
    const [row] = await this.db
      .update(t.evalCases)
      .set({
        name: patch.name,
        notes: patch.notes,
        expectedOutput: patch.expected_output,
        updatedAt: patch.updatedAt,
      })
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning({ id: t.evalCases.id });
    return row ? this.get(ws, id) : undefined;
  }

  /**
   * @param ws Workspace id.
   * @param id Case id.
   * @param now Update time.
   * @returns The active case, or undefined when it does not exist.
   */
  async confirm(ws: string, id: string, now: Date): Promise<EvalCase | undefined> {
    const [row] = await this.db
      .update(t.evalCases)
      .set({ status: 'active', updatedAt: now })
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning({ id: t.evalCases.id });
    return row ? this.get(ws, id) : undefined;
  }

  /**
   * @param ws Workspace id.
   * @param id Case id.
   * @returns True when a case was deleted.
   */
  async delete(ws: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning({ id: t.evalCases.id });
    return rows.length > 0;
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns Active cases oldest first, ties by id (AC-62); drafts are excluded.
   */
  async activeForRun(ws: string, agentId: string): Promise<FrozenCaseSource[]> {
    const rows = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.agentId, agentId),
          eq(t.evalCases.status, 'active'),
        ),
      )
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return rows.map((r) => ({
      case_id: r.id,
      name: r.name,
      type: r.type,
      expectations: toExpectations(r.expectedOutput),
      input_diff: r.inputDiff ?? '',
      input_meta: readJson(EvalCasePrMeta, r.inputMeta, 'case PR meta'),
    }));
  }

  /**
   * @param ws Workspace id.
   * @param ids Case ids.
   * @returns Id, agent and status of the cases that exist in the workspace.
   */
  async getMany(ws: string, ids: string[]): Promise<EvalCaseRef[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({ id: t.evalCases.id, agentId: t.evalCases.agentId, status: t.evalCases.status })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), inArray(t.evalCases.id, ids)));
    return rows.map((r) => ({ id: r.id, agent_id: r.agentId, status: r.status }));
  }

  /**
   * @param ws Workspace id.
   * @param caseIds Case ids.
   * @returns Live expectations by case id; deleted cases are absent.
   */
  async liveExpectations(ws: string, caseIds: string[]): Promise<Map<string, EvalExpectation[]>> {
    const out = new Map<string, EvalExpectation[]>();
    if (caseIds.length === 0) return out;
    const rows = await this.db
      .select({ id: t.evalCases.id, expectedOutput: t.evalCases.expectedOutput })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), inArray(t.evalCases.id, caseIds)));
    for (const r of rows) out.set(r.id, toExpectations(r.expectedOutput));
    return out;
  }

  /**
   * @param ws Workspace id.
   * @param findingIds Finding ids.
   * @returns Case id by source finding id.
   */
  async linksByFindingIds(ws: string, findingIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (findingIds.length === 0) return out;
    const rows = await this.db
      .select({ id: t.evalCases.id, findingId: t.evalCases.sourceFindingId })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), inArray(t.evalCases.sourceFindingId, findingIds)));
    for (const r of rows) if (r.findingId) out.set(r.findingId, r.id);
    return out;
  }
}
