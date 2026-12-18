import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
  unique,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { findings } from './reviews';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    notes: text('notes'),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    type: text('type', { enum: ['must_find', 'must_not_flag'] }).notNull(),
    status: text('status', { enum: ['draft', 'active'] }).notNull(),
    sourceFindingId: uuid('source_finding_id').references(() => findings.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    sourceFindingUnique: uniqueIndex('eval_cases_source_finding_id_uniq').on(t.sourceFindingId),
    agentCreatedIdx: index('eval_cases_agent_created_idx').on(t.agentId, t.createdAt, t.id),
  }),
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    status: text('status', {
      enum: ['running', 'done', 'failed', 'cancelled', 'interrupted'],
    }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    casesTotal: integer('cases_total').notNull().default(0),
    casesDone: integer('cases_done').notNull().default(0),
    configSnapshot: jsonb('config_snapshot'),
    configHash: text('config_hash'),
    datasetFingerprint: text('dataset_fingerprint'),
    includedCases: jsonb('included_cases'),
    casesPassed: integer('cases_passed').notNull().default(0),
    casesFailed: integer('cases_failed').notNull().default(0),
    casesError: integer('cases_error').notNull().default(0),
    invalidCitations: integer('invalid_citations').notNull().default(0),
    nearMisses: integer('near_misses').notNull().default(0),
    unlabelled: integer('unlabelled').notNull().default(0),
    pairsTotal: integer('pairs_total').notNull().default(0),
    pairsReviewed: integer('pairs_reviewed').notNull().default(0),
    reviewedRecall: doublePrecision('reviewed_recall'),
    reviewedPrecision: doublePrecision('reviewed_precision'),
  },
  (t) => ({
    oneRunningPerAgent: uniqueIndex('eval_runs_one_running_per_agent')
      .on(t.agentId)
      .where(sql`status = 'running'`),
    agentRanIdx: index('eval_runs_agent_ran_idx').on(t.agentId, t.ranAt, t.id),
    workspaceRanIdx: index('eval_runs_workspace_ran_idx').on(t.workspaceId, t.ranAt),
  }),
);

export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').references(() => evalCases.id, { onDelete: 'set null' }),
    position: integer('position').notNull(),
    caseName: text('case_name').notNull(),
    caseType: text('case_type', { enum: ['must_find', 'must_not_flag'] }).notNull(),
    expectations: jsonb('expectations').notNull(),
    inputFingerprint: text('input_fingerprint').notNull(),
    status: text('status', { enum: ['passed', 'failed', 'error'] }).notNull(),
    error: text('error'),
    findings: jsonb('findings'),
    returnedCount: integer('returned_count').notNull().default(0),
    droppedCount: integer('dropped_count').notNull().default(0),
    pairs: jsonb('pairs'),
    unlabelledCount: integer('unlabelled_count').notNull().default(0),
    nearMissCount: integer('near_miss_count').notNull().default(0),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    runPositionUnique: unique('eval_run_results_run_position_uniq').on(t.runId, t.position),
    caseIdx: index('eval_run_results_case_idx').on(t.caseId),
  }),
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
