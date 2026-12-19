import { and, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import type { CiInstallationStatus, CiSecretStatus, RunTrace } from '@devdigest/shared';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { CiStore } from '../application/ports.js';
import type {
  AgentRunWrite,
  CiRunRecord,
  CiRunsFilter,
  CiRunWrite,
  InstallationRecord,
  InstallWrite,
  RunsCursor,
  StoredAttempt,
} from '../domain/types.js';
import { toCiRunRecord, toInstallationRecord } from './mappers.js';

/**
 * CI persistence (infrastructure ring). Owns `ci_installations` and `ci_runs`, plus the CI-only
 * write path into `agent_runs` and `run_traces`: the spec lets CI ingest write its own rows
 * because `createAgentRun` writes source `local` and requires a pull request. Implements the
 * `CiStore` port; Drizzle rows never leave this file and `mappers.ts`. Every query is scoped by
 * the workspace the caller passes.
 */
export class DrizzleCiStore implements CiStore {
  /**
   * @param db The shared client or an open transaction.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * @param ws Workspace id.
   * @param githubRepoId GitHub numeric repository id.
   * @returns The installation of that repository, if any.
   */
  async installationByRepoId(ws: string, githubRepoId: number): Promise<InstallationRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(t.ciInstallations)
      .where(and(eq(t.ciInstallations.workspaceId, ws), eq(t.ciInstallations.githubRepoId, githubRepoId)));
    return row ? toInstallationRecord(row) : undefined;
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns Installations of the agent, oldest first.
   */
  async installationsOfAgent(ws: string, agentId: string): Promise<InstallationRecord[]> {
    const rows = await this.db
      .select()
      .from(t.ciInstallations)
      .where(and(eq(t.ciInstallations.workspaceId, ws), eq(t.ciInstallations.agentId, agentId)))
      .orderBy(t.ciInstallations.installedAt, t.ciInstallations.id);
    return rows.map(toInstallationRecord);
  }

  /**
   * @param ws Workspace id.
   * @returns All installations of the workspace, oldest first.
   */
  async installationsOfWorkspace(ws: string): Promise<InstallationRecord[]> {
    const rows = await this.db
      .select()
      .from(t.ciInstallations)
      .where(eq(t.ciInstallations.workspaceId, ws))
      .orderBy(t.ciInstallations.installedAt, t.ciInstallations.id);
    return rows.map(toInstallationRecord);
  }

  /**
   * Insert an installation (status `pending`) or, when the repository is already installed in the
   * workspace, update it and append the exported version. One atomic upsert on
   * `(workspace_id, github_repo_id)`.
   *
   * @param ws Workspace id.
   * @param input The install to save.
   * @returns The stored installation.
   */
  async saveInstall(ws: string, input: InstallWrite): Promise<InstallationRecord> {
    const now = new Date(input.now);
    const appended = sql`${t.ciInstallations.exportedVersions} || ${JSON.stringify([input.exportedVersion])}::jsonb`;
    const [row] = await this.db
      .insert(t.ciInstallations)
      .values({
        workspaceId: ws,
        agentId: input.agentId,
        repo: input.repo,
        githubRepoId: input.githubRepoId,
        targetType: 'gha',
        baseBranch: input.baseBranch,
        prNumber: input.prNumber,
        prUrl: input.prUrl,
        status: 'pending',
        postAs: input.postAs,
        triggers: input.triggers,
        agentVersion: input.agentVersion,
        workflowVersion: input.workflowVersion,
        exportedVersions: [input.exportedVersion],
        installedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [t.ciInstallations.workspaceId, t.ciInstallations.githubRepoId],
        set: {
          agentId: input.agentId,
          repo: input.repo,
          baseBranch: input.baseBranch,
          prNumber: input.prNumber,
          prUrl: input.prUrl,
          postAs: input.postAs,
          triggers: input.triggers,
          agentVersion: input.agentVersion,
          workflowVersion: input.workflowVersion,
          exportedVersions: appended,
          updatedAt: now,
        },
      })
      .returning();
    return toInstallationRecord(row!);
  }

  /**
   * @param ws Workspace id.
   * @param installationId Installation id.
   * @param input New status, secret state, repo name and refresh time (ISO).
   */
  async saveRefreshState(
    ws: string,
    installationId: string,
    input: { repo: string; status: CiInstallationStatus; openrouterSecret: CiSecretStatus; lastRefreshedAt: string },
  ): Promise<void> {
    await this.db
      .update(t.ciInstallations)
      .set({
        repo: input.repo,
        status: input.status,
        openrouterSecret: input.openrouterSecret,
        lastRefreshedAt: new Date(input.lastRefreshedAt),
      })
      .where(and(eq(t.ciInstallations.workspaceId, ws), eq(t.ciInstallations.id, installationId)));
  }

  /**
   * A stored attempt is `final` once its status is no longer `running`.
   *
   * @param ws Workspace id.
   * @param githubRunIds GitHub run ids to look up.
   * @returns Stored attempts keyed by GitHub run id.
   */
  async storedAttempts(ws: string, githubRunIds: number[]): Promise<Map<number, StoredAttempt>> {
    const out = new Map<number, StoredAttempt>();
    if (githubRunIds.length === 0) return out;
    const rows = await this.db
      .select()
      .from(t.ciRuns)
      .where(and(eq(t.ciRuns.workspaceId, ws), inArray(t.ciRuns.githubRunId, githubRunIds)));
    for (const row of rows) {
      const rec = toCiRunRecord(row);
      out.set(rec.githubRunId, {
        githubRunId: rec.githubRunId,
        runAttempt: rec.runAttempt,
        status: rec.status,
        verification: rec.verification,
        agentRunId: rec.agentRunId,
        final: rec.status !== 'running',
      });
    }
    return out;
  }

  /**
   * Upsert a run on `(workspace_id, github_run_id)`: at most one entry per run (AC-98).
   *
   * @param ws Workspace id.
   * @param run The run to store.
   */
  async replaceRun(ws: string, run: CiRunWrite): Promise<void> {
    const values = {
      ciInstallationId: run.ciInstallationId,
      agentId: run.agentId,
      agentRunId: run.agentRunId,
      agentName: run.agentName,
      repo: run.repo,
      githubRepoId: run.githubRepoId,
      runAttempt: run.runAttempt,
      prNumber: run.prNumber,
      prTitle: run.prTitle,
      headSha: run.headSha,
      ranAt: run.ranAt ? new Date(run.ranAt) : null,
      status: run.status,
      verdict: run.verdict,
      verification: run.verification,
      reason: run.reason,
      findingsCount: run.findingsCount,
      blockers: run.blockers,
      critical: run.critical,
      warning: run.warning,
      suggestion: run.suggestion,
      costUsd: run.costUsd,
      durationMs: run.durationMs,
      tokensIn: run.tokensIn,
      tokensOut: run.tokensOut,
      provider: run.provider,
      model: run.model,
      agentVersion: run.agentVersion,
      runnerVersion: run.runnerVersion,
      runnerDigest: run.runnerDigest,
      skillVersions: run.skillVersions,
      githubUrl: run.githubUrl,
      source: run.source,
      ingestedAt: new Date(),
    };
    await this.db
      .insert(t.ciRuns)
      .values({ workspaceId: ws, githubRunId: run.githubRunId, ...values })
      .onConflictDoUpdate({ target: [t.ciRuns.workspaceId, t.ciRuns.githubRunId], set: values });
  }

  /**
   * @param ws Workspace id.
   * @param githubRunId GitHub run id whose entry is removed.
   */
  async removeRun(ws: string, githubRunId: number): Promise<void> {
    await this.db.delete(t.ciRuns).where(and(eq(t.ciRuns.workspaceId, ws), eq(t.ciRuns.githubRunId, githubRunId)));
  }

  /**
   * Insert the `agent_runs` row of a verified CI run: source `ci`, status `done`, no pull
   * request, batch or multi-agent run (AC-91). A dedicated path because `createAgentRun` writes
   * source `local` and requires a pull request.
   *
   * @param ws Workspace id.
   * @param run Columns of the row.
   * @returns The new row id.
   */
  async insertCiAgentRun(ws: string, run: AgentRunWrite): Promise<string> {
    const [row] = await this.db
      .insert(t.agentRuns)
      .values({
        workspaceId: ws,
        agentId: run.agentId,
        prId: null,
        batchId: null,
        multiAgentRunId: null,
        ranAt: new Date(run.ranAt),
        provider: run.provider,
        model: run.model,
        durationMs: run.durationMs,
        tokensIn: run.tokensIn,
        tokensOut: run.tokensOut,
        status: 'done',
        source: 'ci',
        findingsCount: run.findingsCount,
        grounding: run.grounding,
        score: run.score,
        blockers: run.blockers,
        costUsd: run.costUsd,
      })
      .returning({ id: t.agentRuns.id });
    return row!.id;
  }

  /**
   * @param agentRunId The `agent_runs` row the trace belongs to.
   * @param trace The trace document (AC-92).
   */
  async saveCiTrace(agentRunId: string, trace: RunTrace): Promise<void> {
    await this.db
      .insert(t.runTraces)
      .values({ runId: agentRunId, trace })
      .onConflictDoUpdate({ target: t.runTraces.runId, set: { trace } });
  }

  /**
   * @param ws Workspace id.
   * @param agentRunId The `agent_runs` row to delete; its trace cascades.
   */
  async deleteAgentRun(ws: string, agentRunId: string): Promise<void> {
    await this.db.delete(t.agentRuns).where(and(eq(t.agentRuns.workspaceId, ws), eq(t.agentRuns.id, agentRunId)));
  }

  /**
   * Page of runs ordered by `ran_at` DESC NULLS LAST, then GitHub run id DESC, with a keyset
   * cursor. Fetches `limit + 1` rows to know whether a next page exists.
   *
   * @param ws Workspace id.
   * @param filter Agent, repo, display status, lower time bound, cursor and page size.
   * @returns The page and the cursor of the next one (null on the last page).
   */
  async listRuns(ws: string, filter: CiRunsFilter): Promise<{ items: CiRunRecord[]; next: RunsCursor | null }> {
    const conds: (SQL | undefined)[] = [eq(t.ciRuns.workspaceId, ws)];
    if (filter.agentId) conds.push(eq(t.ciRuns.agentId, filter.agentId));
    if (filter.repo) conds.push(eq(t.ciRuns.repo, filter.repo));
    if (filter.since) conds.push(gte(t.ciRuns.ranAt, new Date(filter.since)));
    if (filter.status) conds.push(statusCondition(filter.status));
    if (filter.cursor) conds.push(afterCursor(filter.cursor));
    const rows = await this.db
      .select()
      .from(t.ciRuns)
      .where(and(...conds))
      .orderBy(sql`${t.ciRuns.ranAt} DESC NULLS LAST`, desc(t.ciRuns.githubRunId))
      .limit(filter.limit + 1);
    const page = rows.slice(0, filter.limit).map(toCiRunRecord);
    const last = page[page.length - 1];
    const next = rows.length > filter.limit && last ? { ranAt: last.ranAt, githubRunId: last.githubRunId } : null;
    return { items: page, next };
  }

  /**
   * @param ws Workspace id.
   * @param installationIds Installation ids.
   * @returns The most recent run of each installation that has one.
   */
  async lastRunsOfInstallations(ws: string, installationIds: string[]): Promise<Map<string, CiRunRecord>> {
    const out = new Map<string, CiRunRecord>();
    if (installationIds.length === 0) return out;
    const rows = await this.db
      .selectDistinctOn([t.ciRuns.ciInstallationId])
      .from(t.ciRuns)
      .where(and(eq(t.ciRuns.workspaceId, ws), inArray(t.ciRuns.ciInstallationId, installationIds)))
      .orderBy(t.ciRuns.ciInstallationId, sql`${t.ciRuns.ranAt} DESC NULLS LAST`, desc(t.ciRuns.githubRunId));
    for (const row of rows) {
      if (row.ciInstallationId) out.set(row.ciInstallationId, toCiRunRecord(row));
    }
    return out;
  }

  /**
   * @param ws Workspace id.
   * @returns True when the workspace has at least one CI run (AC-161).
   */
  async hasRuns(ws: string): Promise<boolean> {
    const rows = await this.db.select({ id: t.ciRuns.id }).from(t.ciRuns).where(eq(t.ciRuns.workspaceId, ws)).limit(1);
    return rows.length > 0;
  }

  /**
   * @param ws Workspace id.
   * @returns True when the workspace has at least one CI installation.
   */
  async hasInstallations(ws: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.ciInstallations.id })
      .from(t.ciInstallations)
      .where(eq(t.ciInstallations.workspaceId, ws))
      .limit(1);
    return rows.length > 0;
  }
}

/**
 * Condition of the display-status table: Unverified, Running, Failed, Completed.
 *
 * @param status Display status filter.
 * @returns The SQL condition over `ci_runs`.
 */
function statusCondition(status: NonNullable<CiRunsFilter['status']>): SQL | undefined {
  if (status === 'unverified') return eq(t.ciRuns.verification, 'unverified');
  if (status === 'completed') {
    return and(eq(t.ciRuns.verification, 'verified'), inArray(t.ciRuns.status, ['succeeded', 'no_findings']));
  }
  const notUnverified = or(isNull(t.ciRuns.verification), ne(t.ciRuns.verification, 'unverified'));
  return and(notUnverified, eq(t.ciRuns.status, status));
}

/**
 * Keyset condition for rows strictly after the cursor in `ran_at DESC NULLS LAST, id DESC` order.
 *
 * @param cursor The last row of the previous page.
 * @returns The SQL condition.
 */
function afterCursor(cursor: RunsCursor): SQL | undefined {
  if (cursor.ranAt === null) {
    return and(isNull(t.ciRuns.ranAt), lt(t.ciRuns.githubRunId, cursor.githubRunId));
  }
  const at = new Date(cursor.ranAt);
  return or(
    lt(t.ciRuns.ranAt, at),
    and(eq(t.ciRuns.ranAt, at), lt(t.ciRuns.githubRunId, cursor.githubRunId)),
    isNull(t.ciRuns.ranAt),
  );
}
