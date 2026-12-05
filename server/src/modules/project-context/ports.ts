import type { ContextDocRead } from './domain.js';

/**
 * Ports of the project-context use cases (application ring), in the module's own vocabulary.
 * Implemented by the context-docs adapter, the tokenizer, the repository and a container literal.
 */

export type { ContextDocRead } from './domain.js';
export type {
  AgentSkillLinks,
  InheritedPath,
  SkillPaths,
  SkipReason,
  TokenEntry,
} from './domain.js';

/** One markdown file found in a clone. */
export interface ContextDocListing {
  /** Path relative to the clone root, `/`-separated. */
  path: string;
  bytes: number;
}

/** Guarded access to the markdown files of a clone (structurally the context-docs adapter). */
export interface ContextDocsReader {
  /**
   * @param root Absolute clone directory.
   * @returns True when the directory exists.
   */
  cloneExists(root: string): Promise<boolean>;
  /**
   * @param root Absolute clone directory.
   * @returns Every regular `.md` file, unsorted and unfiltered by folder; empty when the root is missing.
   */
  listMarkdown(root: string): Promise<ContextDocListing[]>;
  /**
   * @param root Absolute clone directory.
   * @param relPath Path relative to the clone root.
   * @returns The guarded read result; never throws for file problems.
   */
  read(root: string, relPath: string): Promise<ContextDocRead>;
}

/** Token counter (structurally the tokenizer adapter). */
export interface TokenCounter {
  count(text: string): number;
}

/** Attachment rows of agents and skills; every list is in attach order. */
export interface ContextAttachmentsStore {
  /**
   * @param agentId Agent id.
   * @param repoId Repo id.
   * @returns The agent's attached paths for the repo.
   */
  listAgent(agentId: string, repoId: string): Promise<string[]>;
  /**
   * @param skillId Skill id.
   * @param repoId Repo id.
   * @returns The skill's attached paths for the repo.
   */
  listSkill(skillId: string, repoId: string): Promise<string[]>;
  /**
   * @param skillIds Skill ids.
   * @param repoId Repo id.
   * @returns Attachments of all the skills for the repo, ordered by attach position within a skill.
   */
  listForSkills(skillIds: string[], repoId: string): Promise<{ skillId: string; path: string }[]>;
  /**
   * Replace the whole list; positions become 0..n-1.
   * @param agentId Agent id.
   * @param repoId Repo id.
   * @param paths The new list, in attach order.
   */
  replaceAgent(agentId: string, repoId: string, paths: string[]): Promise<void>;
  /**
   * Replace the whole list; positions become 0..n-1.
   * @param skillId Skill id.
   * @param repoId Repo id.
   * @param paths The new list, in attach order.
   */
  replaceSkill(skillId: string, repoId: string, paths: string[]): Promise<void>;
  /**
   * @param repoId Repo id.
   * @returns Every agent and skill attachment of the repo.
   */
  repoAttachments(repoId: string): Promise<{
    agentDocs: { agentId: string; path: string }[];
    skillDocs: { skillId: string; path: string }[];
  }>;
}

/** Runs several store operations in one transaction. */
export interface ContextUnitOfWork {
  /**
   * @param work Operations against a transaction-bound store.
   * @returns What `work` returns, after the commit.
   */
  run<T>(work: (store: ContextAttachmentsStore) => Promise<T>): Promise<T>;
}

/** What the module needs from the repos, agents and skills modules (workspace-scoped). */
export interface ContextDirectory {
  /**
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns The repo with its absolute clone path (null when not cloned), or undefined.
   */
  findRepo(workspaceId: string, repoId: string): Promise<{ id: string; clonePath: string | null } | undefined>;
  /**
   * @param workspaceId Tenant scope.
   * @param agentId Agent id.
   * @returns The agent, or undefined.
   */
  findAgent(workspaceId: string, agentId: string): Promise<{ id: string } | undefined>;
  /**
   * @param workspaceId Tenant scope.
   * @param skillId Skill id.
   * @returns The skill, or undefined.
   */
  findSkill(workspaceId: string, skillId: string): Promise<{ id: string } | undefined>;
  /**
   * @param workspaceId Tenant scope.
   * @param agentId Agent id.
   * @returns The agent's enabled linked skills in link order.
   */
  enabledSkillsOf(workspaceId: string, agentId: string): Promise<{ id: string; name: string }[]>;
  /**
   * @param workspaceId Tenant scope.
   * @returns Ids of every agent in the workspace.
   */
  agentIds(workspaceId: string): Promise<string[]>;
  /**
   * @param workspaceId Tenant scope.
   * @returns Ids of the enabled agents in the workspace.
   */
  enabledAgentIds(workspaceId: string): Promise<string[]>;
}
