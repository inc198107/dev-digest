/* hooks/multi-agent.ts — React Query hooks for multi-agent review runs (SPEC-06). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type { AgentRunEstimate, MultiAgentCancelResult, MultiAgentRun } from "@devdigest/shared";

/** Poll period of a running multi-agent run, in ms (AC-93, D11). */
export const MULTI_AGENT_POLL_MS = 2000;

/** Query keys of the multi-agent feature. */
export const multiAgentKeys = {
  all: ["multi-agent-run"] as const,
  run: (id: string | null | undefined) => ["multi-agent-run", id] as const,
  estimates: ["agent-run-estimates"] as const,
};

/**
 * Retry policy: a missing run (404) is final, anything else retries once.
 * @param failureCount How many attempts already failed.
 * @param error The last error.
 * @returns Whether to retry.
 */
function retryUnlessNotFound(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status === 404) return false;
  return failureCount < 1;
}

/**
 * One multi-agent run with its per-agent columns; polls every 2 s while `running`.
 * @param runId The multi-agent run id, or null when none is selected.
 * @returns The TanStack query result.
 */
export function useMultiAgentRun(runId: string | null | undefined) {
  return useQuery({
    queryKey: multiAgentKeys.run(runId),
    queryFn: () => api.get<MultiAgentRun>(`/multi-agent-runs/${encodeURIComponent(runId ?? "")}`),
    enabled: !!runId,
    retry: retryUnlessNotFound,
    refetchInterval: (query) => (query.state.data?.status === "running" ? MULTI_AGENT_POLL_MS : false),
  });
}

/**
 * Per-agent cost and time estimates for the run picker.
 * @returns The TanStack query result.
 */
export function useRunEstimates() {
  return useQuery({
    queryKey: multiAgentKeys.estimates,
    queryFn: () => api.get<AgentRunEstimate[]>("/agents/run-estimates"),
  });
}

/**
 * Cancel every unfinished column of a multi-agent run ("Cancel all").
 * @returns The mutation; it refreshes the run on success.
 */
export function useCancelMultiAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) =>
      api.post<MultiAgentCancelResult>(`/multi-agent-runs/${encodeURIComponent(runId)}/cancel`),
    onSuccess: (_d, runId) => qc.invalidateQueries({ queryKey: multiAgentKeys.run(runId) }),
  });
}
