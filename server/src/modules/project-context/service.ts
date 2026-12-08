import type {
  AgentContext,
  ContextAttachment,
  ContextAttachmentsBody,
  ContextDocument,
  ContextDocumentList,
  ContextDocumentText,
  SkillContext,
  SpecSkipped,
} from '@devdigest/shared';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { MAX_DOCUMENT_BYTES, MAX_LISTED_DOCUMENTS, READ_CONCURRENCY } from './constants.js';
import {
  collectInjection,
  comparePaths,
  contextTypeOf,
  groupByFolder,
  groupHeadingOf,
  inheritedFor,
  newlyAdded,
  outlineOf,
  skipReasonOf,
  totalTokens,
  usedByCounts,
  type SkillPaths,
} from './domain.js';
import type {
  ContextAttachmentsStore,
  ContextDirectory,
  ContextDocsReader,
  ContextUnitOfWork,
  TokenCounter,
} from './ports.js';
import type { RunProjectContext } from './types.js';

export interface ProjectContextServiceDeps {
  reader: ContextDocsReader;
  tokens: TokenCounter;
  store: ContextAttachmentsStore;
  uow: ContextUnitOfWork;
  directory: ContextDirectory;
  /** Configured context folder names. */
  folders: readonly string[];
  now: () => Date;
}

/** Repo with a usable clone directory. */
interface RepoWithClone {
  id: string;
  clonePath: string | null;
}

/** Project context use cases: the repo document list, attachments of agents and skills, run collection. */
export class ProjectContextService {
  constructor(private readonly deps: ProjectContextServiceDeps) {}

  /**
   * List the context documents of a repo (at most 500, by path).
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns The list; state `no_clone` with an empty list when the repo has no clone.
   * @throws NotFoundError when the repo is not in the workspace.
   */
  async listDocuments(workspaceId: string, repoId: string): Promise<ContextDocumentList> {
    const { reader, tokens, folders, now } = this.deps;
    const repo = await this.requireRepo(workspaceId, repoId);
    const generated_at = now().toISOString();
    const root = repo.clonePath;
    if (root === null || !(await reader.cloneExists(root))) {
      return { state: 'no_clone', folders: [...folders], documents: [], truncated: false, total_tokens: 0, generated_at };
    }
    const matching = (await reader.listMarkdown(root))
      .map((f) => ({ ...f, type: contextTypeOf(f.path, folders) }))
      .filter((f): f is { path: string; bytes: number; type: string } => f.type !== null)
      .sort((a, b) => comparePaths(a.path, b.path));
    const truncated = matching.length > MAX_LISTED_DOCUMENTS;
    const listed = matching.slice(0, MAX_LISTED_DOCUMENTS);

    const entries = await mapLimit(listed, READ_CONCURRENCY, async (f): Promise<Omit<ContextDocument, 'used_by_agents'> | null> => {
      if (f.bytes > MAX_DOCUMENT_BYTES) {
        return { path: f.path, type: f.type, tokens: null, status: 'too_large' };
      }
      const read = await reader.read(root, f.path);
      if (read.kind === 'ok') {
        return { path: f.path, type: f.type, tokens: tokens.count(read.text), status: 'ok' };
      }
      if (read.kind === 'too_large') return { path: f.path, type: f.type, tokens: null, status: 'too_large' };
      if (read.kind === 'unreadable') return { path: f.path, type: f.type, tokens: null, status: 'unreadable' };
      return null;
    });
    const present = entries.filter((e): e is Omit<ContextDocument, 'used_by_agents'> => e !== null);

    const used = await this.usedBy(workspaceId, repoId);
    const documents: ContextDocument[] = present.map((e) => ({ ...e, used_by_agents: used.get(e.path) ?? 0 }));
    return {
      state: 'ok',
      folders: [...folders],
      documents,
      truncated,
      total_tokens: documents.reduce((sum, d) => sum + (d.tokens ?? 0), 0),
      generated_at,
    };
  }

  /**
   * The full text of one readable document.
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @param path Repo-relative path.
   * @returns Path, type, tokens and text.
   * @throws NotFoundError for an unknown repo, no clone, a path that is not a context document, or a
   *   file that is absent, too large, not UTF-8 or not a regular file inside the clone.
   */
  async getDocument(workspaceId: string, repoId: string, path: string): Promise<ContextDocumentText> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const type = contextTypeOf(path, this.deps.folders);
    if (type === null || repo.clonePath === null) throw new NotFoundError('Document not found');
    const read = await this.deps.reader.read(repo.clonePath, path);
    if (read.kind !== 'ok') throw new NotFoundError('Document not found');
    return { path, type, tokens: this.deps.tokens.count(read.text), text: read.text };
  }

  /**
   * @param workspaceId Tenant scope.
   * @param agentId Agent id.
   * @param repoId Repo id.
   * @returns Own and inherited attachments with statuses, and the token total.
   * @throws NotFoundError when the agent or the repo is not in the workspace.
   */
  async getAgentContext(workspaceId: string, agentId: string, repoId: string): Promise<AgentContext> {
    const { directory, store, folders } = this.deps;
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!(await directory.findAgent(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    const own = await store.listAgent(agentId, repoId);
    const skills = await this.skillPaths(workspaceId, agentId, repoId);
    const inherited = inheritedFor(own, skills);
    const injected = [...own, ...inherited.map((i) => i.path)];
    const resolved = await this.resolveAll(repo, injected);
    const attached = own.map((p) => resolved.get(p) as ContextAttachment);
    return {
      repo_id: repoId,
      attached,
      inherited: inherited.map((i) => ({ ...(resolved.get(i.path) as ContextAttachment), skill_id: i.skill_id, skill_name: i.skill_name })),
      total_tokens: totalTokens([...resolved.values()]),
      outline: outlineOf(
        injected.map((p) => resolved.get(p) as ContextAttachment),
        folders,
      ),
    };
  }

  /**
   * Replace the attachments of an agent for a repo. Every newly added path must be a readable
   * context document; otherwise nothing is stored.
   * @param workspaceId Tenant scope.
   * @param agentId Agent id.
   * @param body Repo id and the full list of paths in attach order.
   * @returns The stored context.
   * @throws NotFoundError for an unknown agent or repo; ValidationError for a path that cannot be attached.
   */
  async saveAgentContext(workspaceId: string, agentId: string, body: ContextAttachmentsBody): Promise<AgentContext> {
    const { directory, store, uow } = this.deps;
    const repo = await this.requireRepo(workspaceId, body.repo_id);
    if (!(await directory.findAgent(workspaceId, agentId))) throw new NotFoundError('Agent not found');
    const prev = await store.listAgent(agentId, body.repo_id);
    await this.assertAttachable(repo, newlyAdded(prev, body.paths));
    await uow.run((s) => s.replaceAgent(agentId, body.repo_id, body.paths));
    return this.getAgentContext(workspaceId, agentId, body.repo_id);
  }

  /**
   * @param workspaceId Tenant scope.
   * @param skillId Skill id.
   * @param repoId Repo id.
   * @returns The skill's attachments with statuses, and the token total.
   * @throws NotFoundError when the skill or the repo is not in the workspace.
   */
  async getSkillContext(workspaceId: string, skillId: string, repoId: string): Promise<SkillContext> {
    const { directory, store, folders } = this.deps;
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!(await directory.findSkill(workspaceId, skillId))) throw new NotFoundError('Skill not found');
    const own = await store.listSkill(skillId, repoId);
    const resolved = await this.resolveAll(repo, own);
    const attached = own.map((p) => resolved.get(p) as ContextAttachment);
    return {
      repo_id: repoId,
      attached,
      total_tokens: totalTokens([...resolved.values()]),
      outline: outlineOf(attached, folders),
    };
  }

  /**
   * Replace the attachments of a skill for a repo; same rules as for an agent.
   * @param workspaceId Tenant scope.
   * @param skillId Skill id.
   * @param body Repo id and the full list of paths in attach order.
   * @returns The stored context.
   * @throws NotFoundError for an unknown skill or repo; ValidationError for a path that cannot be attached.
   */
  async saveSkillContext(workspaceId: string, skillId: string, body: ContextAttachmentsBody): Promise<SkillContext> {
    const { directory, store, uow } = this.deps;
    const repo = await this.requireRepo(workspaceId, body.repo_id);
    if (!(await directory.findSkill(workspaceId, skillId))) throw new NotFoundError('Skill not found');
    const prev = await store.listSkill(skillId, body.repo_id);
    await this.assertAttachable(repo, newlyAdded(prev, body.paths));
    await uow.run((s) => s.replaceSkill(skillId, body.repo_id, body.paths));
    return this.getSkillContext(workspaceId, skillId, body.repo_id);
  }

  /**
   * Collect the documents a review run injects, reading the clone as it is now.
   * @param workspaceId Tenant scope.
   * @param agentId Agent that runs.
   * @param repoId Repo of the PR.
   * @returns Readable documents grouped by folder (SPEC-03; collection order inside a group) and
   *   the skipped paths with reasons in collection order; empty when the repo is unknown.
   */
  async collectForRun(workspaceId: string, agentId: string, repoId: string): Promise<RunProjectContext> {
    const { directory, store } = this.deps;
    const repo = await directory.findRepo(workspaceId, repoId);
    if (!repo) return { documents: [], skipped: [] };
    const own = await store.listAgent(agentId, repoId);
    const skills = await this.skillPaths(workspaceId, agentId, repoId);
    const collected = await this.readAll(repo, collectInjection(own, skills));
    return {
      documents: groupByFolder(collected.documents, this.deps.folders).flatMap((g) => g.items),
      skipped: collected.skipped,
    };
  }

  /**
   * Collect the spec documents of a repo for every enabled agent: each agent's injection list
   * (own attachments, then its enabled skills), merged, each path once, ascending by path.
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns Readable documents and skipped paths with reasons; both empty when the repo is not in
   *   the workspace.
   */
  async collectForRepo(workspaceId: string, repoId: string): Promise<RunProjectContext> {
    const { directory, store } = this.deps;
    const repo = await directory.findRepo(workspaceId, repoId);
    if (!repo) return { documents: [], skipped: [] };
    const merged = new Set<string>();
    for (const agentId of await directory.enabledAgentIds(workspaceId)) {
      const own = await store.listAgent(agentId, repoId);
      const skills = await this.skillPaths(workspaceId, agentId, repoId);
      for (const path of collectInjection(own, skills)) merged.add(path);
    }
    return this.readAll(repo, [...merged].sort(comparePaths));
  }

  /**
   * Read paths from the clone as it is now; a path that cannot be read is skipped with a reason.
   * @param repo The repo.
   * @param paths Paths in the order to return.
   * @returns Readable documents and skipped paths, both in input order.
   */
  private async readAll(repo: RepoWithClone, paths: string[]): Promise<RunProjectContext> {
    const { reader, tokens, folders } = this.deps;
    const root = repo.clonePath !== null && (await reader.cloneExists(repo.clonePath)) ? repo.clonePath : null;
    const documents: RunProjectContext['documents'] = [];
    const skipped: SpecSkipped[] = [];
    for (const path of paths) {
      if (root === null) {
        skipped.push({ path, reason: skipReasonOf('no_clone') });
      } else {
        const type = contextTypeOf(path, folders);
        if (type === null) {
          skipped.push({ path, reason: skipReasonOf('not_allowed') });
        } else {
          const read = await reader.read(root, path);
          if (read.kind === 'ok') {
            documents.push({ path, text: read.text, tokens: tokens.count(read.text), type, heading: groupHeadingOf(type) });
          } else {
            skipped.push({ path, reason: skipReasonOf(read.kind) });
          }
        }
      }
    }
    return { documents, skipped };
  }

  /**
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns The repo.
   * @throws NotFoundError when it is not in the workspace.
   */
  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoWithClone> {
    const repo = await this.deps.directory.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  /**
   * @param workspaceId Tenant scope.
   * @param agentId Agent id.
   * @param repoId Repo id.
   * @returns The agent's enabled linked skills in link order, each with its attachments for the repo.
   */
  private async skillPaths(workspaceId: string, agentId: string, repoId: string): Promise<SkillPaths[]> {
    const skills = await this.deps.directory.enabledSkillsOf(workspaceId, agentId);
    if (skills.length === 0) return [];
    const rows = await this.deps.store.listForSkills(
      skills.map((s) => s.id),
      repoId,
    );
    return skills.map((s) => ({
      id: s.id,
      name: s.name,
      paths: rows.filter((r) => r.skillId === s.id).map((r) => r.path),
    }));
  }

  /**
   * @param workspaceId Tenant scope.
   * @param repoId Repo id.
   * @returns For each path, how many agents receive it (direct attachment or enabled linked skill).
   */
  private async usedBy(workspaceId: string, repoId: string): Promise<Map<string, number>> {
    const { store, directory } = this.deps;
    const { agentDocs, skillDocs } = await store.repoAttachments(repoId);
    if (agentDocs.length === 0 && skillDocs.length === 0) return new Map();
    const links =
      skillDocs.length === 0
        ? []
        : await Promise.all(
            (await directory.agentIds(workspaceId)).map(async (agentId) => ({
              agentId,
              skillIds: (await directory.enabledSkillsOf(workspaceId, agentId)).map((s) => s.id),
            })),
          );
    return usedByCounts(agentDocs, skillDocs, links);
  }

  /**
   * Status, type and tokens of each distinct attached path, one read per path.
   * @param repo The repo.
   * @param paths Attached paths.
   * @returns Map from path to its attachment view.
   */
  private async resolveAll(repo: RepoWithClone, paths: string[]): Promise<Map<string, ContextAttachment>> {
    const { reader, tokens, folders } = this.deps;
    const distinct = [...new Set(paths)];
    const root = repo.clonePath !== null && (await reader.cloneExists(repo.clonePath)) ? repo.clonePath : null;
    const entries = await mapLimit(distinct, READ_CONCURRENCY, async (path): Promise<[string, ContextAttachment]> => {
      const type = contextTypeOf(path, folders);
      if (root !== null && type !== null) {
        const read = await reader.read(root, path);
        if (read.kind === 'ok') return [path, { path, type, tokens: tokens.count(read.text), status: 'ok' }];
      }
      return [path, { path, type, tokens: null, status: 'missing' }];
    });
    return new Map(entries);
  }

  /**
   * @param repo The repo.
   * @param paths Newly added paths.
   * @throws ValidationError naming the first path that is not a readable context document.
   */
  private async assertAttachable(repo: RepoWithClone, paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const resolved = await this.resolveAll(repo, paths);
    for (const path of paths) {
      if (resolved.get(path)?.status !== 'ok') {
        throw new ValidationError(`Cannot attach "${path}": not a readable project context document`);
      }
    }
  }
}

/**
 * Map items with a bounded number of calls in flight, keeping the input order.
 * @param items Input items.
 * @param limit Maximum concurrent calls.
 * @param fn Async mapper.
 * @returns Results in input order.
 */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
