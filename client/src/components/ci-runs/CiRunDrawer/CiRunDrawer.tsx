"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer, Icon, formatUsd } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { formatDurationSeconds, formatRunTime } from "../format";
import { commitUrl, prUrl, repoUrl, safeHttpUrl } from "../links";
import { STATUS_ICON, displayStatus } from "../run-status";
import { styles } from "./styles";

/** Props of {@link CiRunDrawer}. */
export interface CiRunDrawerProps {
  run: CiRun;
  onClose: () => void;
}

/**
 * Details drawer of one CI run. Every value is rendered as plain text; only the repository,
 * pull request, commit and job fields are links.
 * @param props The drawer props.
 * @returns The drawer.
 */
export function CiRunDrawer({ run, onClose }: CiRunDrawerProps) {
  const t = useTranslations("ci");
  const dash = t("common.dash");
  const status = displayStatus(run);
  const StatusIcon = Icon[STATUS_ICON[status.key]];
  const jobUrl = safeHttpUrl(run.github_url);
  const duration = formatDurationSeconds(run.duration_s);
  const skills = Object.entries(run.skill_versions ?? {});
  const verification =
    run.verification === "verified"
      ? t("drawer.verified")
      : run.verification === "unverified"
        ? t("drawer.unverified")
        : t("drawer.notChecked");
  const tokens =
    run.tokens_in != null && run.tokens_out != null
      ? t("drawer.tokens", { in: run.tokens_in, out: run.tokens_out })
      : null;
  const agent =
    run.agent_id === null
      ? t("table.deleted", { name: run.agent ?? dash })
      : `${run.agent ?? dash}${run.agent_version != null ? ` ${t("table.agentVersion", { version: run.agent_version })}` : ""}`;

  return (
    <Drawer title={t("drawer.title")} subtitle={formatRunTime(run.ran_at) ?? dash} onClose={onClose} trapFocus>
      <dl style={styles.list}>
        <Field label={t("drawer.agent")}>{agent}</Field>
        <Field label={t("drawer.provider")}>{run.provider ?? dash}</Field>
        <Field label={t("drawer.model")}>{run.model ?? dash}</Field>
        <Field label={t("drawer.runnerVersion")}>{run.runner_version ?? dash}</Field>
        <Field label={t("drawer.runnerDigest")} mono>
          {run.runner_digest ?? dash}
        </Field>
        <Field label={t("drawer.skills")}>
          {skills.length === 0
            ? t("drawer.noSkills")
            : skills.map(([name, version]) => `${name} ${t("table.agentVersion", { version })}`).join(", ")}
        </Field>
        <Field label={t("drawer.repository")}>
          <a href={repoUrl(run.repo)} target="_blank" rel="noopener noreferrer">
            {run.repo}
          </a>
        </Field>
        <Field label={t("drawer.pullRequest")}>
          {run.pr_number != null ? (
            <a href={prUrl(run.repo, run.pr_number)} target="_blank" rel="noopener noreferrer">
              {`#${run.pr_number} ${run.pr_title ?? ""}`.trim()}
            </a>
          ) : (
            dash
          )}
        </Field>
        <Field label={t("drawer.headSha")} mono>
          {run.head_sha ? (
            <a href={commitUrl(run.repo, run.head_sha)} target="_blank" rel="noopener noreferrer">
              {run.head_sha}
            </a>
          ) : (
            dash
          )}
        </Field>
        <Field label={t("drawer.runId")}>{String(run.github_run_id)}</Field>
        <Field label={t("drawer.attempt")}>{String(run.run_attempt)}</Field>
        <Field label={t("table.status")}>
          <span style={styles.inline}>
            <StatusIcon size={14} aria-hidden="true" />
            {t(`status.${status.key}`)}
          </span>
        </Field>
        <Field label={t("drawer.verification")}>{verification}</Field>
        <Field label={t("drawer.reason")}>{run.reason ?? dash}</Field>
        <Field label={t("drawer.findings")}>
          {run.findings_count != null
            ? t("table.findingsLabel", {
                critical: run.critical ?? 0,
                warning: run.warning ?? 0,
                suggestion: run.suggestion ?? 0,
              })
            : dash}
        </Field>
        <Field label={t("drawer.blockers")}>{run.blockers != null ? String(run.blockers) : dash}</Field>
        <Field label={t("drawer.cost")}>{formatUsd(run.cost_usd)}</Field>
        <Field label={t("drawer.tokensLabel")}>{tokens ?? dash}</Field>
        <Field label={t("drawer.duration")}>{duration ? t("table.seconds", { value: duration }) : dash}</Field>
        <Field label={t("table.job")}>
          {jobUrl ? (
            <a href={jobUrl} target="_blank" rel="noopener noreferrer">
              {t("drawer.job")}
            </a>
          ) : (
            dash
          )}
        </Field>
      </dl>
    </Drawer>
  );
}

/**
 * One label/value pair.
 * @param props.label The label.
 * @param props.mono Use a monospace font for the value.
 * @param props.children The value.
 * @returns The term and definition.
 */
function Field({ label, mono, children }: { label: string; mono?: boolean; children: React.ReactNode }) {
  return (
    <>
      <dt style={styles.term}>{label}</dt>
      <dd style={mono ? { ...styles.def, ...styles.mono } : styles.def}>{children}</dd>
    </>
  );
}
