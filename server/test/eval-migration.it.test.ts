import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  console.warn('[eval-migration] Docker not available, skipping integration tests.');
}

/**
 * Reads the Postgres error code and constraint name off a thrown driver error.
 * drizzle 0.38 has no query-error wrapper, but a `cause` fallback keeps the helper
 * working with newer versions.
 *
 * @param err The value thrown by a failed query.
 * @returns The SQLSTATE code and constraint name when present.
 */
function pgError(err: unknown): { code?: string; constraint?: string } {
  const e = err as { code?: string; constraint_name?: string; cause?: unknown };
  if (e && e.code) return { code: e.code, constraint: e.constraint_name };
  const c = e?.cause as { code?: string; constraint_name?: string } | undefined;
  return { code: c?.code, constraint: c?.constraint_name };
}

/**
 * Runs a promise expected to fail and returns the Postgres error details.
 *
 * @param p The pending query.
 * @returns The SQLSTATE code and constraint name of the failure.
 */
async function failure(p: PromiseLike<unknown>): Promise<{ code?: string; constraint?: string }> {
  try {
    await p;
  } catch (err) {
    return pgError(err);
  }
  throw new Error('expected the query to fail');
}

/**
 * Eval pipeline schema (migrations 0017 add-only and 0018 drop-only), checked on a real
 * Postgres: shape of the columns, the single running run per agent, the unique source
 * finding, and the three foreign-key delete behaviours.
 */
d('eval schema migrations (Postgres)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let workspaceId: string;
  let prId: string;
  let reviewId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    const [ws] = await db.insert(t.workspaces).values({ name: 'eval-mig' }).returning();
    workspaceId = ws!.id;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'eval-mig', fullName: 'acme/eval-mig' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'PR',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'abc',
      })
      .returning();
    prId = pr!.id;
    const [rev] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId, kind: 'review' })
      .returning();
    reviewId = rev!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newAgent(): Promise<string> {
    seq += 1;
    const [a] = await db
      .insert(t.agents)
      .values({
        workspaceId,
        name: `agent-${seq}`,
        provider: 'openai',
        model: 'm',
        systemPrompt: 'p',
      })
      .returning();
    return a!.id;
  }

  async function newFinding(): Promise<string> {
    const [f] = await db
      .insert(t.findings)
      .values({
        reviewId,
        file: 'a.ts',
        startLine: 1,
        endLine: 2,
        severity: 'WARNING',
        category: 'bug',
        title: 't',
        rationale: 'r',
        confidence: 0.9,
      })
      .returning();
    return f!.id;
  }

  async function newCase(agentId: string, sourceFindingId?: string) {
    seq += 1;
    const [c] = await db
      .insert(t.evalCases)
      .values({
        workspaceId,
        ownerKind: 'agent',
        ownerId: agentId,
        agentId,
        name: `case-${seq}`,
        type: 'must_find',
        status: 'active',
        sourceFindingId: sourceFindingId ?? null,
        notes: 'keep me',
        inputDiff: 'diff',
        expectedOutput: [{ file: 'a.ts' }],
      })
      .returning();
    return c!;
  }

  function runValues(agentId: string, status: 'running' | 'done') {
    return { workspaceId, agentId, status };
  }

  it('SPEC-05 AC-21 eval_runs lost the per-case columns and gained the aggregate ones', async () => {
    const rows = await db.execute<{ column_name: string }>(
      sql`select column_name from information_schema.columns where table_name = 'eval_runs'`,
    );
    const cols = new Set(Array.from(rows).map((r) => r.column_name));
    for (const gone of ['case_id', 'actual_output', 'pass']) expect(cols.has(gone)).toBe(false);
    for (const added of ['included_cases', 'config_hash', 'cases_passed', 'pairs_total', 'status']) {
      expect(cols.has(added)).toBe(true);
    }
  });

  it('SPEC-05 AC-21 eval_run_results rejects a duplicate (run_id, position)', async () => {
    const agentId = await newAgent();
    const [run] = await db.insert(t.evalRuns).values(runValues(agentId, 'done')).returning();
    const row = {
      runId: run!.id,
      position: 0,
      caseName: 'n',
      caseType: 'must_find' as const,
      expectations: [],
      inputFingerprint: 'fp',
      status: 'passed' as const,
    };
    await db.insert(t.evalRunResults).values(row);
    const err = await failure(db.insert(t.evalRunResults).values(row));
    expect(err.code).toBe('23505');
    expect(err.constraint).toBe('eval_run_results_run_position_uniq');
  });

  it('SPEC-05 AC-64 allows one running run per agent, but done plus running and two agents', async () => {
    const a1 = await newAgent();
    const a2 = await newAgent();
    await db.insert(t.evalRuns).values(runValues(a1, 'done'));
    await db.insert(t.evalRuns).values(runValues(a1, 'running'));
    await db.insert(t.evalRuns).values(runValues(a2, 'running'));
    const err = await failure(db.insert(t.evalRuns).values(runValues(a1, 'running')));
    expect(err.code).toBe('23505');
    expect(err.constraint).toBe('eval_runs_one_running_per_agent');
  });

  it('SPEC-05 AC-14 rejects a second case for the same source finding', async () => {
    const agentId = await newAgent();
    const findingId = await newFinding();
    await newCase(agentId, findingId);
    const err = await failure(newCase(agentId, findingId));
    expect(err.code).toBe('23505');
    expect(err.constraint).toBe('eval_cases_source_finding_id_uniq');
  });

  it('SPEC-05 AC-143 deleting the finding nulls source_finding_id and keeps the case', async () => {
    const agentId = await newAgent();
    const findingId = await newFinding();
    const c = await newCase(agentId, findingId);
    await db.delete(t.findings).where(eq(t.findings.id, findingId));
    const [after] = await db.select().from(t.evalCases).where(eq(t.evalCases.id, c.id));
    expect(after!.sourceFindingId).toBeNull();
    expect({ ...after, sourceFindingId: c.sourceFindingId }).toEqual(c);
  });

  it('SPEC-05 AC-142 deleting the agent removes its cases, runs and results', async () => {
    const agentId = await newAgent();
    const c = await newCase(agentId);
    const [run] = await db.insert(t.evalRuns).values(runValues(agentId, 'done')).returning();
    await db.insert(t.evalRunResults).values({
      runId: run!.id,
      caseId: c.id,
      position: 0,
      caseName: c.name,
      caseType: 'must_find',
      expectations: [],
      inputFingerprint: 'fp',
      status: 'passed',
    });
    await db.delete(t.agents).where(eq(t.agents.id, agentId));
    expect(await db.select().from(t.evalCases).where(eq(t.evalCases.id, c.id))).toHaveLength(0);
    expect(await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, run!.id))).toHaveLength(0);
    expect(
      await db.select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, run!.id)),
    ).toHaveLength(0);
  });

  it('SPEC-05 AC-57 deleting a case nulls the result case_id and keeps the result row', async () => {
    const agentId = await newAgent();
    const c = await newCase(agentId);
    const [run] = await db.insert(t.evalRuns).values(runValues(agentId, 'done')).returning();
    const [res] = await db
      .insert(t.evalRunResults)
      .values({
        runId: run!.id,
        caseId: c.id,
        position: 0,
        caseName: c.name,
        caseType: 'must_find',
        expectations: [],
        inputFingerprint: 'fp',
        status: 'failed',
      })
      .returning();
    await db.delete(t.evalCases).where(eq(t.evalCases.id, c.id));
    const [after] = await db.select().from(t.evalRunResults).where(eq(t.evalRunResults.id, res!.id));
    expect(after!.caseId).toBeNull();
    expect(after!.caseName).toBe(c.name);
  });
});
