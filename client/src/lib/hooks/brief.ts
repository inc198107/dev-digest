/* hooks/brief.ts — React Query hooks for the PR Why + Risk brief. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { isRateLimited } from "../computed-time";
import type { PrBriefRecord, PrBriefState } from "@devdigest/shared";

/** Poll interval while the server reports a generation in flight. */
const GENERATING_POLL_MS = 4000;

/**
 * Query key of a PR brief.
 * @param prId PR row uuid.
 * @returns The cache key.
 */
export const briefKey = (prId: string | null | undefined) => ["pr-brief", prId] as const;

/**
 * Stored brief of a PR and whether a generation is in flight. A plain GET never generates.
 * @param prId PR row uuid, or null while it is unresolved.
 * @returns The query; polls every 4 s while `generating` is true.
 */
export function usePrBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKey(prId),
    queryFn: () => api.get<PrBriefState>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    refetchInterval: (q) => (q.state.data?.generating ? GENERATING_POLL_MS : false),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * Generate (or regenerate) the brief of a PR; the answer replaces the cached state.
 * @param prId PR row uuid.
 * @param opts `rateLimitMessage`: toast text for a 429, passed in by the component.
 * @returns The mutation.
 */
export function useGenerateBrief(prId: string, opts: { rateLimitMessage: string }) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrBriefRecord>(`/pulls/${prId}/brief`),
    onSuccess: (record) => {
      qc.setQueryData<PrBriefState>(briefKey(prId), { brief: record, generating: false });
    },
    meta: {
      errorMessage: (err: unknown) => (isRateLimited(err) ? opts.rateLimitMessage : null),
    },
  });
}
