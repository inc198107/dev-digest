import type { SpecSkipped } from '@devdigest/shared';

/**
 * Public facade of the project-context module for other modules (the reviews run executor reads
 * the documents of a run through `container.projectContextForRun`). Import this file, never the
 * module's internals.
 */

/** One document injected into a run. */
export interface RunContextDocument {
  path: string;
  text: string;
  tokens: number;
  /** Configured folder name of the document (its type). */
  type: string;
  /** Trusted prompt heading of the type, e.g. "Project docs" (SPEC-03). */
  heading: string;
}

/** What a run collects at its start: readable documents and the ones it skipped. */
export interface RunProjectContext {
  /** Documents grouped by folder (SPEC-03) for runs; ascending by path for the repo collection. */
  documents: RunContextDocument[];
  skipped: SpecSkipped[];
}

/** Facade for collecting the spec documents of a repo across all enabled agents. */
export interface ProjectContextForRepo {
  /**
   * Collect the spec documents of every enabled agent for a repo, each path once, ascending by path.
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns The documents and the skipped paths; both empty when the repo is not in the workspace.
   */
  collect(workspaceId: string, repoId: string): Promise<RunProjectContext>;
}

export interface ProjectContextForRun {
  /**
   * Collect the documents of a run. Reads the clone as it is now; a document that cannot be read
   * is skipped with a reason, never an error.
   * @param workspaceId Tenant scope.
   * @param agentId Agent that runs.
   * @param repoId Repo of the PR.
   * @returns The documents and the skipped paths; both empty when nothing is attached.
   */
  collect(workspaceId: string, agentId: string, repoId: string): Promise<RunProjectContext>;
}
