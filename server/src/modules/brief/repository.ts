import { and, eq } from 'drizzle-orm';
import { PrBriefRecord } from '@devdigest/shared';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { NotFoundError } from '../../platform/errors.js';
import type { BriefStore, StoredBrief } from './ports.js';

/** The stored form: `stale` is computed on read and never stored. */
const StoredBriefSchema = PrBriefRecord.omit({ stale: true });

/**
 * Brief persistence (infrastructure ring): Drizzle only here. Scoped by workspace through the
 * pull join; the jsonb column is validated with `safeParse` so a corrupt row reads as `corrupt`.
 */
export class BriefRepository implements BriefStore {
  /**
   * @param db The shared client, or a transaction.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @returns The stored record, `corrupt` when the row does not parse, or undefined when none exists.
   */
  async get(
    workspaceId: string,
    prId: string,
  ): Promise<{ kind: 'ok'; record: StoredBrief } | { kind: 'corrupt' } | undefined> {
    const rows = await this.db
      .select({ json: t.prBrief.json })
      .from(t.prBrief)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prBrief.prId))
      .where(and(eq(t.prBrief.prId, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    const first = rows[0];
    if (!first) return undefined;
    const parsed = StoredBriefSchema.safeParse(first.json);
    return parsed.success ? { kind: 'ok', record: parsed.data } : { kind: 'corrupt' };
  }

  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @param stored Record to store; replaces any previous one.
   * @returns Resolves when stored.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  async replace(workspaceId: string, prId: string, stored: StoredBrief): Promise<void> {
    const [owned] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!owned) throw new NotFoundError('Pull request not found');
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: stored })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: stored } });
  }
}
