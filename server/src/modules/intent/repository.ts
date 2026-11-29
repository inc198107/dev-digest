import { and, eq } from 'drizzle-orm';
import { IntentSource, IntentMissingContext, IntentConfidence } from '@devdigest/shared';
import { z } from 'zod';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { NotFoundError } from '../../platform/errors.js';
import type { StoredIntent } from './domain.js';
import type { IntentStore } from './ports.js';

const Sources = z.array(IntentSource);
const MissingContext = z.array(IntentMissingContext);

type IntentRow = typeof t.prIntent.$inferSelect;

/**
 * Map a stored row to the contract shape, validating the jsonb columns.
 * @param row The pr_intent row.
 * @returns The stored intent without `stale`.
 * @throws Error when a jsonb column or the confidence value is corrupt.
 */
function toStoredIntent(row: IntentRow): StoredIntent {
  const sources = Sources.safeParse(row.sources);
  const missing = MissingContext.safeParse(row.missingContext);
  const confidence = IntentConfidence.safeParse(row.confidence);
  if (!sources.success || !missing.success || !confidence.success) {
    throw new Error(`pr_intent row for pr ${row.prId} is corrupt`);
  }
  return {
    pr_id: row.prId,
    intent: row.intent,
    in_scope: row.inScope,
    out_of_scope: row.outOfScope,
    confidence: confidence.data,
    sources: sources.data,
    missing_context: missing.data,
    model: row.model,
    head_sha: row.headSha,
    tokens_in: row.tokensIn,
    tokens_out: row.tokensOut,
    cost_usd: row.costUsd,
    computed_at: row.computedAt.toISOString(),
  };
}

/**
 * Intent persistence (infrastructure ring): Drizzle only here; rows are mapped to
 * contract shapes before they leave this file. Scoped by workspace through the pull join.
 */
export class IntentRepository implements IntentStore {
  /**
   * @param db The shared client, or a transaction.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @returns The stored intent, or undefined when none exists.
   * @throws Error when the stored row is corrupt.
   */
  async get(workspaceId: string, prId: string): Promise<StoredIntent | undefined> {
    const rows = await this.db
      .select({ row: t.prIntent })
      .from(t.prIntent)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prIntent.prId))
      .where(and(eq(t.prIntent.prId, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    const first = rows[0];
    return first ? toStoredIntent(first.row) : undefined;
  }

  /**
   * @param workspaceId Tenant scope; the PR must belong to it.
   * @param prId Pull request id.
   * @param record Intent to store; replaces any previous one.
   * @returns Resolves when stored.
   * @throws NotFoundError when the PR is not in the workspace.
   */
  async upsert(workspaceId: string, prId: string, record: StoredIntent): Promise<void> {
    const [owned] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!owned) throw new NotFoundError('Pull request not found');
    const values = {
      intent: record.intent,
      inScope: record.in_scope,
      outOfScope: record.out_of_scope,
      confidence: record.confidence,
      sources: record.sources,
      missingContext: record.missing_context,
      model: record.model,
      headSha: record.head_sha,
      tokensIn: record.tokens_in,
      tokensOut: record.tokens_out,
      costUsd: record.cost_usd,
      computedAt: new Date(record.computed_at),
    };
    await this.db
      .insert(t.prIntent)
      .values({ prId, ...values })
      .onConflictDoUpdate({ target: t.prIntent.prId, set: values });
  }
}
