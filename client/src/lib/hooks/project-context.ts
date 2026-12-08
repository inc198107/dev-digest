/**
 * hooks/project-context.ts — React Query hooks for Project Context: the markdown documents of a repo's
 * clone, the per-(agent|skill, repo) attachments and the resync that refreshes the clone.
 *   GET /repos/:id/context · GET /repos/:id/context/document?path=
 *   GET|PUT /agents/:id/context · GET|PUT /skills/:id/context
 *   POST /repos/:id/context/reindex
 */
"use client";

import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type {
  AgentContext,
  ContextAttachment,
  ContextDocument,
  ContextDocumentList,
  ContextDocumentText,
  SkillContext,
} from "@devdigest/shared";
import { api } from "../api";
import { isResyncSettled } from "./blast";
import { useRepoIntelStatus, useResyncRepoIntel } from "./repo-intel";

/** Query keys of the Project Context hooks, nested under one root. */
export const projectContextKeys = {
  all: ["project-context"] as const,
  list: (repoId: string | null | undefined) => ["project-context", "list", repoId] as const,
  document: (repoId: string | null | undefined, path: string | null | undefined) =>
    ["project-context", "document", repoId, path] as const,
  agent: (agentId: string | null | undefined, repoId: string | null | undefined) =>
    ["project-context", "agent", agentId, repoId] as const,
  skill: (skillId: string | null | undefined, repoId: string | null | undefined) =>
    ["project-context", "skill", skillId, repoId] as const,
  /** Prefix of every agent context query (inherited lists depend on skills, so a skill save drops them all). */
  agentAll: ["project-context", "agent"] as const,
};

/** Longest wait for a resync to land a new index row before the UI stops polling (two minutes). */
const RESYNC_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * @param repoId Repository id, or null while none is selected.
 * @returns The repo's markdown documents with their status and token size.
 */
export function useContextDocuments(repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.list(repoId),
    queryFn: () => api.get<ContextDocumentList>(`/repos/${repoId}/context`),
    enabled: !!repoId,
  });
}

/**
 * @param repoId Repository id.
 * @param path Repo-relative path of the selected document, or null; pass a path only for a document with status `ok`.
 * @returns The full text of that document.
 */
export function useContextDocument(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.document(repoId, path),
    queryFn: () =>
      api.get<ContextDocumentText>(`/repos/${repoId}/context/document?path=${encodeURIComponent(path ?? "")}`),
    enabled: !!repoId && !!path,
    retry: false,
  });
}

/**
 * @param agentId Agent id, or null when the owner is not an agent.
 * @param repoId Repository id.
 * @returns The agent's own and inherited attachments for the repo.
 */
export function useAgentContext(agentId: string | null | undefined, repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.agent(agentId, repoId),
    queryFn: () => api.get<AgentContext>(`/agents/${agentId}/context?repo_id=${repoId}`),
    enabled: !!agentId && !!repoId,
  });
}

/**
 * @param skillId Skill id, or null when the owner is not a skill.
 * @param repoId Repository id.
 * @returns The skill's attachments for the repo.
 */
export function useSkillContext(skillId: string | null | undefined, repoId: string | null | undefined) {
  return useQuery({
    queryKey: projectContextKeys.skill(skillId, repoId),
    queryFn: () => api.get<SkillContext>(`/skills/${skillId}/context?repo_id=${repoId}`),
    enabled: !!skillId && !!repoId,
  });
}

/**
 * Sum of the token sizes of readable attachments, each path once.
 * @param lists Attachment lists; earlier lists win on a repeated path.
 * @returns The total.
 */
function sumTokens(...lists: Pick<ContextAttachment, "path" | "status" | "tokens">[][]): number {
  const seen = new Set<string>();
  let total = 0;
  for (const item of lists.flat()) {
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    if (item.status === "ok") total += item.tokens ?? 0;
  }
  return total;
}

/**
 * Attachments an optimistic save would show: the saved order, reusing what is already known about each path.
 * @param paths The saved paths, in attach order.
 * @param previous Attachments before the save.
 * @param documents Documents of the repo list, if loaded.
 * @returns The attachments for the new paths.
 */
function optimisticAttached(
  paths: string[],
  previous: ContextAttachment[],
  documents: ContextDocument[] | undefined,
): ContextAttachment[] {
  const known = new Map(previous.map((a) => [a.path, a]));
  const listed = new Map((documents ?? []).map((d) => [d.path, d]));
  return paths.map((path): ContextAttachment => {
    const existing = known.get(path);
    if (existing) return existing;
    const doc = listed.get(path);
    if (!doc) return { path, type: null, tokens: null, status: "ok" };
    return { path, type: doc.type, tokens: doc.tokens, status: doc.status === "ok" ? "ok" : "missing" };
  });
}

/** Owner kinds that carry attachments. */
type OwnerKind = "agent" | "skill";

/** Cached owner context, agent or skill. */
type OwnerContext = AgentContext | SkillContext;

/**
 * @param kind Owner kind.
 * @param ownerId Owner id.
 * @param repoId Repository id.
 * @returns The query key of the owner's context.
 */
function ownerKey(kind: OwnerKind, ownerId: string | null | undefined, repoId: string | null | undefined): QueryKey {
  return kind === "agent" ? projectContextKeys.agent(ownerId, repoId) : projectContextKeys.skill(ownerId, repoId);
}

/**
 * Replace the whole attachment list of (owner, repo). Optimistic, rolled back when the API refuses;
 * saves of one (owner, repo) go out one at a time through the mutation `scope`, so the stored list
 * equals the later save. The global mutation cache toasts the error.
 * @param kind Owner kind.
 * @param ownerId Owner id.
 * @param repoId Repository id.
 * @returns The save mutation taking the full list of paths in attach order.
 */
function useSaveContext(kind: OwnerKind, ownerId: string | null | undefined, repoId: string | null | undefined) {
  const qc = useQueryClient();
  const key = ownerKey(kind, ownerId, repoId);
  const mutationKey = ["project-context", "save", kind, ownerId, repoId] as const;
  return useMutation({
    mutationKey,
    scope: { id: `context-${kind}-${ownerId}-${repoId}` },
    mutationFn: (paths: string[]) =>
      api.put<OwnerContext>(`/${kind}s/${ownerId}/context`, { repo_id: repoId, paths }),
    onMutate: async (paths) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<OwnerContext>(key);
      if (previous) {
        const documents = qc.getQueryData<ContextDocumentList>(projectContextKeys.list(repoId))?.documents;
        const attached = optimisticAttached(paths, previous.attached, documents);
        const inherited = "inherited" in previous ? previous.inherited : [];
        qc.setQueryData<OwnerContext>(key, {
          ...previous,
          attached,
          total_tokens: sumTokens(attached, inherited),
        });
      }
      return { previous };
    },
    onError: (_err, _paths, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSuccess: (saved) => {
      if (qc.isMutating({ mutationKey }) <= 1) qc.setQueryData(key, saved);
      void qc.invalidateQueries({ queryKey: projectContextKeys.list(repoId) });
      if (kind === "skill") void qc.invalidateQueries({ queryKey: projectContextKeys.agentAll });
    },
  });
}

/**
 * @param agentId Agent id, or null.
 * @param repoId Repository id.
 * @returns The mutation saving the agent's attachments for the repo.
 */
export function useSaveAgentContext(agentId: string | null | undefined, repoId: string | null | undefined) {
  return useSaveContext("agent", agentId, repoId);
}

/**
 * @param skillId Skill id, or null.
 * @param repoId Repository id.
 * @returns The mutation saving the skill's attachments for the repo.
 */
export function useSaveSkillContext(skillId: string | null | undefined, repoId: string | null | undefined) {
  return useSaveContext("skill", skillId, repoId);
}

/**
 * Whether a cached query belongs to a repo.
 * @param key The query key.
 * @param repoId Repository id.
 * @returns True for the list, document and owner context queries of that repo.
 */
function isRepoContextKey(key: QueryKey, repoId: string): boolean {
  if (key[0] !== projectContextKeys.all[0]) return false;
  return key[1] === "agent" || key[1] === "skill" ? key[3] === repoId : key[2] === repoId;
}

/**
 * Refetch everything cached for a repo's project context.
 * @param qc The query client.
 * @param repoId Repository id.
 * @returns Resolves once the matching queries were invalidated.
 */
function invalidateRepoContext(qc: QueryClient, repoId: string) {
  return qc.invalidateQueries({ predicate: (q) => isRepoContextKey(q.queryKey, repoId) });
}

/**
 * Resync the repo (fetch latest + incremental reindex), wait for the index to advance, then reload the
 * document list and the attachment contexts of that repo.
 * @param repoId Repository id.
 * @returns `start` plus the request and wait state (`timedOut` after the two minute cap).
 */
export function useContextResync(repoId: string | null | undefined) {
  const qc = useQueryClient();
  const resync = useResyncRepoIntel(repoId);
  const { mutate } = resync;
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const waiting = startedAt !== null;
  const status = useRepoIntelStatus(waiting ? repoId : null, waiting);

  const start = useCallback(() => {
    setTimedOut(false);
    setStartedAt(Date.now());
    mutate(undefined, { onError: () => setStartedAt(null) });
  }, [mutate]);

  useEffect(() => {
    if (startedAt === null || !repoId || !isResyncSettled(status.data, startedAt)) return;
    void invalidateRepoContext(qc, repoId);
    setStartedAt(null);
  }, [status.data, startedAt, repoId, qc]);

  useEffect(() => {
    if (startedAt === null) return;
    const timer = setTimeout(() => {
      setTimedOut(true);
      setStartedAt(null);
      if (repoId) void invalidateRepoContext(qc, repoId);
    }, RESYNC_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [startedAt, repoId, qc]);

  return { start, isPending: resync.isPending, isWaiting: waiting, isError: resync.isError, timedOut };
}

/**
 * Rescan the clone as it is: no git or GitHub call, only a fresh read of the repo's documents. The answer
 * replaces the cached document list at once; the document previews and the attachment contexts of that repo
 * are refetched. The global mutation cache toasts a failure and the cache stays as it was.
 * @returns The rescan mutation taking the repository id.
 */
export function useContextRescan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.post<ContextDocumentList>(`/repos/${repoId}/context/reindex`),
    onSuccess: async (list, repoId) => {
      await qc.cancelQueries({ queryKey: projectContextKeys.list(repoId) });
      qc.setQueryData(projectContextKeys.list(repoId), list);
      void qc.invalidateQueries({
        predicate: (q) => isRepoContextKey(q.queryKey, repoId) && q.queryKey[1] !== "list",
      });
    },
  });
}
