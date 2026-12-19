import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { ReviewRecord, type Finding, type RunDetail, type RunSummary, type RunTrace } from '@devdigest/shared';

/**
 * A2 — review data-access. The ONLY layer touching the DB for the review
 * domain. Owns `reviews`, `findings`, and persists the
 * observability rows `agent_runs` + `run_traces` (one trace doc per run).
 * Workspace scoping is enforced via the PR (which carries workspace_id).
 *
 * The query implementations are colocated, split by aggregate, under
 * `./repository/` (review+findings, agent runs, pull/intent). This class
 * composes them so its public API stays identical.
 */

import type { FindingRow, PullRow } from '../../db/rows.js';
export type { FindingRow, PullRow };

export type ReviewRow = typeof t.reviews.$inferSelect;

import * as reviewRepo from './repository/review.repo.js';
import * as runRepo from './repository/run.repo.js';
import { attributionFor, reviewToDto, type RunAttribution } from './helpers.js';
import * as pullRepo from './repository/pull.repo.js';
import * as startRepo from './repository/start.repo.js';
import * as skillUsageRepo from './repository/skill-usage.repo.js';
import type { SkillFindingCategoryRow, SkillRunUsageResult } from './repository/skill-usage.repo.js';

export class ReviewRepository {
  constructor(private db: Db) {}

  // ---- PR lookup (workspace-scoped) --------------------------------------

  getPull(workspaceId: string, prId: string): Promise<PullRow | undefined> {
    return pullRepo.getPull(this.db, workspaceId, prId);
  }

  getRepo(repoId: string): Promise<typeof t.repos.$inferSelect | undefined> {
    return pullRepo.getRepo(this.db, repoId);
  }

  getPrFiles(prId: string): Promise<(typeof t.prFiles.$inferSelect)[]> {
    return pullRepo.getPrFiles(this.db, prId);
  }

  // ---- reviews + findings -------------------------------------------------

  insertReview(values: {
    workspaceId: string;
    prId: string;
    agentId: string | null;
    runId: string | null;
    kind: 'summary' | 'review';
    verdict: string | null;
    summary: string | null;
    score: number | null;
    model: string | null;
  }): Promise<ReviewRow> {
    return reviewRepo.insertReview(this.db, values);
  }

  insertFindings(reviewId: string, findings: Finding[]): Promise<FindingRow[]> {
    return reviewRepo.insertFindings(this.db, reviewId, findings);
  }

  /** Reviews for a PR (newest first), each with its findings. */
  reviewsForPull(prId: string): Promise<{ review: ReviewRow; findings: FindingRow[] }[]> {
    return reviewRepo.reviewsForPull(this.db, prId);
  }

  getReview(reviewId: string): Promise<ReviewRow | undefined> {
    return reviewRepo.getReview(this.db, reviewId);
  }

  /** In-flight runs for a PR (status='running') — the server-side source of
   *  truth for "which agents are running now". Joined with the agent name. */
  activeRunsForPull(
    workspaceId: string,
    prId: string,
  ): Promise<{ run_id: string; agent_id: string | null; agent_name: string | null; ran_at: string | null }[]> {
    return runRepo.activeRunsForPull(this.db, workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the PR run history. */
  listRunsForPull(workspaceId: string, prId: string): Promise<RunSummary[]> {
    return runRepo.listRunsForPull(this.db, workspaceId, prId);
  }

  /**
   * One run with its PR coordinates and the review it produced (workspace-scoped).
   * @param workspaceId Tenant scope.
   * @param runId The run id (agent_runs.id).
   * @returns The {@link RunDetail}, or null when the run does not exist in the workspace.
   */
  async getRunDetail(workspaceId: string, runId: string): Promise<RunDetail | null> {
    const base = await runRepo.getRunDetailBase(this.db, workspaceId, runId);
    if (!base) return null;
    const found = await reviewRepo.getReviewForRun(this.db, workspaceId, runId);
    const run = found ? (await runRepo.attributionByRunIds(this.db, workspaceId, [runId])).get(runId) : undefined;
    const dto = found
      ? reviewToDto(
          found.review,
          found.findings,
          base.agent_name,
          base.cost_usd,
          undefined,
          attributionFor(found.review, run, base.agent_name),
        )
      : null;
    const review: RunDetail['review'] = dto
      ? { ...dto, verdict: ReviewRecord.shape.verdict.catch(null).parse(dto.verdict) }
      : null;
    return { ...base, review };
  }

  /**
   * Attribution (agent, source, multi-agent run) per run id, workspace-scoped.
   * @param workspaceId Tenant scope.
   * @param runIds Runs to look up.
   * @returns run id → {@link RunAttribution}; unknown ids are absent.
   */
  attributionByRunIds(workspaceId: string, runIds: string[]): Promise<Map<string, RunAttribution>> {
    return runRepo.attributionByRunIds(this.db, workspaceId, runIds);
  }

  /** USD cost per run id (workspace-scoped) — joins reviews to their run's cost. */
  costByRunIds(workspaceId: string, runIds: string[]): Promise<Map<string, number | null>> {
    return runRepo.costByRunIds(this.db, workspaceId, runIds);
  }

  /** Delete one agent run (+ its trace via FK cascade). Workspace-scoped. */
  deleteAgentRun(workspaceId: string, runId: string): Promise<boolean> {
    return runRepo.deleteAgentRun(this.db, workspaceId, runId);
  }

  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns True when the run exists in the workspace.
   */
  runExistsInWorkspace(workspaceId: string, runId: string): Promise<boolean> {
    return runRepo.runExistsInWorkspace(this.db, workspaceId, runId);
  }

  /** Mark a still-running run of the workspace as cancelled (no-op if it already finished). */
  cancelRunIfRunning(workspaceId: string, runId: string): Promise<boolean> {
    return runRepo.cancelRunIfRunning(this.db, workspaceId, runId);
  }

  /** On boot: any run still 'running' is orphaned (its process died / restarted),
   *  so mark it failed. Prevents permanently stuck "running" runs in the UI. */
  reapStaleRunningRuns(): Promise<number> {
    return runRepo.reapStaleRunningRuns(this.db);
  }

  /** Delete a whole review (one agent's run) + its findings (cascade), scoped
   *  to the workspace. Returns false if not found in the workspace. */
  deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return reviewRepo.deleteReview(this.db, workspaceId, reviewId);
  }

  // ---- finding actions ----------------------------------------------------

  getFinding(findingId: string): Promise<FindingRow | undefined> {
    return reviewRepo.getFinding(this.db, findingId);
  }

  /** Resolve workspace_id + pr_id for a finding (via review → pr). */
  findingContext(
    findingId: string,
  ): Promise<{ finding: FindingRow; review: ReviewRow; pull: PullRow } | undefined> {
    return reviewRepo.findingContext(this.db, findingId);
  }

  setFindingAccepted(findingId: string, at: Date | null): Promise<FindingRow | undefined> {
    return reviewRepo.setFindingAccepted(this.db, findingId, at);
  }

  setFindingDismissed(findingId: string, at: Date | null): Promise<FindingRow | undefined> {
    return reviewRepo.setFindingDismissed(this.db, findingId, at);
  }

  // ---- observability: agent_runs + run_traces ----------------------------

  /** Create an agent_runs row in `running` state; returns its id (= the runId). */
  createAgentRun(values: {
    workspaceId: string;
    agentId: string | null;
    prId: string;
    provider: string | null;
    model: string | null;
    batchId: string | null;
  }): Promise<string> {
    return runRepo.createAgentRun(this.db, values);
  }

  completeAgentRun(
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
    return runRepo.completeAgentRun(this.db, runId, values);
  }

  /**
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns The run's id and PR, or undefined when it is absent in the workspace.
   */
  findMultiAgentRunRef(workspaceId: string, id: string): Promise<{ id: string; prId: string } | undefined> {
    return startRepo.findMultiAgentRunRef(this.db, workspaceId, id);
  }

  /**
   * @param workspaceId Tenant scope.
   * @param runId `agent_runs.id`.
   * @returns The run's `multi_agent_run_id`, or null.
   */
  multiAgentRunIdOf(workspaceId: string, runId: string): Promise<string | null> {
    return startRepo.multiAgentRunIdOf(this.db, workspaceId, runId);
  }

  /**
   * Stamps `multi_agent_runs.completed_at` once no run of it is still `running`.
   * @param workspaceId Tenant scope.
   * @param id `multi_agent_runs.id`.
   * @returns True when this call stamped it.
   */
  completeMultiAgentRunIfDone(workspaceId: string, id: string): Promise<boolean> {
    return startRepo.completeMultiAgentRunIfDone(this.db, workspaceId, id);
  }

  /** Record the head SHA a review ran against (PR-list freshness derivation). */
  markReviewed(prId: string, sha: string): Promise<void> {
    return pullRepo.markReviewed(this.db, prId, sha);
  }

  /** Persist the WHOLE run log as ONE document. PK = runId → agent_runs. */
  saveRunTrace(runId: string, trace: RunTrace): Promise<void> {
    return runRepo.saveRunTrace(this.db, runId, trace);
  }

  getRunTrace(runId: string): Promise<RunTrace | undefined> {
    return runRepo.getRunTrace(this.db, runId);
  }

  /**
   * How the workspace's finished runs of the window used the given skills (Skills Lab stats).
   * @param workspaceId Tenant scope.
   * @param skillIds Skills to count.
   * @param windowDays Days to look back.
   * @returns The run count and one entry per requested skill.
   */
  skillRunUsage(workspaceId: string, skillIds: string[], windowDays: number): Promise<SkillRunUsageResult> {
    return skillUsageRepo.skillRunUsage(this.db, workspaceId, skillIds, windowDays);
  }

  /**
   * @param workspaceId Tenant scope.
   * @param skillId Skill id.
   * @param windowDays Days to look back.
   * @returns Findings of the skill's runs in the window per category, most frequent first.
   */
  skillFindingsByCategory(workspaceId: string, skillId: string, windowDays: number): Promise<SkillFindingCategoryRow[]> {
    return skillUsageRepo.skillFindingsByCategory(this.db, workspaceId, skillId, windowDays);
  }
}
