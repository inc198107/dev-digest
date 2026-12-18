import {
  EvalCasePrMeta,
  EvalConfigSnapshot,
  EvalExpectation,
  EvalPair,
  Finding,
  type EvalCase,
  type EvalCaseLastResult,
  type EvalCaseSummary,
  type EvalRun,
  type EvalRunRecord,
  type EvalRunStatus,
} from '@devdigest/shared';
import { z } from 'zod';
import type * as t from '../../../db/schema.js';
import { caseLastResultCounts } from '../domain/history.js';
import type { FrozenCase, PositionedResult } from '../domain/types.js';
import type { StoredCaseResult } from '../application/ports.js';

export type CaseRow = typeof t.evalCases.$inferSelect;
export type RunRow = typeof t.evalRuns.$inferSelect;
export type ResultRow = typeof t.evalRunResults.$inferSelect;

/** The columns of a run row that a record reads (no `included_cases`, no `config_snapshot`). */
export interface RunRecordRow {
  id: string;
  agentId: string;
  agentName?: string | null;
  status: EvalRunStatus;
  ranAt: Date;
  finishedAt: Date | null;
  casesTotal: number;
  casesDone: number;
  agentVersion: number | null;
  model: string | null;
  configHash: string | null;
  datasetFingerprint: string | null;
  recall: number | null;
  precision: number | null;
  citationAccuracy: number | null;
  reviewedRecall: number | null;
  reviewedPrecision: number | null;
  casesPassed: number;
  casesFailed: number;
  casesError: number;
  invalidCitations: number;
  nearMisses: number;
  unlabelled: number;
  pairsTotal: number;
  pairsReviewed: number;
  durationMs: number | null;
  costUsd: number | null;
}

/**
 * Validate a jsonb value read from the database. A plain `Error` is thrown on a bad shape
 * because the error handler maps a `ZodError` to a 422 "bad client input".
 *
 * @param schema Zod schema of the stored value.
 * @param value The jsonb value.
 * @param label What is being read, for the message (never the value itself).
 * @returns The parsed value.
 */
export function readJson<S extends z.ZodTypeAny>(schema: S, value: unknown, label: string): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`Stored ${label} has an unexpected shape`);
  return parsed.data;
}

const ExpectationList = z.array(EvalExpectation);
const PairList = z.array(EvalPair);
const FindingList = z.array(Finding);

/**
 * @param value jsonb `expected_output` or `expectations`.
 * @returns Validated expectations; null/absent reads as an empty list.
 */
export function toExpectations(value: unknown): z.infer<typeof ExpectationList> {
  return readJson(ExpectationList, value ?? [], 'expectations');
}

/**
 * @param value jsonb `pairs`.
 * @returns Validated pairs; null/absent reads as an empty list.
 */
export function toPairs(value: unknown): z.infer<typeof PairList> {
  return readJson(PairList, value ?? [], 'pairs');
}

/**
 * @param row A case row.
 * @param lastResult The case's last result, or null when it never ran.
 * @returns The summary shape of a case (no diff, files or PR meta).
 */
export function toCaseSummary(row: CaseRow, lastResult: EvalCaseLastResult | null): EvalCaseSummary {
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    agent_id: row.agentId,
    name: row.name,
    type: row.type,
    status: row.status,
    expected_output: toExpectations(row.expectedOutput),
    notes: row.notes,
    source_finding_id: row.sourceFindingId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    last_result: lastResult,
  };
}

/**
 * @param row A case row.
 * @param lastResult The case's last result, or null when it never ran.
 * @returns The full case contract.
 */
export function toCase(row: CaseRow, lastResult: EvalCaseLastResult | null): EvalCase {
  return {
    ...toCaseSummary(row, lastResult),
    input_diff: row.inputDiff ?? '',
    input_files: row.inputFiles ?? [],
    input_meta: readJson(EvalCasePrMeta, row.inputMeta, 'case PR meta'),
  };
}

/** The columns of a result row joined with its run that make a case's last result. */
export interface LastResultRow {
  runId: string;
  ranAt: Date;
  status: ResultRow['status'];
  expectations: unknown;
  pairs: unknown;
  durationMs: number | null;
  costUsd: number | null;
}

/**
 * @param row Latest executed result of a case, joined with its run.
 * @returns The `last_result` contract with the summary counts (AC-27).
 */
export function toLastResult(row: LastResultRow): EvalCaseLastResult {
  const counts = caseLastResultCounts({
    expectations: toExpectations(row.expectations),
    pairs: toPairs(row.pairs),
  });
  return {
    run_id: row.runId,
    ran_at: row.ranAt.toISOString(),
    status: row.status,
    ...counts,
    duration_ms: row.durationMs,
    cost_usd: row.costUsd,
  };
}

/**
 * @param row The record columns of a run.
 * @returns The run record contract.
 */
export function toRunRecord(row: RunRecordRow): EvalRunRecord {
  const metrics: EvalRun = {
    recall: row.recall,
    precision: row.precision,
    citation_accuracy: row.citationAccuracy,
    reviewed_recall: row.reviewedRecall,
    reviewed_precision: row.reviewedPrecision,
    cases_passed: row.casesPassed,
    cases_failed: row.casesFailed,
    cases_error: row.casesError,
    invalid_citations: row.invalidCitations,
    near_misses: row.nearMisses,
    unlabelled: row.unlabelled,
    pairs_total: row.pairsTotal,
    pairs_reviewed: row.pairsReviewed,
    duration_ms: row.durationMs,
    cost_usd: row.costUsd,
  };
  return {
    id: row.id,
    agent_id: row.agentId,
    ...(row.agentName != null ? { agent_name: row.agentName } : {}),
    status: row.status,
    ran_at: row.ranAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
    cases_total: row.casesTotal,
    cases_done: row.casesDone,
    agent_version: row.agentVersion ?? 0,
    model: row.model ?? '',
    config_hash: row.configHash ?? '',
    dataset_fingerprint: row.datasetFingerprint ?? '',
    metrics,
  };
}

const FrozenCaseList = z.array(
  z.object({
    case_id: z.string(),
    name: z.string(),
    type: z.enum(['must_find', 'must_not_flag']),
    expectations: ExpectationList,
    input_diff: z.string(),
    input_meta: EvalCasePrMeta,
    input_fingerprint: z.string(),
  }),
);

/**
 * @param value jsonb `included_cases`.
 * @returns The frozen cases.
 */
export function toFrozenCases(value: unknown): FrozenCase[] {
  return readJson(FrozenCaseList, value ?? [], 'included cases');
}

/**
 * @param value jsonb `config_snapshot`.
 * @returns The configuration snapshot.
 */
export function toConfigSnapshot(value: unknown): z.infer<typeof EvalConfigSnapshot> {
  return readJson(EvalConfigSnapshot, value, 'config snapshot');
}

/**
 * @param row A result row.
 * @returns The stored result contract (without `case_changed`).
 */
export function toStoredResult(row: ResultRow): StoredCaseResult {
  return {
    id: row.id,
    position: row.position,
    case_id: row.caseId,
    case_name: row.caseName,
    case_type: row.caseType,
    expectations: toExpectations(row.expectations),
    status: row.status,
    error: row.error,
    findings: readJson(FindingList, row.findings ?? [], 'findings'),
    returned_count: row.returnedCount,
    dropped_count: row.droppedCount,
    pairs: toPairs(row.pairs),
    unlabelled_count: row.unlabelledCount,
    near_miss_count: row.nearMissCount,
    duration_ms: row.durationMs,
    cost_usd: row.costUsd,
  };
}

/**
 * @param row A result row.
 * @returns The fields the run aggregation and compare read.
 */
export function toPositionedResult(row: ResultRow): PositionedResult {
  return {
    position: row.position,
    status: row.status,
    case_type: row.caseType,
    expectations: toExpectations(row.expectations),
    pairs: toPairs(row.pairs),
    returned_count: row.returnedCount,
    dropped_count: row.droppedCount,
    duration_ms: row.durationMs,
    cost_usd: row.costUsd,
  };
}
