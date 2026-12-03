import type { BlastIndexRead } from './domain.js';

/**
 * Ports of the blast-radius use case (application ring), in the module's own vocabulary.
 * `BlastIntelSource` is satisfied structurally by the repo-intel facade; `BlastPullSource` is an
 * object literal in the composition root. No Drizzle rows cross these interfaces.
 */

export type {
  BlastFileFacts,
  BlastIndexCaller,
  BlastIndexLimits,
  BlastIndexRead,
  BlastIndexSymbol,
  BlastReadReason,
} from './domain.js';

/** The facade the use case reads; one call per request. */
export interface BlastIntelSource {
  /**
   * @param repoId Repository id.
   * @param changedFiles Repo-relative paths changed by the PR (may be empty).
   * @returns The flat blast read; degrades instead of throwing.
   */
  getBlastRadius(repoId: string, changedFiles: string[]): Promise<BlastIndexRead>;
}

/** The pull request fields blast needs. */
export interface BlastPull {
  readonly id: string;
  readonly repoId: string;
}

/** Read side of the pull a blast map is computed for. */
export interface BlastPullSource {
  /**
   * @param workspaceId Tenant scope.
   * @param prId Pull request id.
   * @returns The pull, or undefined when it is not in the workspace.
   */
  getPull(workspaceId: string, prId: string): Promise<BlastPull | undefined>;
  /**
   * @param prId Pull request id (already checked against the workspace by {@link getPull}).
   * @returns Repo-relative paths of the PR's stored files.
   */
  getChangedFiles(prId: string): Promise<string[]>;
}

/** Pino-compatible logger the caller hands in (the request logger). */
export interface BlastLogger {
  info: (obj: unknown, msg?: string) => void;
}

/** Per-call context. */
export interface BlastContext {
  log: BlastLogger;
}
