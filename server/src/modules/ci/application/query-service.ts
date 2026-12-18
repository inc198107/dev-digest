import type {
  AgentCiState,
  CiInstallation,
  CiInstallationView,
  CiRun,
  CiRunsPage,
  CiRunsQuery,
} from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../../platform/errors.js';
import { CI_WORKFLOW_TEMPLATE_VERSION } from '../constants.js';
import { buildExportFiles, toExportedVersion } from '../domain/bundle.js';
import { isUpToDate } from '../domain/freshness.js';
import { decodeCursor, encodeCursor, rangeStart } from '../domain/runs-query.js';
import type { CiRunRecord, CiRunsFilter, InstallationRecord } from '../domain/types.js';
import type { CiAgentDirectory, CiRunnerBundleReader, CiSkillSource, CiStore } from './ports.js';

/**
 * Read use cases of the CI module (application ring): the CI state of an agent and the CI runs
 * list. They never call GitHub; everything comes from the store.
 */

/** Dependencies of {@link CiQueryService}. */
export interface CiQueryServiceDeps {
  store: CiStore;
  agents: CiAgentDirectory;
  skills: CiSkillSource;
  runner: CiRunnerBundleReader;
  now: () => Date;
}

/**
 * Maps a stored installation to the contract shape.
 *
 * @param record The stored installation.
 * @returns The `CiInstallation` contract object.
 */
function toInstallation(record: InstallationRecord): CiInstallation {
  return {
    id: record.id,
    agent_id: record.agentId,
    repo: record.repo,
    github_repo_id: record.githubRepoId,
    target_type: record.targetType,
    base_branch: record.baseBranch,
    branch: record.branch,
    pr_number: record.prNumber,
    pr_url: record.prUrl,
    status: record.status,
    post_as: record.postAs,
    triggers: record.triggers,
    agent_version: record.agentVersion,
    workflow_version: record.workflowVersion,
    openrouter_secret: record.openrouterSecret,
    installed_at: record.installedAt,
    updated_at: record.updatedAt,
    last_refreshed_at: record.lastRefreshedAt,
  };
}

/**
 * Maps a stored CI run to the contract shape.
 *
 * @param record The stored run.
 * @param agentName The display name of the agent, if known.
 * @returns The `CiRun` contract object; `duration_s` is `duration_ms / 1000`.
 */
function toCiRun(record: CiRunRecord, agentName: string | null): CiRun {
  return {
    id: record.id,
    ci_installation_id: record.ciInstallationId,
    agent_id: record.agentId,
    agent_run_id: record.agentRunId,
    agent: agentName,
    agent_version: record.agentVersion,
    repo: record.repo,
    github_repo_id: record.githubRepoId,
    pr_number: record.prNumber,
    pr_title: record.prTitle,
    head_sha: record.headSha,
    github_run_id: record.githubRunId,
    run_attempt: record.runAttempt,
    github_url: record.githubUrl,
    ran_at: record.ranAt,
    status: record.status,
    verdict: record.verdict,
    verification: record.verification,
    reason: record.reason,
    findings_count: record.findingsCount,
    critical: record.critical,
    warning: record.warning,
    suggestion: record.suggestion,
    blockers: record.blockers,
    cost_usd: record.costUsd,
    duration_s: record.durationMs === null ? null : record.durationMs / 1000,
    tokens_in: record.tokensIn,
    tokens_out: record.tokensOut,
    provider: record.provider,
    model: record.model,
    runner_version: record.runnerVersion,
    runner_digest: record.runnerDigest,
    skill_versions: record.skillVersions,
    source: record.source,
  };
}

/** Reads the CI state of an agent and lists CI runs. */
export class CiQueryService {
  constructor(private readonly deps: CiQueryServiceDeps) {}

  /**
   * CI state of one agent for the CI tab (AC-4, AC-5, AC-124, AC-127, AC-129, AC-130, AC-132).
   *
   * @param workspaceId The workspace.
   * @param agentId The agent id.
   * @returns The agent CI state with installations, freshness and last runs.
   * @throws NotFoundError when the agent is not in the workspace (AC-135).
   */
  async agentState(workspaceId: string, agentId: string): Promise<AgentCiState> {
    const { store, agents, skills, runner, now } = this.deps;
    const agent = await agents.get(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');

    const notExportableReason = !agent.enabled
      ? ('agent_disabled' as const)
      : agent.provider !== 'openrouter'
        ? ('provider_not_supported' as const)
        : null;

    const bundle = await runner.read();
    const installations = await store.installationsOfAgent(workspaceId, agentId);
    const lastRuns = await store.lastRunsOfInstallations(
      workspaceId,
      installations.map((i) => i.id),
    );
    const agentSkills = bundle.available && installations.length > 0 ? await skills.forAgent(workspaceId, agentId) : [];

    const views: CiInstallationView[] = installations.map((installation) => {
      const latest = installation.exportedVersions[installation.exportedVersions.length - 1];
      let upToDate: boolean | null = null;
      if (bundle.available) {
        if (!latest) {
          upToDate = false;
        } else {
          const options = { postAs: latest.post_as, triggers: latest.triggers };
          const current = toExportedVersion(
            buildExportFiles({ agent, skills: agentSkills, runner: bundle, options }),
            { exportedAt: now().toISOString(), agentVersion: agent.version, options },
          );
          upToDate = isUpToDate(latest, current);
        }
      }
      const last = lastRuns.get(installation.id);
      return {
        ...toInstallation(installation),
        up_to_date: upToDate,
        last_run: last ? toCiRun(last, agent.name) : null,
      };
    });

    return {
      agent_id: agent.id,
      agent_version: agent.version,
      workflow_version: CI_WORKFLOW_TEMPLATE_VERSION,
      exportable: notExportableReason === null,
      not_exportable_reason: notExportableReason,
      runner_available: bundle.available,
      installations: views,
    };
  }

  /**
   * One page of CI runs (AC-104, AC-116, AC-160, AC-161, AC-109).
   *
   * @param workspaceId The workspace.
   * @param query The validated list query.
   * @returns The page with the next cursor and the workspace flags.
   * @throws NotFoundError when `agent_id` is not an agent of the workspace (D16).
   * @throws ValidationError when the cursor is malformed.
   */
  async runs(workspaceId: string, query: CiRunsQuery): Promise<CiRunsPage> {
    const { store, agents, now } = this.deps;
    if (query.agent_id !== undefined) {
      const agent = await agents.get(workspaceId, query.agent_id);
      if (!agent) throw new NotFoundError('Agent not found');
    }
    const decoded = decodeCursor(query.cursor);
    if (decoded.invalid) throw new ValidationError('Invalid cursor', { reason: 'invalid_cursor' });

    const filter: CiRunsFilter = {
      ...(query.agent_id !== undefined ? { agentId: query.agent_id } : {}),
      ...(query.repo !== undefined ? { repo: query.repo } : {}),
      ...(query.status !== undefined ? { status: query.status } : {}),
      since: rangeStart(now(), query.range),
      cursor: decoded.cursor,
      limit: query.limit,
    };
    const page = await store.listRuns(workspaceId, filter);
    const agentIds = [...new Set(page.items.flatMap((r) => (r.agentId ? [r.agentId] : [])))];
    const names = agentIds.length > 0 ? await agents.namesOf(workspaceId, agentIds) : new Map<string, string>();

    return {
      items: page.items.map((r) => toCiRun(r, (r.agentId ? names.get(r.agentId) : undefined) ?? r.agentName)),
      next_cursor: page.next ? encodeCursor(page.next) : null,
      workspace_has_runs: await store.hasRuns(workspaceId),
      workspace_has_installations: await store.hasInstallations(workspaceId),
    };
  }
}
