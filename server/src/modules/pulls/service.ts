import type { PullLookupNotFoundReason, PullLookupResult } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { PullLookupStore } from './ports.js';

/** Narrow dependencies of {@link PullLookupService}. */
export interface PullLookupServiceDeps {
  store: PullLookupStore;
}

/**
 * Resolves a synced pull request by repo full name + PR number. Read-only: it never
 * syncs from GitHub, so a missing PR is reported, not imported.
 */
export class PullLookupService {
  constructor(private readonly deps: PullLookupServiceDeps) {}

  /**
   * @param workspaceId - tenancy scope
   * @param repo - `owner/name`, matched case-insensitively
   * @param number - GitHub PR number
   * @returns identifiers and headline data of the PR
   * @throws NotFoundError with `details.reason` `repo_not_connected`, or `pr_not_synced` plus `repo_id`
   */
  async lookup(workspaceId: string, repo: string, number: number): Promise<PullLookupResult> {
    const found = await this.deps.store.findRepoByFullName(workspaceId, repo.toLowerCase());
    if (!found) {
      const reason: PullLookupNotFoundReason = 'repo_not_connected';
      throw new NotFoundError('Repository is not connected', { reason });
    }
    const pull = await this.deps.store.findPullByNumber(workspaceId, found.id, number);
    if (!pull) {
      const reason: PullLookupNotFoundReason = 'pr_not_synced';
      throw new NotFoundError('Pull request is not synced yet', { reason, repo_id: found.id });
    }
    return {
      repo_id: found.id,
      repo_full_name: found.fullName,
      pr_id: pull.id,
      number: pull.number,
      title: pull.title,
      status: pull.status,
      head_sha: pull.headSha,
      updated_at: pull.updatedAt,
    };
  }
}
