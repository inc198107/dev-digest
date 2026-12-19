import type { CiRefreshError, CiRefreshInput, CiRefreshResult } from '@devdigest/shared';
import { NotFoundError } from '../../../platform/errors.js';
import {
  CI_OPENROUTER_SECRET,
  CI_RESULT_ARTIFACT,
  CI_RESULT_FILE,
  CI_RESULT_MAX_BYTES,
  CI_RESULT_MAX_ZIP_ENTRIES,
  CI_RUNS_PER_REFRESH,
  CI_WORKFLOW_FILE,
  CI_WORKFLOW_PATH,
} from '../constants.js';
import { githubFailureOf } from '../domain/github-failure.js';
import {
  checkRunMetadata,
  decideOutcome,
  dirsToCheck,
  isFinalAttemptStored,
  parseResultFile,
  runPhase,
  type ResultInput,
  type RunOutcome,
} from '../domain/ingest.js';
import { nextInstallationStatus } from '../domain/installation-status.js';
import { agentRunWrite, ciRunWrite, ciTrace, type StoredOutcome } from '../domain/run-rows.js';
import type { InstallationRecord, WorkflowRunMeta } from '../domain/types.js';
import type {
  CiAgentDirectory,
  CiArtifactReader,
  CiGitHub,
  CiGitHubFactory,
  CiStore,
  CiUnitOfWork,
} from './ports.js';

/** Narrow dependencies of {@link CiRefreshService}. */
export interface CiRefreshServiceDeps {
  store: CiStore;
  uow: CiUnitOfWork;
  agents: CiAgentDirectory;
  github: CiGitHubFactory;
  artifacts: CiArtifactReader;
  now: () => Date;
}

/** Running totals of one refresh. */
interface Counters {
  ingested: number;
  unverified: number;
  failed: number;
  running: number;
}

/** Error code of a refresh error entry. */
type RefreshErrorCode = CiRefreshError['code'];

/**
 * Maps a GitHub failure reason to a refresh error code (AC-95, AC-96).
 *
 * @param reason The `details.reason` of the adapter error.
 * @returns The code reported for the repository.
 */
function errorCodeOf(reason: string): RefreshErrorCode {
  if (reason === 'rate_limited') return 'rate_limited';
  if (reason === 'not_found' || reason === 'repo_not_found') return 'not_found';
  if (reason === 'forbidden') return 'forbidden';
  return 'unavailable';
}

/**
 * Refresh use case (application ring): reads GitHub, decides each run with the pure ingest rules and
 * stores the outcome. GitHub calls happen before and after each transaction, never inside one.
 */
export class CiRefreshService {
  /** Tail of the per-workspace promise chain that serializes refreshes (AC-97). */
  private readonly chains = new Map<string, Promise<unknown>>();

  /** @param deps Store, unit of work, agents, GitHub factory, artifact reader and clock. */
  constructor(private readonly deps: CiRefreshServiceDeps) {}

  /**
   * Refreshes the CI state of a workspace, or of one agent. A second call for the same workspace
   * waits until the first one has finished (AC-97).
   *
   * @param workspaceId Workspace scope.
   * @param input Optional agent filter.
   * @returns Counters and per-repository errors (AC-99).
   * @throws NotFoundError when the agent is not in the workspace (AC-135); non-GitHub errors as they are.
   */
  refresh(workspaceId: string, input?: CiRefreshInput): Promise<CiRefreshResult> {
    const previous = this.chains.get(workspaceId) ?? Promise.resolve();
    const run = previous.then(() => this.doRefresh(workspaceId, input));
    const tail: Promise<unknown> = run.then(
      () => undefined,
      () => undefined,
    );
    this.chains.set(workspaceId, tail);
    void tail.then(() => {
      if (this.chains.get(workspaceId) === tail) this.chains.delete(workspaceId);
    });
    return run;
  }

  /**
   * Performs one refresh.
   *
   * @param workspaceId Workspace scope.
   * @param input Optional agent filter.
   * @returns The refresh result.
   */
  private async doRefresh(workspaceId: string, input?: CiRefreshInput): Promise<CiRefreshResult> {
    const agentId = input?.agent_id;
    if (agentId !== undefined && (await this.deps.agents.get(workspaceId, agentId)) === undefined) {
      throw new NotFoundError('Agent not found');
    }
    const github = await this.deps.github();
    const installations =
      agentId !== undefined
        ? await this.deps.store.installationsOfAgent(workspaceId, agentId)
        : await this.deps.store.installationsOfWorkspace(workspaceId);
    const names = await this.deps.agents.namesOf(workspaceId, [...new Set(installations.map((i) => i.agentId))]);

    const counters: Counters = { ingested: 0, unverified: 0, failed: 0, running: 0 };
    const errors: CiRefreshError[] = [];
    let checked = 0;
    for (const installation of installations) {
      checked += 1;
      try {
        await this.refreshInstallation(workspaceId, github, installation, names.get(installation.agentId) ?? null, counters);
      } catch (err) {
        const failure = githubFailureOf(err);
        if (failure === null) throw err;
        const code = errorCodeOf(failure.reason);
        errors.push({
          repo: installation.repo,
          code,
          message: failure.message,
          retry_at: code === 'rate_limited' ? failure.retryAt : null,
        });
        if (code === 'rate_limited') break;
      }
    }
    return {
      refreshed_at: this.deps.now().toISOString(),
      installations_checked: checked,
      ...counters,
      errors,
    };
  }

  /**
   * Refreshes one installation: status, secret, then its recent runs.
   *
   * @param ws Workspace scope.
   * @param github The GitHub gateway.
   * @param stored The installation as stored.
   * @param agentName Current name of the installation's agent.
   * @param counters Totals to update.
   */
  private async refreshInstallation(
    ws: string,
    github: CiGitHub,
    stored: InstallationRecord,
    agentName: string | null,
    counters: Counters,
  ): Promise<void> {
    const info = await github.getRepoById(stored.githubRepoId);
    const repo = info.full_name;
    const workflowOnDefault = await github.fileExists(repo, CI_WORKFLOW_PATH, info.default_branch);
    const prOpen = stored.prNumber !== null && (await github.pullState(repo, stored.prNumber)) === 'open';
    const status = nextInstallationStatus({ previous: stored.status, workflowOnDefault, prOpen });
    const openrouterSecret = await github.secretStatus(repo, CI_OPENROUTER_SECRET);
    await this.deps.store.saveRefreshState(ws, stored.id, {
      repo,
      status,
      openrouterSecret,
      lastRefreshedAt: this.deps.now().toISOString(),
    });

    const installation: InstallationRecord = { ...stored, repo, status };
    const runs = await github.listWorkflowRuns(repo, CI_WORKFLOW_FILE, {
      createdFrom: stored.installedAt,
      perPage: CI_RUNS_PER_REFRESH,
    });
    const attempts = await this.deps.store.storedAttempts(
      ws,
      runs.map((r) => r.id),
    );
    const blobCache = new Map<string, Map<string, string>>();
    for (const run of runs) {
      const attempt = attempts.get(run.id);
      if (isFinalAttemptStored(run, attempt)) continue;
      const result = await this.readResult(github, repo, run);
      const headShas = await this.headShasFor(github, installation, run, result, blobCache);
      const outcome = decideOutcome({
        run,
        ...(attempt ? { stored: attempt } : {}),
        installation,
        result,
        headShas,
      });
      await this.apply(ws, installation, agentName, run, outcome, counters);
    }
  }

  /**
   * Fetches and unpacks the result file of a completed run.
   *
   * @param github The GitHub gateway.
   * @param repo `owner/name`.
   * @param run The workflow run.
   * @returns What the pure rules need; `absent` for runs that are not completed.
   */
  private async readResult(github: CiGitHub, repo: string, run: WorkflowRunMeta): Promise<ResultInput> {
    if (runPhase(run) !== 'completed') return { kind: 'absent' };
    const fetched = await github.fetchResultArtifact(repo, run.id, {
      name: CI_RESULT_ARTIFACT,
      maxZipBytes: CI_RESULT_MAX_BYTES,
    });
    if (fetched.kind !== 'zip') return fetched;
    try {
      const entries = this.deps.artifacts.list(fetched.bytes, CI_RESULT_MAX_ZIP_ENTRIES);
      if (!entries.some((e) => e.name === CI_RESULT_FILE)) return { kind: 'unreadable' };
      return { kind: 'file', bytes: this.deps.artifacts.read(fetched.bytes, CI_RESULT_FILE, CI_RESULT_MAX_BYTES) };
    } catch {
      return { kind: 'unreadable' };
    }
  }

  /**
   * Reads blob shas at the head commit, only for a run whose result file and metadata are valid.
   *
   * @param github The GitHub gateway.
   * @param installation The installation with its exported versions.
   * @param run The workflow run.
   * @param result The unpacked result.
   * @param cache Blob shas by head sha, valid for this refresh.
   * @returns The map, or undefined when the comparison cannot be reached.
   */
  private async headShasFor(
    github: CiGitHub,
    installation: InstallationRecord,
    run: WorkflowRunMeta,
    result: ResultInput,
    cache: Map<string, Map<string, string>>,
  ): Promise<Map<string, string> | undefined> {
    if (result.kind !== 'file') return undefined;
    const parsed = parseResultFile(result.bytes);
    if (!parsed.ok || checkRunMetadata(run, parsed.artifact, installation) !== null) return undefined;
    const cached = cache.get(run.headSha);
    if (cached) return cached;
    const shas = await github.blobShasAt(installation.repo, run.headSha, dirsToCheck(installation.exportedVersions));
    cache.set(run.headSha, shas);
    return shas;
  }

  /**
   * Stores the outcome of one run in its own transaction (AC-90, AC-93, AC-94).
   *
   * @param ws Workspace scope.
   * @param installation The installation.
   * @param agentName Current agent name.
   * @param run The workflow run.
   * @param outcome The decided outcome.
   * @param counters Totals, updated after the transaction commits.
   */
  private async apply(
    ws: string,
    installation: InstallationRecord,
    agentName: string | null,
    run: WorkflowRunMeta,
    outcome: RunOutcome,
    counters: Counters,
  ): Promise<void> {
    if (outcome.kind === 'skip') return;
    if (outcome.kind === 'remove') {
      await this.deps.uow.run(async (store) => {
        await store.removeRun(ws, run.id);
        if (outcome.deleteAgentRunId) await store.deleteAgentRun(ws, outcome.deleteAgentRunId);
      });
      return;
    }
    const stored: StoredOutcome = outcome;
    await this.deps.uow.run(async (store) => {
      let agentRunId: string | null = outcome.kind === 'running' ? outcome.agentRunId : null;
      if (outcome.kind !== 'running' && outcome.deleteAgentRunId) {
        await store.deleteAgentRun(ws, outcome.deleteAgentRunId);
      }
      if (outcome.kind === 'verified') {
        agentRunId = await store.insertCiAgentRun(ws, agentRunWrite(outcome.artifact, installation, run));
        await store.saveCiTrace(
          agentRunId,
          ciTrace({ artifact: outcome.artifact, installation, run, version: outcome.version }),
        );
      }
      await store.replaceRun(
        ws,
        ciRunWrite({ run, installation, installationAgentName: agentName, outcome: stored, agentRunId }),
      );
    });
    if (outcome.kind === 'verified') counters.ingested += 1;
    else if (outcome.kind === 'unverified') counters.unverified += 1;
    else if (outcome.kind === 'failed') counters.failed += 1;
    else counters.running += 1;
  }
}
