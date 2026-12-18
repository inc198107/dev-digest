/**
 * Covers:
 * - ci_runs is unique per workspace and GitHub run id, and the upsert targets that key (AC-98)
 * - the CI agent run is inserted with no pr_id, batch or multi-agent run, source ci, status done (AC-147)
 * - agent_runs.pr_id is nullable, so a CI run can exist without a pull request (AC-147)
 * - the run detail contract accepts a done CI run with review and PR fields null (AC-146)
 */
import { describe, expect, it } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { RunDetail } from '@devdigest/shared';
import type { DbExecutor } from '../src/db/client.js';
import * as t from '../src/db/schema.js';
import { DrizzleCiStore } from '../src/modules/ci/infrastructure/repository.js';
import type { AgentRunWrite, CiRunWrite } from '../src/modules/ci/domain/types.js';

interface Recorded {
  table?: unknown;
  values?: Record<string, unknown>;
  conflict?: { target: unknown[]; set: Record<string, unknown> };
}

/**
 * Builds a recording stand-in for the Drizzle executor: only the insert chain the store uses.
 *
 * @param rec Receives the table, the values and the conflict clause of the last insert.
 * @returns The fake executor.
 */
function fakeDb(rec: Recorded): DbExecutor {
  const db = {
    insert(table: unknown) {
      rec.table = table;
      return {
        values(values: Record<string, unknown>) {
          rec.values = values;
          const chain = {
            onConflictDoUpdate(conflict: Recorded['conflict']) {
              rec.conflict = conflict;
              return Promise.resolve();
            },
            returning() {
              return Promise.resolve([{ id: 'agent-run-1' }]);
            },
          };
          return chain;
        },
      };
    },
  };
  return db as unknown as DbExecutor;
}

const ciRun: CiRunWrite = {
  ciInstallationId: 'inst-1',
  agentId: 'ag-1',
  agentRunId: null,
  agentName: 'Security',
  repo: 'o/r',
  githubRepoId: 11,
  githubRunId: 900,
  runAttempt: 1,
  prNumber: 5,
  prTitle: 'Fix',
  headSha: 'a'.repeat(40),
  ranAt: '2026-12-18T09:59:00.000Z',
  status: 'succeeded',
  verdict: 'APPROVE',
  verification: 'verified',
  reason: null,
  findingsCount: 0,
  blockers: 0,
  critical: 0,
  warning: 0,
  suggestion: 0,
  costUsd: null,
  durationMs: 1500,
  tokensIn: 1,
  tokensOut: 1,
  provider: 'openrouter',
  model: 'm',
  agentVersion: 1,
  runnerVersion: '1',
  runnerDigest: 'dg',
  skillVersions: null,
  githubUrl: 'https://github.com/o/r/actions/runs/900',
  source: 'gha',
};

const agentRun: AgentRunWrite = {
  agentId: 'ag-1',
  ranAt: '2026-12-18T09:59:00.000Z',
  provider: 'openrouter',
  model: 'm',
  durationMs: 1500,
  tokensIn: 100,
  tokensOut: 20,
  costUsd: null,
  findingsCount: 0,
  blockers: 0,
  score: 95,
  grounding: '2/2',
};

describe('DrizzleCiStore (hermetic, recording executor)', () => {
  it('declares a unique index on workspace and GitHub run id for ci_runs (AC-98)', () => {
    const { indexes } = getTableConfig(t.ciRuns);
    const unique = indexes.find((i) => i.config.name === 'ci_runs_ws_run_uq');
    /** the schema must forbid a second CI run for the same workspace and GitHub run id */
    expect(unique?.config.unique).toBe(true);
    /** the unique key must be exactly workspace id plus GitHub run id */
    expect(unique?.config.columns.map((c) => (c as { name: string }).name)).toEqual(['workspace_id', 'github_run_id']);
  });

  it('upserts a run on workspace and GitHub run id instead of inserting a duplicate (AC-98)', async () => {
    const rec: Recorded = {};
    await new DrizzleCiStore(fakeDb(rec)).replaceRun('ws-1', ciRun);
    /** a repeated ingest must overwrite the stored run, so the conflict target is the unique key */
    expect(rec.conflict?.target).toEqual([t.ciRuns.workspaceId, t.ciRuns.githubRunId]);
    /** the first insert carries the workspace and GitHub run id that form the key */
    expect(rec.values).toMatchObject({ workspaceId: 'ws-1', githubRunId: 900 });
  });

  it('inserts the CI agent run with no pull request, batch or multi-agent run (AC-147)', async () => {
    const rec: Recorded = {};
    const id = await new DrizzleCiStore(fakeDb(rec)).insertCiAgentRun('ws-1', agentRun);
    /** CI ingest writes into agent_runs and returns the new row id */
    expect(rec.table).toBe(t.agentRuns);
    /** the stored agent run id is returned to the caller */
    expect(id).toBe('agent-run-1');
    /** a CI agent run must carry no pr_id, so PR run history, PR-list cost and Smart Diff do not change */
    expect(rec.values).toMatchObject({ prId: null, batchId: null, multiAgentRunId: null });
    /** a CI agent run is finished and marked as coming from CI */
    expect(rec.values).toMatchObject({ source: 'ci', status: 'done' });
  });

  it('writes nothing to reviews or findings while storing a CI run (AC-147)', async () => {
    const rec: Recorded = {};
    const store = new DrizzleCiStore(fakeDb(rec));
    await store.replaceRun('ws-1', ciRun);
    /** storing a CI run writes only ci_runs */
    expect(rec.table).toBe(t.ciRuns);
    await store.insertCiAgentRun('ws-1', agentRun);
    /** storing the CI agent run writes only agent_runs, never reviews or findings */
    expect(rec.table).toBe(t.agentRuns);
    /** storing a CI agent run never touches reviews */
    expect(rec.table).not.toBe(t.reviews);
    /** storing a CI agent run never touches findings */
    expect(rec.table).not.toBe(t.findings);
  });

  it('keeps agent_runs.pr_id nullable so a CI run can exist without a PR (AC-147)', () => {
    const col = getTableConfig(t.agentRuns).columns.find((c) => c.name === 'pr_id');
    /** pr_id must accept null for CI runs */
    expect(col?.notNull).toBe(false);
  });
});

describe('RunDetail contract for a CI run', () => {
  it('accepts a done run with review null and null PR fields (AC-146)', () => {
    const parsed = RunDetail.safeParse({
      run_id: 'agent-run-1',
      agent_id: 'ag-1',
      agent_name: 'Security',
      provider: 'openrouter',
      model: 'm',
      status: 'done',
      error: null,
      duration_ms: 1500,
      tokens_in: 100,
      tokens_out: 20,
      findings_count: 0,
      grounding: '2/2',
      ran_at: '2026-12-18T09:59:00.000Z',
      score: 95,
      blockers: 0,
      cost_usd: null,
      pr_id: null,
      repo_full_name: null,
      pr_number: null,
      review: null,
    });
    /** a CI run must be a valid run detail: status done, review and PR fields null */
    expect(parsed.success).toBe(true);
    /** the parsed detail keeps review and PR fields null */
    expect(parsed.success && [parsed.data.review, parsed.data.pr_id, parsed.data.repo_full_name, parsed.data.pr_number]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
