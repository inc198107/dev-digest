/**
 * hooks/eval.ts — React Query hooks over the SPEC-05 eval pipeline.
 *
 * Routes:
 * - GET  /agents/:id/eval-cases        list of an agent's cases
 * - GET  /eval-cases/:id               one case
 * - POST /findings/:id/eval-case       create a case from a finding
 * - PUT  /eval-cases/:id               save a case
 * - POST /eval-cases/:id/confirm       activate a draft case
 * - DELETE /eval-cases/:id             delete a case
 * - POST /agents/:id/eval-runs         start a run (optionally one case)
 * - GET  /agents/:id/eval-runs         run history, headline, deltas, trend
 * - GET  /eval-runs/:id                one run with per-case results
 * - POST /eval-runs/:id/cancel         cancel a running run
 * - PUT  /eval-runs/:id/verdicts       store or clear a pair verdict
 * - GET  /eval-runs/compare?old=&new=  compare two runs
 * - GET  /evals/dashboard              all agents + recent runs
 *
 * Runs are polled every 3 s while any of them is `running`.
 */
"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import type {
  EvalCase,
  EvalCaseInput,
  EvalCaseSummary,
  EvalCompare,
  EvalDashboard,
  EvalRunDetail,
  EvalRunHistory,
  EvalRunRecord,
  EvalVerdictBody,
} from "@devdigest/shared";

/** Poll period while a run is `running`. */
export const EVAL_POLL_MS = 3000;

/** Query keys of the eval domain. */
export const evalKeys = {
  all: ["eval"] as const,
  cases: (agentId: string) => ["eval", "cases", agentId] as const,
  case: (id: string) => ["eval", "case", id] as const,
  runs: (agentId: string) => ["eval", "runs", agentId] as const,
  run: (id: string) => ["eval", "run", id] as const,
  dashboard: () => ["eval", "dashboard"] as const,
  compare: (oldId: string, newId: string) => ["eval", "compare", oldId, newId] as const,
};

/**
 * @param err The mutation error.
 * @returns True for a 4xx ApiError or a `config_error`: the caller shows it inline (SPEC-05 AC-141).
 */
export function isInlineEvalError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return err.code === "config_error" || (err.status >= 400 && err.status < 500);
}

/**
 * @param err The mutation error of "create case from finding".
 * @returns Same as {@link isInlineEvalError} but a 404 still toasts (SPEC-05 AC-150).
 */
export function isInlineCreateCaseError(err: unknown): boolean {
  if (err instanceof ApiError && err.status === 404) return false;
  return isInlineEvalError(err);
}

const INLINE_META = { skipToast: isInlineEvalError };

/**
 * @param agentId The agent, or null/undefined to stay idle.
 * @returns Draft and active cases of the agent, newest first.
 */
export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.cases(agentId ?? ""),
    queryFn: () => api.get<EvalCaseSummary[]>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

/**
 * @param id The case id, or null to stay idle.
 * @returns One full case; a 404 is not retried so the caller shows "not found" at once.
 */
export function useEvalCase(id: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.case(id ?? ""),
    queryFn: () => api.get<EvalCase>(`/eval-cases/${id}`),
    enabled: !!id,
    retry: false,
  });
}

/**
 * Run history of an agent. When a polled `running` run reaches a terminal status, the case list,
 * the open case and the dashboard are invalidated: they carry each case's last result and the
 * latest runs, and nothing else refetches them once the run ends (SPEC-05 AC-26, AC-52, AC-125).
 * @param agentId The agent, or null/undefined to stay idle.
 * @returns Run history; polled every 3 s while a run is `running` (SPEC-05 AC-73).
 */
export function useEvalRuns(agentId: string | null | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: evalKeys.runs(agentId ?? ""),
    queryFn: () => api.get<EvalRunHistory>(`/agents/${agentId}/eval-runs`),
    enabled: !!agentId,
    refetchInterval: (q) =>
      q.state.data?.runs.some((r) => r.status === "running") ? EVAL_POLL_MS : false,
  });
  const running = query.data?.runs.some((r) => r.status === "running") ?? false;
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running && agentId) {
      qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      qc.invalidateQueries({ queryKey: ["eval", "case"] });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard() });
    }
    wasRunning.current = running;
  }, [running, agentId, qc]);
  return query;
}

/**
 * @param agentId The agent.
 * @returns The agent's `running` run from the history, or null.
 */
export function useActiveEvalRun(agentId: string | null | undefined): EvalRunRecord | null {
  const { data } = useEvalRuns(agentId);
  return data?.runs.find((r) => r.status === "running") ?? null;
}

/**
 * @param id The run id, or null to stay idle.
 * @returns One run with results; polled every 3 s while `running`.
 */
export function useEvalRun(id: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.run(id ?? ""),
    queryFn: () => api.get<EvalRunDetail>(`/eval-runs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.status === "running" ? EVAL_POLL_MS : false),
  });
}

/** @returns The eval dashboard; polled every 3 s while a recent run is `running`. */
export function useEvalDashboard() {
  return useQuery({
    queryKey: evalKeys.dashboard(),
    queryFn: () => api.get<EvalDashboard>("/evals/dashboard"),
    refetchInterval: (q) =>
      q.state.data?.recent_runs.some((r) => r.status === "running") ? EVAL_POLL_MS : false,
  });
}

/**
 * @param oldId The earlier run id, or null.
 * @param newId The later run id, or null.
 * @returns The comparison; idle until both ids are set.
 */
export function useEvalCompare(oldId: string | null | undefined, newId: string | null | undefined) {
  return useQuery({
    queryKey: evalKeys.compare(oldId ?? "", newId ?? ""),
    queryFn: () =>
      api.get<EvalCompare>(
        `/eval-runs/compare?old=${encodeURIComponent(oldId ?? "")}&new=${encodeURIComponent(newId ?? "")}`,
      ),
    enabled: !!oldId && !!newId,
    retry: false,
  });
}

/**
 * Create a case from a finding. `mutate(findingId)`. Refreshes the PR reviews (the
 * finding gets `eval_case_id`) and the agent's case list (SPEC-05 AC-19).
 * @returns The mutation; 404 toasts, other 4xx stay inline (SPEC-05 AC-141, AC-150).
 */
export function useCreateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (findingId: string) => api.post<EvalCase>(`/findings/${findingId}/eval-case`),
    meta: { skipToast: isInlineCreateCaseError },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["reviews"] });
      qc.invalidateQueries({ queryKey: evalKeys.cases(data.agent_id) });
    },
  });
}

/**
 * Save a case. `mutate({ id, input })`.
 * @returns The mutation; caches the saved case and refreshes the agent's list (SPEC-05 AC-47).
 */
export function useUpdateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: EvalCaseInput }) =>
      api.put<EvalCase>(`/eval-cases/${id}`, input),
    meta: INLINE_META,
    onSuccess: (data) => {
      qc.setQueryData(evalKeys.case(data.id), data);
      qc.invalidateQueries({ queryKey: evalKeys.cases(data.agent_id) });
    },
  });
}

/**
 * Activate a draft. `mutate(id)`.
 * @returns The mutation; caches the case and refreshes the agent's list.
 */
export function useConfirmEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<EvalCase>(`/eval-cases/${id}/confirm`),
    meta: INLINE_META,
    onSuccess: (data) => {
      qc.setQueryData(evalKeys.case(data.id), data);
      qc.invalidateQueries({ queryKey: evalKeys.cases(data.agent_id) });
    },
  });
}

/**
 * Delete a case. `mutate({ id, agentId })`.
 * @returns The mutation; the FindingCard gets its action back (SPEC-05 AC-19, AC-29).
 */
export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string; agentId: string }) => api.del<void>(`/eval-cases/${id}`),
    meta: INLINE_META,
    onSuccess: (_d, { id, agentId }) => {
      qc.invalidateQueries({ queryKey: ["reviews"] });
      qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      qc.removeQueries({ queryKey: evalKeys.case(id) });
    },
  });
}

/**
 * Start a run. `mutate({ caseIds? })`: no ids sends no body (SPEC-05 AC-54), one id
 * sends `{ case_ids: [id] }` (SPEC-05 AC-55).
 * @param agentId The agent to run.
 * @returns The mutation; refreshes runs, cases and the dashboard.
 */
export function useStartEvalRun(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ caseIds }: { caseIds?: string[] } = {}) =>
      caseIds && caseIds.length > 0
        ? api.post<EvalRunRecord>(`/agents/${agentId}/eval-runs`, { case_ids: caseIds })
        : api.post<EvalRunRecord>(`/agents/${agentId}/eval-runs`),
    meta: INLINE_META,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.cases(agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard() });
    },
  });
}

/**
 * Cancel a running run. `mutate(runId)`.
 * @returns The mutation; refreshes runs, the run and the dashboard.
 */
export function useCancelEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.post<EvalRunRecord>(`/eval-runs/${runId}/cancel`),
    meta: INLINE_META,
    onSuccess: (data, runId) => {
      qc.invalidateQueries({ queryKey: evalKeys.runs(data.agent_id) });
      qc.invalidateQueries({ queryKey: evalKeys.run(runId) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard() });
    },
  });
}

/**
 * Store or clear a pair verdict. `mutate(body)`.
 * @param runId The run the verdict belongs to.
 * @returns The mutation; caches the returned run detail (SPEC-05 AC-99, AC-100, AC-104).
 */
export function useSetEvalVerdict(runId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: EvalVerdictBody) =>
      api.put<EvalRunDetail>(`/eval-runs/${runId}/verdicts`, body),
    meta: INLINE_META,
    onSuccess: (data) => {
      qc.setQueryData(evalKeys.run(runId), data);
      qc.invalidateQueries({ queryKey: evalKeys.runs(data.agent_id) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard() });
    },
  });
}
