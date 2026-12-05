import { pgTable, uuid, text, integer, primaryKey, index } from 'drizzle-orm/pg-core';
import { agents } from './agents';
import { skills } from './skills';
import { repos } from './repos';

// ====================================================== Project context attachments

/**
 * Markdown documents of a repo attached to an agent. No `workspace_id`: scope comes from the
 * workspace-checked agent and repo. Deleting the agent or the repo cascades to its rows.
 * `position` keeps the user's attachment order.
 */
export const agentContextDocs = pgTable(
  'agent_context_docs',
  {
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull().default(0),
  },
  /**
   * repo_id index: "used by" counts and the ON DELETE CASCADE from repos (the PK leads with
   * agent_id, so it does not serve them).
   */
  (t) => ({
    pk: primaryKey({ columns: [t.agentId, t.repoId, t.path] }),
    repoIdx: index('agent_context_docs_repo_id_idx').on(t.repoId),
  }),
);

/**
 * Markdown documents of a repo attached to a skill; inherited by every agent that links the
 * skill. Same shape and cascade rules as `agent_context_docs`.
 */
export const skillContextDocs = pgTable(
  'skill_context_docs',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    repoId: uuid('repo_id')
      .notNull()
      .references(() => repos.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    position: integer('position').notNull().default(0),
  },
  /** repo_id index: "used by" lookups and the ON DELETE CASCADE from repos. */
  (t) => ({
    pk: primaryKey({ columns: [t.skillId, t.repoId, t.path] }),
    repoIdx: index('skill_context_docs_repo_id_idx').on(t.repoId),
  }),
);
