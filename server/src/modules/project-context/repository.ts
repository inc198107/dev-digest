import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db, DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ContextAttachmentsStore, ContextUnitOfWork } from './ports.js';

/**
 * Project context persistence (infrastructure ring): the attachment rows of `agent_context_docs`
 * and `skill_context_docs`. The tables have no `workspace_id`; the use case checks the workspace
 * of the owner and the repo before it calls the store. Rows never leave this file.
 */
export class ProjectContextRepository implements ContextAttachmentsStore {
  /**
   * @param db The shared client, or a transaction when built by the unit of work.
   */
  constructor(private readonly db: DbExecutor) {}

  /**
   * @param agentId Agent id.
   * @param repoId Repo id.
   * @returns The agent's paths for the repo in attach order.
   */
  async listAgent(agentId: string, repoId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.agentContextDocs.path })
      .from(t.agentContextDocs)
      .where(and(eq(t.agentContextDocs.agentId, agentId), eq(t.agentContextDocs.repoId, repoId)))
      .orderBy(asc(t.agentContextDocs.position), asc(t.agentContextDocs.path));
    return rows.map((r) => r.path);
  }

  /**
   * @param skillId Skill id.
   * @param repoId Repo id.
   * @returns The skill's paths for the repo in attach order.
   */
  async listSkill(skillId: string, repoId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(and(eq(t.skillContextDocs.skillId, skillId), eq(t.skillContextDocs.repoId, repoId)))
      .orderBy(asc(t.skillContextDocs.position), asc(t.skillContextDocs.path));
    return rows.map((r) => r.path);
  }

  /**
   * @param skillIds Skill ids.
   * @param repoId Repo id.
   * @returns Attachments of all the skills for the repo, in attach order within each skill.
   */
  async listForSkills(skillIds: string[], repoId: string): Promise<{ skillId: string; path: string }[]> {
    if (skillIds.length === 0) return [];
    const rows = await this.db
      .select({ skillId: t.skillContextDocs.skillId, path: t.skillContextDocs.path })
      .from(t.skillContextDocs)
      .where(and(inArray(t.skillContextDocs.skillId, skillIds), eq(t.skillContextDocs.repoId, repoId)))
      .orderBy(asc(t.skillContextDocs.position), asc(t.skillContextDocs.path));
    return rows.map((r) => ({ skillId: r.skillId, path: r.path }));
  }

  /**
   * Replace the whole list (delete, then insert with positions 0..n-1). Run it through the unit of
   * work so both statements share one transaction.
   * @param agentId Agent id.
   * @param repoId Repo id.
   * @param paths The new list in attach order.
   */
  async replaceAgent(agentId: string, repoId: string, paths: string[]): Promise<void> {
    await this.db
      .delete(t.agentContextDocs)
      .where(and(eq(t.agentContextDocs.agentId, agentId), eq(t.agentContextDocs.repoId, repoId)));
    if (paths.length === 0) return;
    await this.db
      .insert(t.agentContextDocs)
      .values(paths.map((path, position) => ({ agentId, repoId, path, position })));
  }

  /**
   * Replace the whole list; see `replaceAgent`.
   * @param skillId Skill id.
   * @param repoId Repo id.
   * @param paths The new list in attach order.
   */
  async replaceSkill(skillId: string, repoId: string, paths: string[]): Promise<void> {
    await this.db
      .delete(t.skillContextDocs)
      .where(and(eq(t.skillContextDocs.skillId, skillId), eq(t.skillContextDocs.repoId, repoId)));
    if (paths.length === 0) return;
    await this.db
      .insert(t.skillContextDocs)
      .values(paths.map((path, position) => ({ skillId, repoId, path, position })));
  }

  /**
   * @param repoId Repo id.
   * @returns Every agent and skill attachment of the repo.
   */
  async repoAttachments(repoId: string): Promise<{
    agentDocs: { agentId: string; path: string }[];
    skillDocs: { skillId: string; path: string }[];
  }> {
    const [agentDocs, skillDocs] = await Promise.all([
      this.db
        .select({ agentId: t.agentContextDocs.agentId, path: t.agentContextDocs.path })
        .from(t.agentContextDocs)
        .where(eq(t.agentContextDocs.repoId, repoId)),
      this.db
        .select({ skillId: t.skillContextDocs.skillId, path: t.skillContextDocs.path })
        .from(t.skillContextDocs)
        .where(eq(t.skillContextDocs.repoId, repoId)),
    ]);
    return { agentDocs, skillDocs };
  }
}

/** Unit of work over Drizzle: one transaction, a store bound to it. */
export class DrizzleContextUnitOfWork implements ContextUnitOfWork {
  /**
   * @param db The shared client that opens transactions.
   */
  constructor(private readonly db: Db) {}

  /**
   * @param work Operations against a transaction-bound store.
   * @returns What `work` returns, after the transaction commits.
   */
  run<T>(work: (store: ContextAttachmentsStore) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => work(new ProjectContextRepository(tx)));
  }
}
