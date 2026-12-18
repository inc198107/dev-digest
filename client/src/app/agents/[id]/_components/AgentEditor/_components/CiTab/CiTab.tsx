"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Badge, Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { API_KEYS_HREF, CiRunDrawer, CiRunsTable, formatRunTime, isTokenMissing } from "@/components/ci-runs";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { agoSince } from "@/lib/relative-time";
import { ciKeys, useAgentCiState, useCiRefreshOnMount, useCiRuns } from "@/lib/hooks/ci";
import type { CiRun } from "@devdigest/shared";
import { ExportWizard, type ExportWizardMode } from "../../../ExportWizard";
import { FailOnControl } from "./_components/FailOnControl";
import { InstallationRow } from "./_components/InstallationRow";
import { DISABLED_REASON_ID } from "./constants";
import { activeCount, disabledReasonKey, outdatedRepos } from "./helpers";
import { s } from "./styles";

/**
 * The agent's CI tab: deployment state per repository, the "Fail CI on" policy, the Export wizard
 * entry points and the agent's CI run history. Refreshes GitHub once on open and on the Refresh
 * button only (no polling, AC-76, AC-78).
 * @param props.agent The agent being edited.
 * @returns The tab body.
 */
export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci");
  const qc = useQueryClient();
  const state = useAgentCiState(agent.id);
  const refresh = useCiRefreshOnMount(agent.id);
  const runs = useCiRuns({ agent_id: agent.id });
  const update = useUpdateAgent();
  const [wizard, setWizard] = React.useState<ExportWizardMode | null>(null);
  const [selected, setSelected] = React.useState<CiRun | null>(null);

  const data = state.data;
  const installations = data?.installations ?? [];
  const reasonKey = data ? disabledReasonKey(data) : null;
  const reasonId = reasonKey ? DISABLED_REASON_ID : null;
  const outdated = outdatedRepos(installations);
  const items = (runs.data?.pages ?? []).flatMap((p) => p.items);
  const refreshErrors = refresh.result?.errors ?? [];
  const refreshedAgo = refresh.result ? agoSince(refresh.result.refreshed_at, new Date()) : null;
  const refreshedAt = refreshedAgo ? t(`common.ago.${refreshedAgo.unit}`, { count: refreshedAgo.count }) : null;
  const failOn: CiFailOn = update.isPending && update.variables?.patch.ci_fail_on ? update.variables.patch.ci_fail_on : agent.ci_fail_on;

  /**
   * Opens the wizard unless exports are disabled (the disabled actions stay focusable).
   * @param mode How to open the wizard.
   */
  const openWizard = (mode: ExportWizardMode) => {
    if (reasonKey) return;
    setWizard(mode);
  };

  /**
   * Saves the "Fail CI on" policy, then reloads the CI state (AC-126).
   * @param value The selected policy.
   */
  const saveFailOn = (value: CiFailOn) => {
    if (value === failOn) return;
    update.mutate(
      { id: agent.id, patch: { ci_fail_on: value } },
      { onSuccess: () => void qc.invalidateQueries({ queryKey: ciKeys.agentState(agent.id) }) },
    );
  };

  /**
   * Props that disable an export action with a visible, described reason (AC-151).
   * @returns Spread-able button props.
   */
  const gate = () => ({
    "aria-disabled": reasonKey ? ("true" as const) : undefined,
    "aria-describedby": reasonId ?? undefined,
  });

  const updateDisabledReason = !reasonKey && outdated.length === 0 ? "allUpToDate" : null;

  const refreshNotice = isTokenMissing(refresh.error) ? (
    <div style={s.notice} role="alert">
      <span>
        {t("common.tokenMissingRuns")}{" "}
        <Link href={API_KEYS_HREF} style={s.link}>
          {t("common.apiKeysLink")}
        </Link>
      </span>
    </div>
  ) : refresh.error ? (
    <div style={s.notice} role="alert">
      <span style={{ flex: 1 }}>{t("common.refreshFailed")}</span>
      <Button kind="secondary" size="sm" onClick={refresh.refresh}>
        {t("common.retry")}
      </Button>
    </div>
  ) : refreshErrors.length > 0 ? (
    <div style={s.notice} role="alert">
      <ul style={s.noticeList}>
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
  ) : null;

  const refreshButton = (
    <>
      {refreshedAt ? <span style={s.muted}>{t("common.lastRefreshed", { time: refreshedAt })}</span> : null}
      <Button kind="secondary" size="sm" icon="RefreshCw" disabled={refresh.isRefreshing} onClick={refresh.refresh}>
        {refresh.isRefreshing ? t("common.refreshing") : t("common.refresh")}
      </Button>
    </>
  );

  let deployment: React.ReactNode;
  if (state.isLoading) {
    deployment = <Skeleton height={64} />;
  } else if (state.isError || !data) {
    deployment = <ErrorState title={state.error?.message ?? t("common.dash")} onRetry={() => void state.refetch()} />;
  } else if (installations.length === 0) {
    deployment = (
      <div style={s.empty}>
        <span style={s.emptyTitle}>{t("tab.emptyTitle")}</span>
        <span style={s.muted}>{t("tab.emptyBody")}</span>
        <Button kind="primary" {...gate()} onClick={() => openWizard({ kind: "new" })}>
          {t("tab.addToCi")}
        </Button>
        {reasonKey ? (
          <span id={DISABLED_REASON_ID} style={s.reason}>
            {t(`tab.${reasonKey}`)}
          </span>
        ) : null}
      </div>
    );
  } else {
    deployment = (
      <>
        <div style={s.header}>
          <h2 style={s.h2}>{t("tab.heading")}</h2>
          <Badge>{t("tab.activeIn", { count: activeCount(installations) })}</Badge>
          <div style={s.actions}>
            <Button
              kind="secondary"
              aria-disabled={reasonKey || updateDisabledReason ? "true" : undefined}
              aria-describedby={reasonId ?? (updateDisabledReason ? "ci-tab-up-to-date" : undefined)}
              onClick={() => {
                if (!reasonKey && outdated.length > 0) openWizard({ kind: "update", repos: outdated });
              }}
            >
              {t("tab.updateConfig")}
            </Button>
            <Button kind="primary" {...gate()} onClick={() => openWizard({ kind: "new" })}>
              {t("tab.addToCi")}
            </Button>
          </div>
        </div>
        {reasonKey ? (
          <span id={DISABLED_REASON_ID} style={s.reason}>
            {t(`tab.${reasonKey}`)}
          </span>
        ) : null}
        {updateDisabledReason ? (
          <span id="ci-tab-up-to-date" style={s.reason}>
            {t("tab.allUpToDate")}
          </span>
        ) : null}
        <ul style={s.list} aria-label={t("tab.heading")}>
          {installations.map((installation) => (
            <InstallationRow
              key={installation.id}
              installation={installation}
              runnerAvailable={data.runner_available}
              disabledReasonId={reasonId}
              onUpdate={(repo) => openWizard({ kind: "update", repos: [repo], initialRepo: repo })}
            />
          ))}
        </ul>
        <div>
          <Button kind="ghost" size="sm" {...gate()} onClick={() => openWizard({ kind: "new" })}>
            {t("tab.addRepository")}
          </Button>
        </div>
      </>
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.actions}>{refreshButton}</div>
      {refreshNotice}
      {deployment}
      <FailOnControl value={failOn} onChange={saveFailOn} />
      <p style={s.note}>{t("tab.stopNote")}</p>
      <div style={s.runsHeader}>
        <h3 style={s.sectionHeading}>{t("tab.runsHeading")}</h3>
        <Link href={`/ci-runs?agent=${encodeURIComponent(agent.id)}`} style={s.link}>
          {t("tab.openInCiRuns")}
        </Link>
      </div>
      {runs.isError ? (
        <ErrorState title={t("runs.listError")} onRetry={() => void runs.refetch()} />
      ) : (
        <CiRunsTable
          runs={items}
          loading={runs.isLoading}
          hasMore={runs.hasNextPage}
          loadingMore={runs.isFetchingNextPage}
          onLoadMore={() => void runs.fetchNextPage()}
          onOpen={setSelected}
        />
      )}
      {selected ? <CiRunDrawer run={selected} onClose={() => setSelected(null)} /> : null}
      <ExportWizard agent={agent} open={wizard !== null} mode={wizard ?? { kind: "new" }} onClose={() => setWizard(null)} />
    </div>
  );
}
