import type { PrStatus } from '@devdigest/shared';

/** A connected repo as the lookup use case sees it. */
export interface LookupRepo {
  id: string;
  /** Full name as stored (original casing). */
  fullName: string;
}

/** A synced pull request as the lookup use case sees it. */
export interface LookupPull {
  id: string;
  number: number;
  title: string;
  status: PrStatus;
  headSha: string;
  /** ISO string; null when GitHub never reported one. */
  updatedAt: string | null;
}

/** Read port of the PR lookup; every method is scoped by `workspaceId`. */
export interface PullLookupStore {
  /**
   * Finds a connected repo by its full name.
   * @param workspaceId - tenancy scope
   * @param fullNameLower - `owner/name`, already lower-cased (GitHub names are case-insensitive)
   * @returns the repo, or null when it is not connected in this workspace
   */
  findRepoByFullName(workspaceId: string, fullNameLower: string): Promise<LookupRepo | null>;

  /**
   * Finds an imported PR of a repo by its GitHub number.
   * @param workspaceId - tenancy scope
   * @param repoId - id returned by `findRepoByFullName`
   * @param number - GitHub PR number
   * @returns the PR, or null when it has not been synced yet
   */
  findPullByNumber(workspaceId: string, repoId: string, number: number): Promise<LookupPull | null>;
}
