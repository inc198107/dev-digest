"use client";

import React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { useAgents } from "@/lib/hooks/agents";
import { useCiRefreshOnMount, useCiRuns } from "@/lib/hooks/ci";
import { agoSince } from "@/lib/relative-time";
import { API_KEYS_HREF, CiRunDrawer, CiRunsTable, formatRunTime, isTokenMissing } from "@/components/ci-runs";
import {
  AGENTS_HREF,
  RANGES,
  STATUS_FILTERS,
  buildUrl,
  parseFilters,
  repoOptions,
  toRunsParams,
  type RunsFilters,
} from "./helpers";
import { styles } from "./styles";

/**
 * The /ci-runs page body: header with Refresh, URL-backed filters, refresh problems, the runs
 * table with its details drawer, and the empty/error states. Refreshes GitHub once on open and
 * on the Refresh button only (no polling).
 * @returns The view.
 */
export function CiRunsView() {
  const t = useTranslations("ci");
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = parseFilters(searchParams ?? new URLSearchParams());
  const [selected, setSelected] = React.useState<CiRun | null>(null);

  const agents = useAgents();
  const refresh = useCiRefreshOnMount(null);
  const runs = useCiRuns(toRunsParams(filters));

  const pages = runs.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const first = pages[0];
  const hasRuns = first?.workspace_has_runs ?? false;
  const hasInstallations = first?.workspace_has_installations ?? false;
  const repos = repoOptions(items, filters.repo);
  const refreshErrors = refresh.result?.errors ?? [];
  const tokenMissing = isTokenMissing(refresh.error);
  const refreshedAgo = refresh.result ? agoSince(refresh.result.refreshed_at, new Date()) : null;
  const refreshedAt = refreshedAgo ? t(`common.ago.${refreshedAgo.unit}`, { count: refreshedAgo.count }) : null;

  /**
   * Writes a changed filter to the URL; the query key change loads the first page (AC-159).
   * @param patch Filter fields to change.
   */
  const setFilters = (patch: Partial<RunsFilters>) => {
    router.replace(buildUrl({ ...filters, ...patch }));
  };

  const filterBar = (
    <div style={styles.filters}>
      <label style={styles.filter}>
        {t("runs.filters.agent")}
        <select
          style={styles.select}
          value={filters.agent ?? ""}
          onChange={(e) => setFilters({ agent: e.target.value || null })}
        >
          <option value="">{t("runs.filters.allAgents")}</option>
          {(agents.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label style={styles.filter}>
        {t("runs.filters.repo")}
        <select
          style={styles.select}
          value={filters.repo ?? ""}
          onChange={(e) => setFilters({ repo: e.target.value || null })}
        >
          <option value="">{t("runs.filters.allRepos")}</option>
          {repos.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <label style={styles.filter}>
        {t("runs.filters.status")}
        <select
          style={styles.select}
          value={filters.status ?? ""}
          onChange={(e) => setFilters({ status: (e.target.value || null) as RunsFilters["status"] })}
        >
          <option value="">{t("runs.filters.allStatuses")}</option>
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {t(`status.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <label style={styles.filter}>
        {t("runs.filters.range")}
        <select
          style={styles.select}
          value={filters.range}
          onChange={(e) => setFilters({ range: e.target.value as RunsFilters["range"] })}
        >
          {RANGES.map((r) => (
            <option key={r} value={r}>
              {t(`runs.range.${r}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  let body: React.ReactNode;
  if (runs.isError) {
    body = <ErrorState title={t("runs.listError")} onRetry={() => void runs.refetch()} />;
  } else if (!runs.isLoading && items.length === 0 && !hasRuns) {
    body = hasInstallations ? (
      <EmptyState icon="Workflow" title={t("runs.emptyTitle")} body={t("runs.emptyInstalledBody")} />
    ) : (
      <EmptyState
        icon="Workflow"
        title={t("runs.emptyTitle")}
        body={
          <>
            <span>{t("runs.emptyBody")}</span>{" "}
            <Link href={AGENTS_HREF} style={styles.link}>
              {t("runs.emptyAction")}
            </Link>
          </>
        }
      />
    );
  } else if (!runs.isLoading && items.length === 0) {
    body = <EmptyState icon="Search" title={t("runs.noMatch")} />;
  } else {
    body = (
      <CiRunsTable
        runs={items}
        loading={runs.isLoading}
        hasMore={runs.hasNextPage}
        loadingMore={runs.isFetchingNextPage}
        onLoadMore={() => void runs.fetchNextPage()}
        onOpen={setSelected}
      />
    );
  }

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <div>
          <h1 style={styles.h1}>{t("runs.title")}</h1>
          <p style={styles.subtitle}>{t("runs.subtitle")}</p>
        </div>
        <div style={styles.headerRight}>
          {refreshedAt && <span style={styles.muted}>{t("common.lastRefreshed", { time: refreshedAt })}</span>}
          <Button kind="secondary" icon="RefreshCw" disabled={refresh.isRefreshing} onClick={refresh.refresh}>
            {refresh.isRefreshing ? t("common.refreshing") : t("common.refresh")}
          </Button>
        </div>
      </div>

      {filterBar}

      {tokenMissing ? (
        <div style={styles.notice} role="alert">
          <span>
            {t("common.tokenMissingRuns")}{" "}
            <Link href={API_KEYS_HREF} style={styles.link}>
              {t("common.apiKeysLink")}
            </Link>
          </span>
        </div>
      ) : refresh.error ? (
        <div style={styles.notice} role="alert">
          <span>{t("common.refreshFailed")}</span>
          <Button kind="secondary" size="sm" onClick={refresh.refresh}>
            {t("common.retry")}
          </Button>
        </div>
      ) : refreshErrors.length > 0 ? (
        <div style={styles.notice} role="alert">
          <ul style={styles.noticeList}>
            {refreshErrors.map((e) => (
              <li key={e.repo}>
                {e.code === "rate_limited" && e.retry_at
                  ? `${e.repo}: ${t("common.rateLimited", { time: formatRunTime(e.retry_at) ?? e.retry_at })}`
                  : t("common.refreshError", { repo: e.repo, message: e.message })}
              </li>
            ))}
          </ul>
          <Button kind="secondary" size="sm" onClick={refresh.refresh}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}

      {body}

      {selected && <CiRunDrawer run={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
