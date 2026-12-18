import { and, asc, desc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { attributionFor, findingRowToDto } from '../helpers.js';
import type { RunAttribution } from '../helpers.js';
import type {
  AgentModel,
  MultiAgentRunHead,
  MultiAgentRunReader,
  RecentRunsReader,
  StoredColumn,
  StoredColumnTotals,
} from '../application/multi-agent-ports.js';
import type { EstimateRun } from '../domain/run-estimates.js';

/**
 * Drizzle reads behind the multi-agent use cases (SPEC-06 AC-29 to AC-51). Every query filters
 * by `workspace_id`; rows are mapped to port shapes here and never leave the class.
 */
export class MultiAgentRunsRepository implements MultiAgentRunReader, RecentRunsReader {
  constructor(private readonly db: Db) {}

  async getRun(
    workspaceId: string,
    id: string,
  ): Promise<{ head: MultiAgentRunHead; columns: StoredColumn[] } | undefined> {
    const head = await this.headOf(workspaceId, id);
    if (!head) return undefined;

    const runs = await this.db
      .select({ run: t.agentRuns, agentName: t.agents.name })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
      .where(this.localRunsOf(workspaceId, id))
      .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id));
    const runIds = runs.map((r) => r.run.id);

    const reviews =
      runIds.length === 0
        ? []
        : await this.db
            .select()
            .from(t.reviews)
            .where(and(eq(t.reviews.workspaceId, workspaceId), inArray(t.reviews.runId, runIds)))
            .orderBy(desc(t.reviews.createdAt), desc(t.reviews.id));
    const reviewByRun = new Map<string, (typeof reviews)[number]>();
    for (const review of reviews) {
      if (review.runId && !reviewByRun.has(review.runId)) reviewByRun.set(review.runId, review);
    }

    const reviewIds = [...reviewByRun.values()].map((r) => r.id);
    const findingRows =
      reviewIds.length === 0
        ? []
        : await this.db
            .select()
            .from(t.findings)
            .where(inArray(t.findings.reviewId, reviewIds))
            .orderBy(asc(t.findings.file), asc(t.findings.startLine), asc(t.findings.id));

    const columns = runs.map(({ run, agentName }): StoredColumn => {
      const review = reviewByRun.get(run.id);
      const attribution: RunAttribution = {
        agent_id: run.agentId,
        agent_name: agentName ?? null,
        run_id: run.id,
        multi_agent_run_id: run.multiAgentRunId,
        source: run.source,
      };
      const resolved = review ? attributionFor(review, attribution, null) : null;
      return {
        run_id: run.id,
        agent_id: run.agentId,
        agent_name: agentName ?? null,
        provider: run.provider,
        model: run.model,
        dbStatus: run.status,
        error: run.error,
        verdict: review?.verdict ?? null,
        summary: review?.summary ?? null,
        grounding: run.grounding,
        review_id: review?.id ?? null,
        score: run.score,
        duration_ms: run.durationMs,
        tokens_in: run.tokensIn,
        tokens_out: run.tokensOut,
        cost_usd: run.costUsd,
        findings:
          review && resolved
            ? findingRows
                .filter((f) => f.reviewId === review.id)
                .map((f) => findingRowToDto(f, undefined, resolved))
            : [],
      };
    });
    return { head, columns };
  }

  async listForPull(
    workspaceId: string,
    prId: string,
  ): Promise<{ head: MultiAgentRunHead; columns: StoredColumnTotals[] }[]> {
    const heads = await this.db
      .select(this.headColumns)
      .from(t.multiAgentRuns)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
      .where(
        and(
          eq(t.multiAgentRuns.workspaceId, workspaceId),
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.multiAgentRuns.prId, prId),
        ),
      )
      .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id));
    if (heads.length === 0) return [];

    const runs = await this.db
      .select({
        multiAgentRunId: t.agentRuns.multiAgentRunId,
        runId: t.agentRuns.id,
        status: t.agentRuns.status,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
        costUsd: t.agentRuns.costUsd,
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.source, 'local'),
          inArray(
            t.agentRuns.multiAgentRunId,
            heads.map((h) => h.id),
          ),
        ),
      )
      .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id));

    return heads.map((h) => ({
      head: toHead(h),
      columns: runs
        .filter((r) => r.multiAgentRunId === h.id)
        .map((r) => ({
          run_id: r.runId,
          dbStatus: r.status,
          tokens_in: r.tokensIn,
          tokens_out: r.tokensOut,
          cost_usd: r.costUsd,
        })),
    }));
  }

  async pullExists(workspaceId: string, prId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    return row !== undefined;
  }

  async runningRunIds(workspaceId: string, id: string): Promise<string[] | undefined> {
    const head = await this.headOf(workspaceId, id);
    if (!head) return undefined;
    const rows = await this.db
      .select({ id: t.agentRuns.id })
      .from(t.agentRuns)
      .where(and(this.localRunsOf(workspaceId, id), eq(t.agentRuns.status, 'running')))
      .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id));
    return rows.map((r) => r.id);
  }

  async agentsWithModel(workspaceId: string): Promise<AgentModel[]> {
    const rows = await this.db
      .select({ id: t.agents.id, model: t.agents.model })
      .from(t.agents)
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(asc(t.agents.createdAt), asc(t.agents.id));
    return rows.map((r) => ({ agentId: r.id, model: r.model }));
  }

  async lastDoneLocalRuns(
    workspaceId: string,
    pairs: readonly AgentModel[],
    limit: number,
  ): Promise<Map<string, EstimateRun[]>> {
    const result = new Map<string, EstimateRun[]>();
    if (pairs.length === 0) return result;
    const ranked = this.db
      .select({
        agentId: t.agentRuns.agentId,
        durationMs: t.agentRuns.durationMs,
        costUsd: t.agentRuns.costUsd,
        rn: sql<number>`row_number() over (partition by ${t.agentRuns.agentId} order by ${t.agentRuns.ranAt} desc, ${t.agentRuns.id} desc)`.as(
          'rn',
        ),
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.status, 'done'),
          eq(t.agentRuns.source, 'local'),
          or(...pairs.map((p) => and(eq(t.agentRuns.agentId, p.agentId), eq(t.agentRuns.model, p.model)))),
        ),
      )
      .as('ranked');
    const rows = await this.db.select().from(ranked).where(lte(ranked.rn, limit));
    for (const r of rows) {
      if (!r.agentId) continue;
      const list = result.get(r.agentId) ?? [];
      list.push({ duration_ms: r.durationMs, cost_usd: r.costUsd });
      result.set(r.agentId, list);
    }
    return result;
  }

  /** Columns selected for a head: the run row joined with its PR. */
  private readonly headColumns = {
    id: t.multiAgentRuns.id,
    prId: t.multiAgentRuns.prId,
    repoId: t.pullRequests.repoId,
    prNumber: t.pullRequests.number,
    prTitle: t.pullRequests.title,
    ranAt: t.multiAgentRuns.ranAt,
    completedAt: t.multiAgentRuns.completedAt,
    retryOfId: t.multiAgentRuns.retryOfId,
  };

  /**
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The head, or undefined when absent in the workspace.
   */
  private async headOf(workspaceId: string, id: string): Promise<MultiAgentRunHead | undefined> {
    const [row] = await this.db
      .select(this.headColumns)
      .from(t.multiAgentRuns)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
      .where(
        and(
          eq(t.multiAgentRuns.id, id),
          eq(t.multiAgentRuns.workspaceId, workspaceId),
          eq(t.pullRequests.workspaceId, workspaceId),
        ),
      );
    return row ? toHead(row) : undefined;
  }

  /**
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The condition selecting the local runs of a multi-agent run (AC-40).
   */
  private localRunsOf(workspaceId: string, id: string) {
    return and(
      eq(t.agentRuns.workspaceId, workspaceId),
      eq(t.agentRuns.multiAgentRunId, id),
      eq(t.agentRuns.source, 'local'),
    );
  }
}

/**
 * @param row A joined head row.
 * @returns The port shape.
 */
function toHead(row: {
  id: string;
  prId: string;
  repoId: string;
  prNumber: number;
  prTitle: string;
  ranAt: Date;
  completedAt: Date | null;
  retryOfId: string | null;
}): MultiAgentRunHead {
  return { ...row };
}
