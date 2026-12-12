"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useEvalDashboard } from "@/lib/hooks/eval";
import { AGENTS_HREF } from "./constants";
import { recentRuns } from "./helpers";
import { s } from "./styles";
import { AgentRow } from "./_components/AgentRow";
import { RecentRuns } from "./_components/RecentRuns";

/**
 * /eval overview: one row per agent plus the most recent runs across agents, with loading,
 * error and empty states (SPEC-05 AC-125..AC-128, AC-133, AC-135, AC-136).
 * @returns The page content inside the app shell.
 */
export function EvalOverview() {
  const t = useTranslations("eval");
  const { data, isLoading, isError, refetch } = useEvalDashboard();

  let body: React.ReactNode;
  if (isLoading) {
    body = (
      <div style={s.skeletons} role="status" aria-label={t("dashboard.loading")}>
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </div>
    );
  } else if (isError || !data) {
    body = <ErrorState body={t("dashboard.loadError")} onRetry={() => refetch()} />;
  } else if (data.agents.length === 0) {
    body = (
      <EmptyState
        icon="Cpu"
        title={t("dashboard.noAgents")}
        body={
          <Link href={AGENTS_HREF} style={s.emptyLink}>
            {t("dashboard.goToAgents")}
          </Link>
        }
      />
    );
  } else {
    body = (
      <>
        <h2 style={s.h2}>{t("dashboard.agentsHeading")}</h2>
        <ul style={s.list}>
          {data.agents.map((a) => (
            <AgentRow key={a.agent_id} agent={a} runs={data.recent_runs} />
          ))}
        </ul>
        <h2 style={s.h2}>{t("dashboard.recentRuns")}</h2>
        <RecentRuns runs={recentRuns(data.recent_runs)} />
      </>
    );
  }

  return (
    <AppShell crumb={[{ label: t("page.crumbSkillsLab") }, { label: t("page.crumbEvalDashboard") }]}>
      <div style={s.page}>
        <h1 style={s.h1}>{t("dashboard.title")}</h1>
        {body}
      </div>
    </AppShell>
  );
}
