/** hooks/blast.ts — React Query hooks for the PR blast radius (what a PR can break downstream). */
"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { useRepoIntelStatus, useResyncRepoIntel, type RepoIntelState } from "./repo-intel";
import type { BlastRadius } from "@devdigest/shared";

/** A blast map stays valid for five minutes; a new head sha gets its own cache key. */
const BLAST_STALE_TIME_MS = 5 * 60 * 1000;

/** Longest wait for a resync to land a new index row before the UI stops polling (two minutes). */
const RESYNC_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Blast radius of a PR; computed on the server from the persistent repo-intel index (no LLM).
 * @param prId PR row uuid, or null while it is unresolved.
 * @param headSha PR head sha; part of the cache key so a new head triggers a new request.
 * @param enabled Pass true only once the PR detail has loaded (`pr_files` is filled by `GET /pulls/:id`).
 * @returns The React Query result holding the `BlastRadius`.
 */
export function usePrBlast(prId: string | null | undefined, headSha: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["pr-blast", prId, headSha],
    queryFn: () => api.get<BlastRadius>(`/pulls/${prId}/blast`),
    enabled: !!prId && enabled,
    retry: 1,
    staleTime: BLAST_STALE_TIME_MS,
    refetchOnWindowFocus: false,
  });
}

/**
 * Whether a resync that started at `startedAtMs` has written a new index row.
 * @param state Current index state, if loaded.
 * @param startedAtMs Epoch ms when the resync was requested.
 * @returns True once `updatedAt` is at or after the start (an unparseable value never settles).
 */
export function isResyncSettled(state: Pick<RepoIntelState, "updatedAt"> | null | undefined, startedAtMs: number): boolean {
  if (!state) return false;
  const updated = Date.parse(state.updatedAt);
  return !Number.isNaN(updated) && updated >= startedAtMs;
}

/**
 * Resync the repo index and reload the blast map once the index has advanced.
 * @param repoId Repo uuid.
 * @param prId PR row uuid whose `["pr-blast", prId]` queries are invalidated on completion.
 * @returns `start` plus the request and wait state (`timedOut` after the two minute cap).
 */
export function useBlastResync(repoId: string | null | undefined, prId: string | null | undefined) {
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
    if (startedAt === null || !isResyncSettled(status.data, startedAt)) return;
    qc.invalidateQueries({ queryKey: ["pr-blast", prId] });
    setStartedAt(null);
  }, [status.data, startedAt, prId, qc]);

  useEffect(() => {
    if (startedAt === null) return;
    const timer = setTimeout(() => {
      setTimedOut(true);
      setStartedAt(null);
    }, RESYNC_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [startedAt]);

  return { start, isPending: resync.isPending, isWaiting: waiting, isError: resync.isError, timedOut };
}
