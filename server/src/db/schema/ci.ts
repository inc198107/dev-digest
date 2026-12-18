import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { agents } from './agents';
import { agentRuns } from './runs';

/** One agent exported to one GitHub repository (SPEC-07); one agent per repo per workspace. */
export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repo: text('repo').notNull(),
    /** GitHub numeric repository id (bigint, read as a JS number). */
    githubRepoId: bigint('github_repo_id', { mode: 'number' }).notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    baseBranch: text('base_branch').notNull(),
    branch: text('branch').notNull().default('devdigest/ci'),
    prNumber: integer('pr_number'),
    prUrl: text('pr_url'),
    status: text('status').notNull().default('pending'),
    postAs: text('post_as').notNull().default('github_review'),
    triggers: jsonb('triggers').notNull().default(['opened', 'synchronize']),
    agentVersion: integer('agent_version').notNull(),
    workflowVersion: integer('workflow_version').notNull(),
    /** Array of `CiExportedVersion`. */
    exportedVersions: jsonb('exported_versions').notNull().default([]),
    openrouterSecret: text('openrouter_secret'),
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    lastRefreshedAt: timestamp('last_refreshed_at', { withTimezone: true }),
  },
  (t) => ({
    wsRepoUq: uniqueIndex('ci_installations_ws_repo_uq').on(t.workspaceId, t.githubRepoId),
    agentIdx: index('ci_installations_agent_idx').on(t.agentId),
  }),
);

/** One ingested GitHub Actions run of an exported agent (SPEC-07). */
export const ciRuns = pgTable(
  'ci_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
      onDelete: 'set null',
    }),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    agentRunId: uuid('agent_run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    agentName: text('agent_name'),
    repo: text('repo').notNull(),
    githubRepoId: bigint('github_repo_id', { mode: 'number' }).notNull(),
    githubRunId: bigint('github_run_id', { mode: 'number' }).notNull(),
    runAttempt: integer('run_attempt').notNull(),
    prNumber: integer('pr_number'),
    headSha: text('head_sha'),
    prTitle: text('pr_title'),
    ranAt: timestamp('ran_at', { withTimezone: true }),
    status: text('status'),
    verdict: text('verdict'),
    findingsCount: integer('findings_count'),
    blockers: integer('blockers'),
    critical: integer('critical'),
    warning: integer('warning'),
    suggestion: integer('suggestion'),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    provider: text('provider'),
    model: text('model'),
    agentVersion: integer('agent_version'),
    runnerVersion: text('runner_version'),
    runnerDigest: text('runner_digest'),
    skillVersions: jsonb('skill_versions'),
    verification: text('verification'),
    reason: text('reason'),
    githubUrl: text('github_url'),
    source: text('source'),
    ingestedAt: timestamp('ingested_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    wsRunUq: uniqueIndex('ci_runs_ws_run_uq').on(t.workspaceId, t.githubRunId),
    wsRanAtIdx: index('ci_runs_ws_ran_at_idx').on(t.workspaceId, t.ranAt),
    agentIdx: index('ci_runs_agent_idx').on(t.agentId),
  }),
);
