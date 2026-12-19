"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton, formatUsd } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RunTraceDrawer } from "@/components/run-trace-drawer";
import { ApiError } from "@/lib/api";
import { useCancelMultiAgentRun, useMultiAgentRun, useRunReview } from "@/lib/hooks";
import { useActiveRepo } from "@/lib/repo-context";
import { formatTokens } from "../../../_lib/format";
import { formatSeconds } from "@/lib/run-estimates";
import { AgentDisagreements } from "../AgentDisagreements";
import { ColumnsView } from "../ColumnsView";
import { TabsView } from "../TabsView";
import { ViewSwitch } from "./_components/ViewSwitch";
import {
  configureBase,
  configureHref,
  isActive,
  resultsHref,
  retryableAgentIds,
  type ResultsView,
} from "./helpers";
import { s } from "./styles";
import { useStatusAnnouncements } from "./useStatusAnnouncements";

/**
 * Results page body of a multi-agent run (SPEC-06 AC-89 to AC-97, AC-106, AC-115, AC-126,
 * AC-133 to AC-139, AC-142, AC-143): header, Columns/Tabs views, disagreements, trace drawer.
 * The run polls every 2 s while it is running (AC-93, via `useMultiAgentRun`).
 * @param props.repoId - repository id from the route
 * @param props.runId - multi-agent run id from the route
 * @param props.initialView - layout from `?view=`
 */
export function MultiAgentResults({
  repoId,
  runId,
  initialView,
}: {
  repoId: string;
  runId: string;
  initialView: ResultsView;
}) {
  const t = useTranslations("runs");
  const router = useRouter();
  const { activeRepo } = useActiveRepo();
  const query = useMultiAgentRun(runId);
  const cancel = useCancelMultiAgentRun();
  const retry = useRunReview();
  const [view, setView] = React.useState<ResultsView>(initialView);
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const [focusRequest, setFocusRequest] = React.useState<{ groupId: string; nonce: number } | null>(null);
  const [traceRunId, setTraceRunId] = React.useState<string | null>(null);
  const [live, setLive] = React.useState("");
  const run = query.data;
  useStatusAnnouncements(run, setLive);

  const crumb = [{ label: activeRepo?.full_name ?? repoId, mono: true }, { label: t("results.title") }];
  const toConfigure = (
    <Link href={configureBase(repoId)} style={s.link}>
      {t("results.toConfigure")}
    </Link>
  );

  if (query.isPending) {
    return (
      <AppShell crumb={crumb}>
        <div role="status" style={s.page}>
          <span style={s.srOnly}>{t("results.loading")}</span>
          <Skeleton height={160} />
        </div>
      </AppShell>
    );
  }
  if (query.error instanceof ApiError && query.error.status === 404) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.center}>
          <p style={s.title}>{t("results.notFound")}</p>
          {toConfigure}
        </div>
      </AppShell>
    );
  }
  if (!run) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState title={t("results.loadError")} onRetry={() => void query.refetch()} />
      </AppShell>
    );
  }
  if (run.columns.length === 0) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.center}>
          <p style={s.title}>{t("results.noRunsLeft")}</p>
          {toConfigure}
        </div>
      </AppShell>
    );
  }

  const running = run.status === "running";
  const retryIds = running ? [] : retryableAgentIds(run.columns);
  const hasActive = run.columns.some((c) => isActive(c.status));
  const traceColumn = run.columns.find((c) => c.run_id === traceRunId);
  const wallClock = running
    ? t("results.meta.running")
    : run.wall_clock_ms === null
      ? t("results.meta.unknown")
      : t("results.meta.wallClock", { seconds: formatSeconds(run.wall_clock_ms) });
  const meta = [
    `#${run.pr_number} ${run.pr_title}`,
    t("results.meta.agents", { count: run.agent_count }),
    wallClock,
    t("results.meta.tokens", { tokens: formatTokens(run.total_tokens) }),
    formatUsd(run.total_cost_usd),
  ].join(" · ");

  /**
   * Switch the layout and keep it in the URL.
   * @param next - the chosen layout
   */
  const changeView = (next: ResultsView) => {
    setView(next);
    router.replace(resultsHref(repoId, runId, next));
  };

  /**
   * Handle an "Also flagged by" chip: show the group if the filter hides it, then ask for focus.
   * @param groupId - id of the group to reveal
   */
  const showGroup = (groupId: string) => {
    const group = run.groups.find((g) => g.id === groupId);
    if (onlyConflicts && group && !group.is_conflict) setOnlyConflicts(false);
    setFocusRequest((prev) => ({ groupId, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  /** Start a review of the failed agents, linked to this run, and open its results page. */
  const retryFailed = () => {
    retry.mutate(
      { prId: run.pr_id, agentIds: retryIds, retryOf: run.id },
      {
        onSuccess: (res) =>
          router.push(
            res.multi_agent_run_id
              ? resultsHref(run.repo_id, res.multi_agent_run_id)
              : `/repos/${encodeURIComponent(run.repo_id)}/pulls/${run.pr_number}?tab=findings`,
          ),
      },
    );
  };

  /** Cancel every unfinished agent run and announce how many were cancelled. */
  const cancelAll = () => {
    cancel.mutate(run.id, { onSuccess: (res) => setLive(t("results.cancelled", { count: res.cancelled })) });
  };

  const shared = { run, onViewTrace: setTraceRunId, onShowGroup: showGroup };
  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <header style={s.header}>
          <div style={s.titleRow}>
            <h1 style={s.title}>{t("results.title")}</h1>
            <div style={s.toolbar}>
              <ViewSwitch value={view} onChange={changeView} />
              <Button kind="secondary" size="sm" onClick={() => router.push(configureHref(run.repo_id, run.pr_number, run.columns))}>
                {t("results.configureRun")}
              </Button>
              {retryIds.length > 0 && (
                <Button kind="secondary" size="sm" loading={retry.isPending} onClick={retryFailed}>
                  {t("results.retryFailed", { count: retryIds.length })}
                </Button>
              )}
              {hasActive && (
                <Button kind="secondary" size="sm" loading={cancel.isPending} onClick={cancelAll}>
                  {t("results.cancelAll")}
                </Button>
              )}
            </div>
          </div>
          <p style={s.subtitle}>{t("results.subtitle", { count: run.columns.length })}</p>
          <p style={s.meta}>{meta}</p>
          {run.retry_of_id && (
            <p style={s.retryOf}>
              {t("results.retryOf")}{" "}
              <Link href={resultsHref(run.repo_id, run.retry_of_id)} style={s.link}>
                {t("results.retryOfLink")}
              </Link>
            </p>
          )}
        </header>
        <div role="status" aria-live="polite" style={s.srOnly}>
          {live}
        </div>
        <section aria-labelledby="ma-results-heading">
          <h2 id="ma-results-heading" style={s.srOnly}>
            {t("results.agentsHeading")}
          </h2>
          {view === "columns" ? <ColumnsView {...shared} /> : <TabsView {...shared} />}
        </section>
        <AgentDisagreements
          run={run}
          onlyConflicts={onlyConflicts}
          onOnlyConflictsChange={setOnlyConflicts}
          focusRequest={focusRequest}
        />
        {traceColumn && (
          <RunTraceDrawer
            key={traceColumn.run_id}
            runId={traceColumn.run_id}
            agentName={traceColumn.agent_name ?? t("deletedAgent")}
            prNumber={run.pr_number}
            findings={traceColumn.findings}
            running={isActive(traceColumn.status)}
            onClose={() => setTraceRunId(null)}
          />
        )}
      </div>
    </AppShell>
  );
}
