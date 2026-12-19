import type {
  CiExport,
  CiExportInput,
  CiExportPreview,
  CiInstallation,
  CiRepoCheck,
  CiRepoInfo,
  CiWorkflowViolation,
} from '@devdigest/shared';
import { ConflictError, ExternalServiceError, NotFoundError, ValidationError } from '../../../platform/errors.js';
import {
  CI_BRANCH,
  CI_CHECK_NAME,
  CI_OPENROUTER_SECRET,
  CI_PR_TITLE,
  CI_WORKFLOW_MAX_CHARS,
  CI_WORKFLOW_TEMPLATE_VERSION,
} from '../constants.js';
import { buildExportFiles, toExportedVersion, toPreviewFile } from '../domain/bundle.js';
import type { ExportBundle, ExportOptions } from '../domain/bundle.js';
import { hasDotSegment } from '../domain/repo-name.js';
import { checkWorkflow } from '../domain/workflow-check.js';
import type {
  CiAgentConfig,
  CiAgentDirectory,
  CiGitHub,
  CiGitHubFactory,
  CiRunnerBundleReader,
  CiSkillSource,
  CiStore,
  CiUnitOfWork,
  CiZipWriter,
  InstallationRecord,
  RunnerBundle,
} from './ports.js';

/**
 * Export use cases of the CI module (application ring): repository check, preview, install and zip.
 */

/** Narrow dependencies of {@link CiExportService}. */
export interface CiExportServiceDeps {
  store: CiStore;
  uow: CiUnitOfWork;
  agents: CiAgentDirectory;
  skills: CiSkillSource;
  runner: CiRunnerBundleReader;
  github: CiGitHubFactory;
  zip: CiZipWriter;
  now: () => Date;
}

/** A zip download. */
export interface CiZipDownload {
  fileName: string;
  bytes: Uint8Array;
}

/** An agent plus its built bundle and the safety violations of its workflow. */
interface PreparedExport {
  bundle: ExportBundle;
  violations: CiWorkflowViolation[];
  workflowText: string;
}

/**
 * Maps a stored installation to the API contract.
 *
 * @param r The stored installation.
 * @returns The contract shape.
 */
function toInstallation(r: InstallationRecord): CiInstallation {
  return {
    id: r.id,
    agent_id: r.agentId,
    repo: r.repo,
    github_repo_id: r.githubRepoId,
    target_type: r.targetType,
    base_branch: r.baseBranch,
    branch: r.branch,
    pr_number: r.prNumber,
    pr_url: r.prUrl,
    status: r.status,
    post_as: r.postAs,
    triggers: r.triggers,
    agent_version: r.agentVersion,
    workflow_version: r.workflowVersion,
    openrouter_secret: r.openrouterSecret,
    installed_at: r.installedAt,
    updated_at: r.updatedAt,
    last_refreshed_at: r.lastRefreshedAt,
  };
}

/** Use cases that prepare and install a CI export. */
export class CiExportService {
  /** Keys `workspace:repo` of installs in flight (AC-142). */
  private readonly installing = new Set<string>();

  /** @param deps Narrow ports and the clock. */
  constructor(private readonly deps: CiExportServiceDeps) {}

  /**
   * Checks a repository before export (AC-10 to AC-15, AC-34).
   *
   * @param ws Workspace id.
   * @param input Repository and agent id.
   * @returns The repository, mode, block reason and secret status.
   */
  async repoCheck(ws: string, input: { repo: string; agent_id: string }): Promise<CiRepoCheck> {
    await this.agentOrThrow(ws, input.agent_id);
    this.assertSafeRepo(input.repo);
    const github = await this.deps.github();
    const repo = await github.getRepo(input.repo);
    const existing = await this.deps.store.installationByRepoId(ws, repo.github_repo_id);
    const openrouterSecret = await github.secretStatus(repo.full_name, CI_OPENROUTER_SECRET);
    if (existing && existing.agentId === input.agent_id) {
      return { repo, mode: 'update', blocked_reason: null, installed_agent: null, openrouter_secret: openrouterSecret };
    }
    if (existing) {
      const names = await this.deps.agents.namesOf(ws, [existing.agentId]);
      return {
        repo,
        mode: 'blocked',
        blocked_reason: 'other_agent_installed',
        installed_agent: { agent_id: existing.agentId, agent_name: names.get(existing.agentId) ?? existing.agentId },
        openrouter_secret: openrouterSecret,
      };
    }
    if (!repo.can_push) {
      return { repo, mode: 'blocked', blocked_reason: 'no_push', installed_agent: null, openrouter_secret: openrouterSecret };
    }
    return { repo, mode: 'install', blocked_reason: null, installed_agent: null, openrouter_secret: openrouterSecret };
  }

  /**
   * Builds the export preview (AC-17, AC-21, AC-24, AC-138, AC-139, D13, D15).
   *
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param input Export options and an optional edited workflow.
   * @returns The preview with files and workflow violations.
   */
  async preview(ws: string, agentId: string, input: CiExportInput): Promise<CiExportPreview> {
    const agent = await this.exportableAgent(ws, agentId, input);
    const github = await this.deps.github();
    const repo = await github.getRepo(input.repo);
    const existing = await this.deps.store.installationByRepoId(ws, repo.github_repo_id);
    if (existing && existing.agentId !== agentId) await this.throwOtherAgent(ws, existing);
    const runner = await this.deps.runner.read();
    const prepared = await this.prepare(ws, agent, runner, input);
    const openrouterSecret = await github.secretStatus(repo.full_name, CI_OPENROUTER_SECRET);
    return {
      repo,
      mode: existing ? 'update' : 'install',
      base_branch: repo.default_branch,
      branch: CI_BRANCH,
      check_name: CI_CHECK_NAME,
      workflow_version: CI_WORKFLOW_TEMPLATE_VERSION,
      generated_workflow: prepared.bundle.generatedWorkflow,
      files: prepared.bundle.files.map(toPreviewFile),
      runner: { available: runner.available, digest: prepared.bundle.runnerDigest },
      violations: prepared.violations,
      openrouter_secret: openrouterSecret,
    };
  }

  /**
   * Installs the export: one commit to `devdigest/ci`, a pull request, then the database
   * (AC-42 to AC-48, AC-140 to AC-144, AC-155).
   *
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param input Export options and an optional edited workflow.
   * @returns The installation, files and pull request URL.
   */
  async install(ws: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const agent = await this.exportableAgent(ws, agentId, input);
    const key = `${ws}:${input.repo.toLowerCase()}`;
    if (this.installing.has(key)) {
      throw new ConflictError('An install for this repository is already running', { reason: 'install_in_progress' });
    }
    this.installing.add(key);
    try {
      return await this.runInstall(ws, agent, input);
    } finally {
      this.installing.delete(key);
    }
  }

  /**
   * Builds the zip download. It never touches GitHub or the store (AC-51, AC-52).
   *
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param input Export options and an optional edited workflow.
   * @returns The file name and zip bytes.
   */
  async zip(ws: string, agentId: string, input: CiExportInput): Promise<CiZipDownload> {
    const agent = await this.exportableAgent(ws, agentId, input);
    const runner = await this.availableRunner();
    const prepared = await this.prepare(ws, agent, runner, input);
    this.assertNoViolations(prepared.violations);
    const bytes = this.deps.zip.write(prepared.bundle.files.map((f) => ({ path: f.path, bytes: f.bytes })));
    return { fileName: `devdigest-ci-${prepared.bundle.agentSlug}.zip`, bytes };
  }

  /**
   * The install steps after the lock is taken.
   *
   * @param ws Workspace id.
   * @param agent The exportable agent.
   * @param input Export options.
   * @returns The install result.
   */
  private async runInstall(ws: string, agent: CiAgentConfig, input: CiExportInput): Promise<CiExport> {
    const runner = await this.availableRunner();
    const github = await this.deps.github();
    const repo = await github.getRepo(input.repo);
    const existing = await this.deps.store.installationByRepoId(ws, repo.github_repo_id);
    if (existing && existing.agentId !== agent.id) await this.throwOtherAgent(ws, existing);
    const prepared = await this.prepare(ws, agent, runner, input);
    this.assertNoViolations(prepared.violations);
    const { bundle } = prepared;

    const head = await github.branchHead(repo.full_name, CI_BRANCH);
    const parentSha = head ?? (await github.branchHead(repo.full_name, repo.default_branch));
    if (parentSha === null) {
      throw new ExternalServiceError('The default branch of the repository was not found', { reason: 'unavailable' });
    }
    const deletePaths = await this.pathsToDelete(github, repo, existing, bundle.manifestPath, parentSha);
    const files = bundle.files.map((f) => ({ path: f.path, bytes: f.bytes }));
    const commit = await github.commitToBranch(repo.full_name, {
      branch: CI_BRANCH,
      parentSha,
      createBranch: head === null,
      message: `Add DevDigest CI review for ${bundle.agentSlug}`,
      files,
      deletePaths,
    });
    for (const f of bundle.files) {
      if (commit.blobShas[f.path] !== f.blobSha) {
        throw new ExternalServiceError(`GitHub stored ${f.path} with unexpected contents`, { reason: 'unavailable' });
      }
    }
    const pull =
      (await github.findOpenPull(repo.full_name, CI_BRANCH)) ??
      (await github.openPull(repo.full_name, {
        head: CI_BRANCH,
        base: repo.default_branch,
        title: CI_PR_TITLE,
        body: this.pullBody(agent, bundle),
      }));

    const options: ExportOptions = { postAs: input.post_as, triggers: input.triggers };
    const now = this.deps.now().toISOString();
    const exportedVersion = toExportedVersion(bundle, { exportedAt: now, agentVersion: agent.version, options });
    const saved = await this.deps.uow.run((store) =>
      store.saveInstall(ws, {
        agentId: agent.id,
        repo: repo.full_name,
        githubRepoId: repo.github_repo_id,
        baseBranch: repo.default_branch,
        prNumber: pull.number,
        prUrl: pull.url,
        postAs: input.post_as,
        triggers: [...input.triggers],
        agentVersion: agent.version,
        workflowVersion: CI_WORKFLOW_TEMPLATE_VERSION,
        exportedVersion,
        now,
      }),
    );
    return { installation: toInstallation(saved), files: bundle.files.map(toPreviewFile), pr_url: pull.url };
  }

  /**
   * Lists the old manifest to delete after an agent rename (AC-155).
   *
   * @param github GitHub gateway.
   * @param repo Repository info.
   * @param existing The installation of this agent, if any.
   * @param manifestPath The new manifest path.
   * @param parentSha The commit the new one is built on.
   * @returns Paths to delete.
   */
  private async pathsToDelete(
    github: CiGitHub,
    repo: CiRepoInfo,
    existing: InstallationRecord | undefined,
    manifestPath: string,
    parentSha: string,
  ): Promise<string[]> {
    const last = existing?.exportedVersions[existing.exportedVersions.length - 1];
    if (!last || last.manifest_path === manifestPath) return [];
    return (await github.fileExists(repo.full_name, last.manifest_path, parentSha)) ? [last.manifest_path] : [];
  }

  /**
   * Builds the files and checks the workflow.
   *
   * @param ws Workspace id.
   * @param agent The agent.
   * @param runner The runner bundle.
   * @param input Export options.
   * @returns The bundle, violations and the final workflow text.
   */
  private async prepare(
    ws: string,
    agent: CiAgentConfig,
    runner: RunnerBundle,
    input: CiExportInput,
  ): Promise<PreparedExport> {
    if (input.workflow !== undefined && input.workflow.length > CI_WORKFLOW_MAX_CHARS) {
      throw new ValidationError(`The workflow is over ${CI_WORKFLOW_MAX_CHARS} characters`, {
        reason: 'workflow_too_long',
      });
    }
    const skills = await this.deps.skills.forAgent(ws, agent.id);
    const bundle = buildExportFiles({
      agent,
      skills,
      runner,
      options: { postAs: input.post_as, triggers: input.triggers },
      ...(input.workflow !== undefined ? { workflowOverride: input.workflow } : {}),
    });
    const workflowText = input.workflow ?? bundle.generatedWorkflow;
    return { bundle, workflowText, violations: checkWorkflow(workflowText, input.post_as) };
  }

  /**
   * @param violations Workflow violations.
   * @throws ValidationError with `details.violations` when there are any (AC-140).
   */
  private assertNoViolations(violations: CiWorkflowViolation[]): void {
    if (violations.length > 0) {
      throw new ValidationError('The workflow breaks safety rules', { reason: 'workflow_violations', violations });
    }
  }

  /**
   * @returns The runner bundle.
   * @throws ValidationError `runner_bundle_missing` when it is not built (AC-143).
   */
  private async availableRunner(): Promise<RunnerBundle> {
    const runner = await this.deps.runner.read();
    if (!runner.available) {
      throw new ValidationError('Runner not built', { reason: 'runner_bundle_missing' });
    }
    return runner;
  }

  /**
   * @param ws Workspace id.
   * @param existing The installation of another agent.
   * @throws ConflictError `other_agent_installed` (AC-141).
   */
  private async throwOtherAgent(ws: string, existing: InstallationRecord): Promise<never> {
    const names = await this.deps.agents.namesOf(ws, [existing.agentId]);
    throw new ConflictError('Another agent is installed in this repository', {
      reason: 'other_agent_installed',
      agent_id: existing.agentId,
      agent_name: names.get(existing.agentId) ?? existing.agentId,
    });
  }

  /**
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @returns The agent.
   * @throws NotFoundError when the agent is not in the workspace (AC-135).
   */
  private async agentOrThrow(ws: string, agentId: string): Promise<CiAgentConfig> {
    const agent = await this.deps.agents.get(ws, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /**
   * Loads the agent and applies AC-138 then AC-139.
   *
   * @param ws Workspace id.
   * @param agentId Agent id.
   * @param input Export input.
   * @returns The exportable agent.
   */
  private async exportableAgent(ws: string, agentId: string, input: CiExportInput): Promise<CiAgentConfig> {
    const agent = await this.agentOrThrow(ws, agentId);
    if (!agent.enabled) throw new ValidationError('The agent is disabled', { reason: 'agent_disabled' });
    if (agent.provider !== 'openrouter') {
      throw new ValidationError('Only OpenRouter agents can be exported', { reason: 'provider_not_supported' });
    }
    if (input.target !== 'gha') {
      throw new ValidationError('Only GitHub Actions is supported', { reason: 'target_not_supported' });
    }
    this.assertSafeRepo(input.repo);
    return agent;
  }

  /**
   * Rejects an `owner/name` with a `.` or `..` segment before it reaches GitHub (the shared contract allows it).
   *
   * @param repo The `owner/name` text.
   */
  private assertSafeRepo(repo: string): void {
    if (hasDotSegment(repo)) {
      throw new ValidationError('The repository name must not contain . or .. segments', { reason: 'repo_invalid' });
    }
  }

  /**
   * @param agent The agent.
   * @param bundle The built export.
   * @returns The pull request body.
   */
  private pullBody(agent: CiAgentConfig, bundle: ExportBundle): string {
    return [
      `Adds the DevDigest review agent "${agent.name}" as a GitHub Actions check (${CI_CHECK_NAME}).`,
      '',
      `Files: ${bundle.files.length}. Workflow template version ${CI_WORKFLOW_TEMPLATE_VERSION}.`,
      `Add the repository secret ${CI_OPENROUTER_SECRET} before the first run.`,
    ].join('\n');
  }
}
