/* hooks/intent.ts — React Query hooks for the PR intent (what the PR is meant to do). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrIntentRecord } from "@devdigest/shared";

/** Intent stays valid until the user recomputes it or the PR head changes (server flags `stale`). */
const INTENT_STALE_TIME_MS = 10 * 60 * 1000;

/**
 * Intent of a PR; the server computes it lazily on the first GET.
 * @param prId PR row uuid, or null while it is unresolved.
 * @param enabled Pass true only once the PR detail has loaded (`pr_files` is filled by `GET /pulls/:id`).
 */
export function usePrIntent(prId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["pr-intent", prId],
    queryFn: () => api.get<PrIntentRecord>(`/pulls/${prId}/intent`),
    enabled: !!prId && enabled,
    /** An LLM-backed lazy GET must not be retried automatically. */
    retry: false,
    staleTime: INTENT_STALE_TIME_MS,
    refetchOnWindowFocus: false,
  });
}

/** Force a fresh intent computation for a PR (rate-limited on the server, may answer 429). */
export function useRecomputeIntent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prId: string) => api.post<PrIntentRecord>(`/pulls/${prId}/intent/recompute`),
    onSuccess: (data, prId) => {
      qc.setQueryData(["pr-intent", prId], data);
    },
  });
}
