"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { CiInstallationView } from "@devdigest/shared";
import { actionsSecretsUrl, prUrl, repoUrl, safeHttpUrl, displayStatus } from "@/components/ci-runs";
import { agoSince } from "@/lib/relative-time";
import { installationWorkflowUrl } from "../../helpers";
import { s } from "../../styles";

/** Props of {@link InstallationRow}. */
export interface InstallationRowProps {
  installation: CiInstallationView;
  runnerAvailable: boolean;
  /** Id of the visible reason when exports are disabled, else null. */
  disabledReasonId: string | null;
  onUpdate: (repo: string) => void;
}

/**
 * One CI installation: repository, status, last run, versions, freshness, secret warning and links.
 * Every state is shown as text, never by colour alone (AC-152).
 * @param props The installation view and the update action.
 * @returns The list item.
 */
export function InstallationRow({ installation, runnerAvailable, disabledReasonId, onUpdate }: InstallationRowProps) {
  const t = useTranslations("ci");
  const { repo, last_run: lastRun } = installation;
  const pr = installation.pr_url
    ? safeHttpUrl(installation.pr_url)
    : installation.pr_number != null
      ? prUrl(repo, installation.pr_number)
      : null;
  const outdated = installation.up_to_date === false;
  const disabled = disabledReasonId !== null;
  const freshness =
    !runnerAvailable || installation.up_to_date === null
      ? t("tab.runnerUnknown")
      : installation.up_to_date
        ? t("tab.upToDate")
        : t("tab.outOfDate");
  const lastRunAgo = lastRun?.ran_at ? agoSince(lastRun.ran_at, new Date()) : null;
  const lastRunText = lastRun
    ? t("tab.lastRun", {
        status: t(`status.${displayStatus(lastRun).key}`),
        time: lastRunAgo && !Number.isNaN(Date.parse(lastRun.ran_at ?? "")) ? t(`common.ago.${lastRunAgo.unit}`, { count: lastRunAgo.count }) : t("common.dash"),
      })
    : t("tab.noRuns");

  return (
    <li style={s.row}>
      <div style={s.rowTop}>
        <a href={repoUrl(repo)} target="_blank" rel="noopener noreferrer" style={{ ...s.link, ...s.rowRepo }}>
          {repo}
        </a>
        <Badge>{t("tab.githubActions")}</Badge>
        {installation.status === "pending" && pr ? (
          <a href={pr} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("installStatus.pending")}
          </a>
        ) : (
          <Badge>{t(`installStatus.${installation.status}`)}</Badge>
        )}
        <Badge>{freshness}</Badge>
        {outdated ? (
          <Button
            kind="secondary"
            size="sm"
            aria-disabled={disabled ? "true" : undefined}
            aria-describedby={disabledReasonId ?? undefined}
            onClick={() => {
              if (!disabled) onUpdate(repo);
            }}
          >
            {t("tab.update")}
          </Button>
        ) : null}
      </div>
      <div style={s.rowMeta}>
        <span>{lastRunText}</span>
        <span>{t("tab.versions", { agent: installation.agent_version, workflow: installation.workflow_version })}</span>
        {pr && installation.status !== "pending" ? (
          <a href={pr} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("tab.viewPr")}
          </a>
        ) : null}
        <a href={installationWorkflowUrl(installation)} target="_blank" rel="noopener noreferrer" style={s.link}>
          {t("tab.workflowFile")}
        </a>
      </div>
      {installation.openrouter_secret === "not_set" ? (
        <div style={s.warn} role="status">
          <span>{t("tab.secretNotSet")}</span>
          <a href={actionsSecretsUrl(repo)} target="_blank" rel="noopener noreferrer" style={s.link}>
            {t("tab.openSecrets")}
          </a>
        </div>
      ) : null}
    </li>
  );
}
