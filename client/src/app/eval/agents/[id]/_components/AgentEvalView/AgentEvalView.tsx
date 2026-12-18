"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, SelectInput, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { EvalKpiCards, EvalRunConfirmDialog, EvalRunProgress } from "@/components/eval-run";
import { useAgent, useAgents } from "@/lib/hooks/agents";
import { useActiveEvalRun, useEvalCases, useEvalRuns } from "@/lib/hooks/eval";
import { RunResults } from "../RunResults";
import { TrendChart } from "../TrendChart";
import { RunHistory } from "../RunHistory";
import { AGENT_EVAL_HREF, EVAL_HREF } from "./constants";
import { agentOptions, countActiveCases, isNotFound } from "./helpers";
import { s } from "./styles";

/**
 * Per-agent eval page: header with agent selector and "Run eval", progress of a running run, KPI
 * cards, trend chart, run history with Compare, and the results panel of an opened run. Handles
 * loading, error, empty and unknown-agent states (SPEC-05 AC-68, AC-73, AC-74, AC-129..AC-137).
 * @param props.agentId The agent id from the route.
 * @returns The page content inside the app shell.
 */
export function AgentEvalView({ agentId }: { agentId: string }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const agentQ = useAgent(agentId);
  const agentsQ = useAgents();
  const runsQ = useEvalRuns(agentId);
  const casesQ = useEvalCases(agentId);
  const activeRun = useActiveEvalRun(agentId);
  const blockedHintId = React.useId();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [openRunId, setOpenRunId] = React.useState<string | null>(null);

  const agent = agentQ.data;
  const history = runsQ.data;
  const crumb = [
    { label: t("page.crumbSkillsLab") },
    { label: t("page.crumbEvalDashboard"), href: EVAL_HREF },
    { label: agent?.name ?? "…" },
  ];

  if (isNotFound(agentQ.error)) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.page}>
          <EmptyState
            icon="Cpu"
            title={t("agentPage.agentNotFound")}
            body={
              <Link href={EVAL_HREF} style={s.link}>
                {t("agentPage.backToDashboard")}
              </Link>
            }
          />
        </div>
      </AppShell>
    );
  }

  let body: React.ReactNode;
  if (agentQ.isError || runsQ.isError) {
    body = (
      <ErrorState
        body={t("agentPage.loadError")}
        onRetry={() => {
          void agentQ.refetch();
          void runsQ.refetch();
        }}
      />
    );
  } else if (agentQ.isLoading || runsQ.isLoading || !agent || !history) {
    body = (
      <div style={s.skeletons} role="status" aria-label={t("agentPage.loading")}>
        <Skeleton height={32} />
        <Skeleton height={96} />
        <Skeleton height={200} />
      </div>
    );
  } else {
    const activeCount = countActiveCases(casesQ.data);
    const blockedHint = activeRun
      ? t("common.runInProgress")
      : activeCount === 0
        ? t("common.noActiveCases")
        : undefined;

    body = (
      <>
        <div style={s.header}>
          <div style={s.titleBlock}>
            <h1 style={s.h1}>{agent.name}</h1>
            <span style={s.model}>{agent.model}</span>
          </div>
          <label style={s.selector}>
            <span style={s.srOnly}>{t("agentPage.agentSelector")}</span>
            <SelectInput
              mono={false}
              value={agent.id}
              options={agentOptions(agentsQ.data, agent)}
              onChange={(id) => router.push(`${AGENT_EVAL_HREF}${id}`)}
            />
          </label>
          <div style={s.runAction}>
            <Button
              kind="primary"
              icon="Play"
              aria-disabled={blockedHint ? "true" : undefined}
              aria-describedby={blockedHint ? blockedHintId : undefined}
              title={blockedHint}
              onClick={() => {
                if (blockedHint) return;
                setConfirmOpen(true);
              }}
            >
              {t("agentPage.runEval")}
            </Button>
            {blockedHint ? (
              <span id={blockedHintId} style={s.hint}>
                {blockedHint}
              </span>
            ) : null}
          </div>
        </div>
        {activeRun ? <EvalRunProgress run={activeRun} /> : null}
        {history.runs.length === 0 ? (
          <RunHistory runs={[]} openRunId={null} onOpen={setOpenRunId} />
        ) : (
          <>
            <EvalKpiCards history={history} withTrend />
            <TrendChart trend={history.trend} />
            <RunHistory runs={history.runs} openRunId={openRunId} onOpen={setOpenRunId} />
            {openRunId ? <RunResults runId={openRunId} onClose={() => setOpenRunId(null)} /> : null}
          </>
        )}
        {confirmOpen ? (
          <EvalRunConfirmDialog
            agentId={agent.id}
            activeCount={activeCount}
            lastKnownCostUsd={history.last_known_cost_usd}
            onClose={() => setConfirmOpen(false)}
          />
        ) : null}
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>{body}</div>
    </AppShell>
  );
}
