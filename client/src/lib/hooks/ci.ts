/* hooks/ci.ts — React Query hooks for Export to CI and CI runs.
   Imported directly (`@/lib/hooks/ci`), not through the hooks barrel. No polling anywhere:
   runs refresh only on mount, on the Refresh button and after an install. */
"use client";

import { useEffect, useRef } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ApiError, api, apiFetchBlob } from "../api";
import type {
  AgentCiState,
  CiExport,
  CiExportInputBody,
  CiExportPreview,
  CiPreviewFile,
  CiRefreshResult,
  CiRepoCheck,
  CiRunsPage,
  CiRunsQuery,
} from "@devdigest/shared";

/** Page size of the CI runs list. */
const CI_RUNS_PAGE_SIZE = 50;

/** Filters of the CI runs list; the cursor and page size are managed by the hook. */
export type CiRunsParams = Partial<Pick<CiRunsQuery, "agent_id" | "repo" | "status" | "range">>;

/** Query keys of the CI feature. */
export const ciKeys = {
  all: ["ci"] as const,
  repoCheck: (agentId: string, repo: string | null) => ["ci", "repo-check", agentId, repo] as const,
  preview: (agentId: string, input: CiExportInputBody | null) => ["ci", "preview", agentId, input] as const,
  agentState: (agentId: string) => ["ci", "agent", agentId] as const,
  runs: (params: CiRunsParams) => ["ci", "runs", params] as const,
};

/**
 * True for an expected 4xx answer, which the UI renders inline instead of as a toast.
 * @param err The mutation error.
 * @returns Whether the error is a 4xx ApiError.
 */
function isClientError(err: unknown): boolean {
  return err instanceof ApiError && err.status >= 400 && err.status < 500;
}

/**
 * Checks a target repository before export.
 * @param agentId Agent uuid.
 * @param repo `owner/name`, or null while the field is not valid yet.
 * @returns The query; disabled while `repo` is null.
 */
export function useCiRepoCheck(agentId: string, repo: string | null) {
  return useQuery({
    queryKey: ciKeys.repoCheck(agentId, repo),
    queryFn: () =>
      api.get<CiRepoCheck>(
        `/ci/repo-check?${new URLSearchParams({ repo: repo ?? "", agent_id: agentId }).toString()}`
      ),
    enabled: repo !== null,
    retry: false,
  });
}

/**
 * Generates the export preview (a POST used as a query, so it can be cached and debounced by input).
 * @param agentId Agent uuid.
 * @param input Export input, or null while the wizard has no valid target.
 * @returns The query; keeps the previous preview while a new one loads.
 */
export function useCiPreview(agentId: string, input: CiExportInputBody | null) {
  return useQuery({
    queryKey: ciKeys.preview(agentId, input),
    queryFn: () => api.post<CiExportPreview>(`/agents/${agentId}/export-ci/preview`, input),
    enabled: input !== null,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: Infinity,
  });
}

/**
 * Installs the export by opening a pull request. Errors render inline, never as a toast.
 * @param agentId Agent uuid.
 * @returns The mutation (201 → CiExport).
 */
export function useCiInstall(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) => api.post<CiExport>(`/agents/${agentId}/export-ci`, input),
    meta: { skipToast: () => true },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ciKeys.agentState(agentId) });
      void qc.invalidateQueries({ queryKey: ["ci", "runs"] });
    },
  });
}

/**
 * Derives the zip slug from the manifest path `.devdigest/agents/<slug>.yaml` of a preview.
 * @param files Files of the preview.
 * @returns The slug, or `agent` when no manifest is present.
 */
export function ciZipSlug(files: readonly CiPreviewFile[]): string {
  const manifest = files.find((f) => f.kind === "manifest");
  const base = manifest?.path.split("/").pop() ?? "";
  const slug = base.replace(/\.ya?ml$/i, "");
  return slug.length > 0 ? slug : "agent";
}

/** Variables of the zip download. */
export interface CiZipVars {
  input: CiExportInputBody;
  /** Files of the current preview; the slug of the file name comes from the manifest path. */
  files: readonly CiPreviewFile[];
}

/**
 * Downloads the export as `devdigest-ci-<slug>.zip` through a temporary object URL.
 * @param agentId Agent uuid.
 * @returns The mutation; resolves to the downloaded file name.
 */
export function useCiZipDownload(agentId: string) {
  return useMutation({
    mutationFn: async ({ input, files }: CiZipVars): Promise<string> => {
      const blob = await apiFetchBlob(`/agents/${agentId}/export-ci/zip`, {
        method: "POST",
        body: JSON.stringify(input),
      });
      const fileName = `devdigest-ci-${ciZipSlug(files)}.zip`;
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      return fileName;
    },
    meta: { skipToast: isClientError },
  });
}

/**
 * CI state of one agent (installations, freshness, last runs). Reads the DB only, never GitHub.
 * @param agentId Agent uuid.
 * @returns The query.
 */
export function useAgentCiState(agentId: string) {
  return useQuery({
    queryKey: ciKeys.agentState(agentId),
    queryFn: () => api.get<AgentCiState>(`/agents/${agentId}/ci`),
    retry: false,
  });
}

/**
 * CI runs, newest first, paged by cursor.
 * @param params Agent, repository, status and time-range filters.
 * @returns The infinite query; `fetchNextPage` follows `next_cursor`.
 */
export function useCiRuns(params: CiRunsParams) {
  return useInfiniteQuery({
    queryKey: ciKeys.runs(params),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams();
      if (params.agent_id) qs.set("agent_id", params.agent_id);
      if (params.repo) qs.set("repo", params.repo);
      if (params.status) qs.set("status", params.status);
      if (params.range) qs.set("range", params.range);
      qs.set("limit", String(CI_RUNS_PAGE_SIZE));
      if (pageParam) qs.set("cursor", pageParam);
      return api.get<CiRunsPage>(`/ci/runs?${qs.toString()}`);
    },
    getNextPageParam: (last) => last.next_cursor,
    retry: false,
  });
}

/**
 * Re-reads CI results from GitHub. A 4xx (missing token, unknown agent) renders inline.
 * @returns The mutation (`agentId` optional: scope the refresh to one agent).
 */
export function useCiRefresh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (agentId?: string | null) =>
      api.post<CiRefreshResult>("/ci/refresh", agentId ? { agent_id: agentId } : undefined),
    meta: { skipToast: isClientError },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ci", "runs"] });
      void qc.invalidateQueries({ queryKey: ["ci", "agent"] });
    },
  });
}

/**
 * Refreshes CI results exactly once per mount and exposes the same refresh to a button.
 * A ref guards against the double effect of React StrictMode.
 * @param scope Agent uuid to scope the refresh to, or null/undefined for the whole workspace.
 * @returns `refresh` (manual), the last `result`, `isRefreshing` and the `error` of the last attempt.
 */
export function useCiRefreshOnMount(scope?: string | null) {
  const mutation = useCiRefresh();
  const { mutate } = mutation;
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutate(scope ?? null);
  }, [mutate, scope]);

  return {
    refresh: () => mutate(scope ?? null),
    result: mutation.data ?? null,
    isRefreshing: mutation.isPending,
    error: mutation.error,
  };
}
