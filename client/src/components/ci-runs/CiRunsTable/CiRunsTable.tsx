"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, SeverityCounts, Skeleton, formatUsd } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { formatDurationSeconds, formatRunTime, shortSha } from "../format";
import { commitUrl, prUrl, repoUrl, safeHttpUrl } from "../links";
import { STATUS_ICON, VERDICT_ICON, displayStatus } from "../run-status";
import { styles } from "./styles";

/** Props of {@link CiRunsTable}. */
export interface CiRunsTableProps {
  runs: CiRun[];
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onOpen: (run: CiRun) => void;
}

const COLUMNS = [
  "time",
  "repository",
  "pullRequest",
  "commit",
  "agent",
  "verdict",
  "findings",
  "cost",
  "duration",
  "status",
  "job",
] as const;

const SKELETON_ROWS = 5;

/**
 * The CI runs table: 11 columns, skeleton rows while loading, and a "Load more" button.
 * Rows open the details through the button in the first cell (Enter/Space) or a click on the row.
 * @param props The table props.
 * @returns The table.
 */
export function CiRunsTable({ runs, loading, hasMore, loadingMore, onLoadMore, onOpen }: CiRunsTableProps) {
  const t = useTranslations("ci");

  return (
    <div>
      <div style={styles.scroll}>
        <table style={styles.table} aria-busy={loading}>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c} scope="col" style={styles.th}>
                  {t(`table.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: SKELETON_ROWS }, (_, i) => (
                  <tr key={i} data-testid="ci-run-skeleton">
                    {COLUMNS.map((c) => (
                      <td key={c} style={styles.td}>
                        <Skeleton />
                      </td>
                    ))}
                  </tr>
                ))
              : runs.map((run) => <RunRow key={run.id} run={run} onOpen={onOpen} />)}
          </tbody>
        </table>
      </div>
      {!loading && hasMore && (
        <div style={styles.footer}>
          <Button kind="secondary" loading={loadingMore} onClick={onLoadMore}>
            {t("runs.loadMore")}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * One table row.
 * @param props.run The run.
 * @param props.onOpen Called when the row is activated.
 * @returns The row.
 */
function RunRow({ run, onOpen }: { run: CiRun; onOpen: (run: CiRun) => void }) {
  const t = useTranslations("ci");
  const dash = t("common.dash");
  const time = formatRunTime(run.ran_at);
  const sha = shortSha(run.head_sha);
  const status = displayStatus(run);
  const StatusIcon = Icon[STATUS_ICON[status.key]];
  const VerdictIcon = run.verdict ? Icon[VERDICT_ICON[run.verdict]] : null;
  const duration = formatDurationSeconds(run.duration_s);
  const jobUrl = safeHttpUrl(run.github_url);
  const hasFindings = (run.findings_count ?? 0) > 0;
  const counts = { CRITICAL: run.critical ?? 0, WARNING: run.warning ?? 0, SUGGESTION: run.suggestion ?? 0 };
  const prTitle = run.pr_number != null ? `#${run.pr_number} ${run.pr_title ?? ""}`.trim() : null;

  const handleRowClick = (e: React.MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest("a,button")) return;
    onOpen(run);
  };

  return (
    <tr style={styles.row} onClick={handleRowClick}>
      <td style={styles.td}>
        <button type="button" style={styles.timeBtn} title={t("table.openDetails")} onClick={() => onOpen(run)}>
          {time ?? dash}
        </button>
      </td>
      <td style={styles.td}>
        <a href={repoUrl(run.repo)} target="_blank" rel="noopener noreferrer">
          {run.repo}
        </a>
      </td>
      <td style={{ ...styles.td, ...styles.prCell }}>
        {prTitle && run.pr_number != null ? (
          <a
            href={prUrl(run.repo, run.pr_number)}
            target="_blank"
            rel="noopener noreferrer"
            title={prTitle}
            aria-label={prTitle}
            style={styles.prLink}
          >
            {prTitle}
          </a>
        ) : (
          dash
        )}
      </td>
      <td style={styles.td}>
        {sha && run.head_sha ? (
          <a
            href={commitUrl(run.repo, run.head_sha)}
            target="_blank"
            rel="noopener noreferrer"
            style={styles.mono}
          >
            {sha}
          </a>
        ) : (
          dash
        )}
      </td>
      <td style={styles.td}>
        {run.agent_id === null ? (
          <span>{t("table.deleted", { name: run.agent ?? dash })}</span>
        ) : (
          <span>
            {run.agent ?? dash}
            {run.agent_version != null && (
              <span style={styles.muted}> {t("table.agentVersion", { version: run.agent_version })}</span>
            )}
          </span>
        )}
      </td>
      <td style={styles.td}>
        {run.verdict && VerdictIcon ? (
          <span style={styles.inline}>
            <VerdictIcon size={14} aria-hidden="true" />
            {t(`verdict.${run.verdict}`)}
          </span>
        ) : (
          dash
        )}
      </td>
      <td style={styles.td}>
        {hasFindings ? (
          <span
            role="img"
            aria-label={t("table.findingsLabel", {
              critical: counts.CRITICAL,
              warning: counts.WARNING,
              suggestion: counts.SUGGESTION,
            })}
          >
            <SeverityCounts counts={counts} />
          </span>
        ) : (
          dash
        )}
      </td>
      <td style={styles.td}>{formatUsd(run.cost_usd)}</td>
      <td style={styles.td}>{duration ? t("table.seconds", { value: duration }) : dash}</td>
      <td style={styles.td}>
        <span style={styles.inline}>
          <StatusIcon size={14} aria-hidden="true" />
          {t(`status.${status.key}`)}
        </span>
        {status.reason && <span style={styles.reason}>{status.reason}</span>}
      </td>
      <td style={styles.td}>
        {jobUrl ? (
          <a href={jobUrl} target="_blank" rel="noopener noreferrer">
            {t("table.job")}
          </a>
        ) : (
          dash
        )}
      </td>
    </tr>
  );
}
