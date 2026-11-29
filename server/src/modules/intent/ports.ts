import type { StoredIntent } from './domain.js';

/**
 * Ports of the intent use cases (application ring), in contract vocabulary.
 * Implemented in ./repository.ts and wired by the composition root.
 */

/** Persistence of the per-PR intent. */
export interface IntentStore {
  /**
   * @param prId Pull request id.
   * @param workspaceId Tenant scope; when given, the PR must belong to it.
   * @returns The stored intent, or undefined when none exists.
   */
  get(prId: string, workspaceId?: string): Promise<StoredIntent | undefined>;
  /**
   * @param prId Pull request id.
   * @param record Intent to store; replaces any previous one.
   * @param workspaceId Tenant scope; when given, the PR must belong to it.
   * @returns Resolves when stored.
   */
  upsert(prId: string, record: StoredIntent, workspaceId?: string): Promise<void>;
}
