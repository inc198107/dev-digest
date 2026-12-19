import type {
  CiExportedVersion,
  CiFailOn,
  CiInstallation,
  CiPostAs,
  CiRunStatus,
  CiRunsStatusFilter,
  CiTriggerEvent,
  CiVerdict,
  CiVerification,
  Provider,
} from '@devdigest/shared';

/**
 * Domain types of the export-to-CI module (domain ring): types only.
 * Times in write and record types are ISO strings; repositories convert them to `Date`.
 */

/** Agent configuration needed to build an export. */
export interface CiAgentConfig {
  id: string;
  name: string;
  enabled: boolean;
  provider: Provider;
  model: string;
  systemPrompt: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  ciFailOn: CiFailOn;
  version: number;
}

/** A skill linked and enabled for an agent, as exported. */
export interface CiSkillForExport {
  name: string;
  version: number;
  /** The skill file contents. */
  text: string;
}

/** One file of the runner bundle. */
export interface RunnerFile {
  /** Relative path with `/` separators. */
  path: string;
  bytes: Uint8Array;
}

/** The built runner. */
export interface RunnerBundle {
  available: boolean;
  files: RunnerFile[];
}

/** A persisted installation: `CiInstallation` fields in camelCase plus the workspace and exports. */
export interface InstallationRecord {
  id: string;
  workspaceId: string;
  agentId: string;
  repo: string;
  githubRepoId: number;
  targetType: CiInstallation['target_type'];
  baseBranch: string;
  branch: string;
  prNumber: number | null;
  prUrl: string | null;
  status: CiInstallation['status'];
  postAs: CiPostAs;
  triggers: CiTriggerEvent[];
  agentVersion: number;
  workflowVersion: number;
  openrouterSecret: CiInstallation['openrouter_secret'];
  installedAt: string;
  updatedAt: string;
  lastRefreshedAt: string | null;
  exportedVersions: CiExportedVersion[];
}

/** Input of saving an install: insert (status pending) or update plus append an exported version. */
export interface InstallWrite {
  agentId: string;
  repo: string;
  githubRepoId: number;
  baseBranch: string;
  prNumber: number | null;
  prUrl: string | null;
  postAs: CiPostAs;
  triggers: CiTriggerEvent[];
  agentVersion: number;
  workflowVersion: number;
  exportedVersion: CiExportedVersion;
  now: string;
}

/** Metadata of one GitHub Actions workflow run. */
export interface WorkflowRunMeta {
  id: number;
  attempt: number;
  status: string;
  conclusion: string | null;
  event: string;
  path: string;
  headSha: string;
  headRepoId: number | null;
  repoId: number;
  pullNumbers: number[];
  displayTitle: string;
  htmlUrl: string;
  startedAt: string | null;
  createdAt: string;
}

/** Outcome of fetching the result artifact of a run. */
export type ResultArtifactFetch =
  | { kind: 'absent' }
  | { kind: 'expired' }
  | { kind: 'too_large' }
  | { kind: 'zip'; bytes: Uint8Array };

/** The stored state of a run attempt, used to decide whether to re-ingest. */
export interface StoredAttempt {
  githubRunId: number;
  runAttempt: number;
  status: CiRunStatus;
  verification: CiVerification | null;
  agentRunId: string | null;
  /** True once the attempt is finished, so it is never ingested again. */
  final: boolean;
}

/** Columns of `ci_runs` in camelCase. */
export interface CiRunWrite {
  ciInstallationId: string | null;
  agentId: string | null;
  agentRunId: string | null;
  agentName: string | null;
  repo: string;
  githubRepoId: number;
  githubRunId: number;
  runAttempt: number;
  prNumber: number | null;
  prTitle: string | null;
  headSha: string | null;
  ranAt: string | null;
  status: CiRunStatus;
  verdict: CiVerdict | null;
  verification: CiVerification | null;
  reason: string | null;
  findingsCount: number | null;
  blockers: number | null;
  critical: number | null;
  warning: number | null;
  suggestion: number | null;
  costUsd: number | null;
  durationMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  provider: string | null;
  model: string | null;
  agentVersion: number | null;
  runnerVersion: string | null;
  runnerDigest: string | null;
  skillVersions: Record<string, number> | null;
  githubUrl: string | null;
  source: 'gha';
}

/** A stored `ci_runs` row. */
export type CiRunRecord = CiRunWrite & { id: string; ingestedAt: string };

/** Columns of the `agent_runs` row written for a verified CI run. */
export interface AgentRunWrite {
  agentId: string;
  ranAt: string;
  provider: string;
  model: string;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  findingsCount: number;
  blockers: number;
  score: number;
  grounding: string;
}

/** Keyset cursor of the runs list. */
export interface RunsCursor {
  ranAt: string | null;
  githubRunId: number;
}

/** Filter of the runs list. */
export interface CiRunsFilter {
  agentId?: string;
  repo?: string;
  status?: CiRunsStatusFilter;
  /** Lower bound of `ranAt` (ISO), null for all time. */
  since: string | null;
  cursor: RunsCursor | null;
  limit: number;
}
