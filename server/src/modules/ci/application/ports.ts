import type {
  CiInstallationStatus,
  CiRepoInfo,
  CiSecretStatus,
  RunTrace,
} from '@devdigest/shared';
import type {
  AgentRunWrite,
  CiAgentConfig,
  CiRunRecord,
  CiRunsFilter,
  CiRunWrite,
  CiSkillForExport,
  InstallationRecord,
  InstallWrite,
  ResultArtifactFetch,
  RunnerBundle,
  RunnerFile,
  RunsCursor,
  StoredAttempt,
  WorkflowRunMeta,
} from '../domain/types.js';

export type {
  AgentRunWrite,
  CiAgentConfig,
  CiRunRecord,
  CiRunsFilter,
  CiRunWrite,
  CiSkillForExport,
  InstallationRecord,
  InstallWrite,
  ResultArtifactFetch,
  RunnerBundle,
  RunnerFile,
  RunsCursor,
  StoredAttempt,
  WorkflowRunMeta,
};

/** Reads agents for export (application ring port). */
export interface CiAgentDirectory {
  /**
   * @param workspaceId Workspace scope.
   * @param agentId Agent id.
   * @returns The agent configuration, or undefined when it is not in the workspace.
   */
  get(workspaceId: string, agentId: string): Promise<CiAgentConfig | undefined>;
  /**
   * @param workspaceId Workspace scope.
   * @param agentIds Agent ids.
   * @returns Map of id to display name for the agents that still exist.
   */
  namesOf(workspaceId: string, agentIds: string[]): Promise<Map<string, string>>;
}

/** Skills of an agent. */
export interface CiSkillSource {
  /**
   * @param workspaceId Workspace scope.
   * @param agentId Agent id.
   * @returns Linked and enabled skills, in link order.
   */
  forAgent(workspaceId: string, agentId: string): Promise<CiSkillForExport[]>;
}

/** Reads the built runner. */
export interface CiRunnerBundleReader {
  /** @returns The runner files, or `available: false` when it is not built. */
  read(): Promise<RunnerBundle>;
}

/** Reads the result zip safely (structurally the FflateZipReader). */
export interface CiArtifactReader {
  /**
   * @param bytes Zip bytes.
   * @param maxEntries Most entries allowed.
   * @returns Entry names and sizes. Throws when the zip is unreadable or over the cap.
   */
  list(bytes: Uint8Array, maxEntries: number): { name: string; size: number }[];
  /**
   * @param bytes Zip bytes.
   * @param name Entry name.
   * @param maxBytes Largest unpacked size allowed.
   * @returns The entry bytes. Throws when missing or over the cap.
   */
  read(bytes: Uint8Array, name: string, maxBytes: number): Uint8Array;
}

/** Builds the zip download. */
export interface CiZipWriter {
  /**
   * @param files Files to pack.
   * @returns Zip bytes (deterministic).
   */
  write(files: { path: string; bytes: Uint8Array }[]): Uint8Array;
}

/**
 * Fail-fast GitHub gateway. Errors follow the GitHub failure dictionary: read them with
 * `githubFailureOf`; messages never contain tokens, headers or signed URLs.
 */
export interface CiGitHub {
  /**
   * @param repo `owner/name`.
   * @returns Repository info. Throws NotFoundError `repo_not_found` on 404 or no access.
   */
  getRepo(repo: string): Promise<CiRepoInfo>;
  /**
   * @param githubRepoId Numeric GitHub repository id.
   * @returns Repository info (follows renames). Same errors as `getRepo`.
   */
  getRepoById(githubRepoId: number): Promise<CiRepoInfo>;
  /**
   * @param repo `owner/name`.
   * @param secretName Repository Actions secret name.
   * @returns Whether the secret exists. A 403 or 404 gives `unknown`; never throws for them.
   */
  secretStatus(repo: string, secretName: string): Promise<CiSecretStatus>;
  /**
   * @param repo `owner/name`.
   * @param branch Branch name.
   * @returns Head commit SHA, or null when the branch does not exist.
   */
  branchHead(repo: string, branch: string): Promise<string | null>;
  /**
   * @param repo `owner/name`.
   * @param path Repository path.
   * @param ref Branch, tag or commit.
   * @returns Whether the file exists at the ref.
   */
  fileExists(repo: string, path: string, ref: string): Promise<boolean>;
  /**
   * Commits files to a branch, creating it when asked.
   *
   * @param repo `owner/name`.
   * @param input Branch, parent commit, files to write and paths to delete.
   * @returns The commit SHA and the blob SHA of every written path. Throws ValidationError
   * `github_workflow_scope_missing` when the token cannot write workflow files.
   */
  commitToBranch(
    repo: string,
    input: {
      branch: string;
      parentSha: string;
      createBranch: boolean;
      message: string;
      files: { path: string; bytes: Uint8Array }[];
      deletePaths: string[];
    },
  ): Promise<{ commitSha: string; blobShas: Record<string, string> }>;
  /**
   * @param repo `owner/name`.
   * @param branch Head branch.
   * @returns The open pull request from that branch, or null.
   */
  findOpenPull(repo: string, branch: string): Promise<{ number: number; url: string } | null>;
  /**
   * @param repo `owner/name`.
   * @param input Head, base, title and body of the pull request.
   * @returns The created pull request.
   */
  openPull(
    repo: string,
    input: { head: string; base: string; title: string; body: string },
  ): Promise<{ number: number; url: string }>;
  /**
   * @param repo `owner/name`.
   * @param pullNumber Pull request number.
   * @returns `open`, or `closed` (merged counts as closed).
   */
  pullState(repo: string, pullNumber: number): Promise<'open' | 'closed'>;
  /**
   * @param repo `owner/name`.
   * @param workflowFile Workflow file name.
   * @param input Earliest creation time (ISO) and page size.
   * @returns Recent workflow runs, newest first.
   */
  listWorkflowRuns(
    repo: string,
    workflowFile: string,
    input: { createdFrom: string; perPage: number },
  ): Promise<WorkflowRunMeta[]>;
  /**
   * @param repo `owner/name`.
   * @param runId GitHub run id.
   * @param input Artifact name and the largest zip accepted.
   * @returns The artifact zip, or why it is unavailable.
   */
  fetchResultArtifact(
    repo: string,
    runId: number,
    input: { name: string; maxZipBytes: number },
  ): Promise<ResultArtifactFetch>;
  /**
   * @param repo `owner/name`.
   * @param ref Branch, tag or commit.
   * @param dirs Directories to read.
   * @returns Map of path to blob SHA for the regular files in those directories.
   */
  blobShasAt(repo: string, ref: string, dirs: string[]): Promise<Map<string, string>>;
}

/** Builds a GitHub gateway. Without a token it throws ValidationError `github_token_missing`. */
export type CiGitHubFactory = () => Promise<CiGitHub>;

/** Persistence of installations and CI runs. Every method is workspace-scoped. */
export interface CiStore {
  installationByRepoId(ws: string, githubRepoId: number): Promise<InstallationRecord | undefined>;
  installationsOfAgent(ws: string, agentId: string): Promise<InstallationRecord[]>;
  installationsOfWorkspace(ws: string): Promise<InstallationRecord[]>;
  /** Inserts (status pending) or updates, and appends the exported version. */
  saveInstall(ws: string, input: InstallWrite): Promise<InstallationRecord>;
  saveRefreshState(
    ws: string,
    installationId: string,
    input: {
      repo: string;
      status: CiInstallationStatus;
      openrouterSecret: CiSecretStatus;
      lastRefreshedAt: string;
    },
  ): Promise<void>;
  storedAttempts(ws: string, githubRunIds: number[]): Promise<Map<number, StoredAttempt>>;
  /** Upserts by (workspace_id, github_run_id). */
  replaceRun(ws: string, run: CiRunWrite): Promise<void>;
  removeRun(ws: string, githubRunId: number): Promise<void>;
  /** Writes an `agent_runs` row with source `ci`, status `done` and no PR, batch or multi-agent ids. */
  insertCiAgentRun(ws: string, run: AgentRunWrite): Promise<string>;
  saveCiTrace(agentRunId: string, trace: RunTrace): Promise<void>;
  deleteAgentRun(ws: string, agentRunId: string): Promise<void>;
  listRuns(
    ws: string,
    filter: CiRunsFilter,
  ): Promise<{ items: CiRunRecord[]; next: RunsCursor | null }>;
  lastRunsOfInstallations(ws: string, installationIds: string[]): Promise<Map<string, CiRunRecord>>;
  hasRuns(ws: string): Promise<boolean>;
  hasInstallations(ws: string): Promise<boolean>;
}

/** Runs several store writes in one transaction. Never call GitHub or an LLM inside `work`. */
export interface CiUnitOfWork {
  run<T>(work: (store: CiStore) => Promise<T>): Promise<T>;
}

/** Everything the CI use cases need from outside. */
export interface CiPorts {
  store: CiStore;
  uow: CiUnitOfWork;
  agents: CiAgentDirectory;
  skills: CiSkillSource;
  runner: CiRunnerBundleReader;
  github: CiGitHubFactory;
  artifacts: CiArtifactReader;
  zip: CiZipWriter;
  now: () => Date;
}
