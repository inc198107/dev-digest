"use client";

import { useTranslations } from "next-intl";
import type { AgentColumn, MultiAgentRun } from "@devdigest/shared";
import { CircularScore, SeverityBadge, formatUsd } from "@devdigest/ui";
import { AgentMarker } from "../../../_components/AgentMarker";
import { RunStatusLabel } from "../../../_components/RunStatusLabel";
import { sortFindings } from "../../../_lib/finding-order";
import { formatWallClock } from "../../../_lib/format";
import { AlsoFlaggedBy } from "../AlsoFlaggedBy";
import { MAX_FIT_COLUMNS } from "./constants";
import { s } from "./styles";

/**
 * One agent's column: header, findings (or error / empty text), footer. Everything that comes
 * from the model is plain text.
 */
function Column({
  run,
  column,
  index,
  onViewTrace,
  onShowGroup,
}: {
  run: MultiAgentRun;
  column: AgentColumn;
  index: number;
  onViewTrace: (runId: string) => void;
  onShowGroup: (groupId: string) => void;
}) {
  const t = useTranslations("runs");
  const name = column.agent_name ?? t("deletedAgent");
  const failed = column.status === "failed" || column.status === "cancelled";
  const findings = sortFindings(column.findings);
  return (
    <section aria-label={t("column.region", { agent: name })} style={s.column}>
      <div style={s.head}>
        <div style={s.headTop}>
          <AgentMarker name={name} index={index} />
          <RunStatusLabel status={column.status} />
        </div>
        {column.status === "done" && (
          <div style={s.stats}>
            {column.score != null && <CircularScore score={column.score} size={32} stroke={3} />}
            {column.duration_ms != null && (
              <span>{t("column.duration", { seconds: formatWallClock(column.duration_ms) })}</span>
            )}
            <span>{formatUsd(column.cost_usd)}</span>
          </div>
        )}
      </div>
      <div style={s.body}>
        {failed && <p style={s.note}>{column.error ?? t(`status.${column.status}`)}</p>}
        {column.status === "done" && findings.length === 0 && <p style={s.note}>{t("column.noFindings")}</p>}
        {!failed &&
          findings.map((f) => (
            <div key={f.id} style={s.mini}>
              <SeverityBadge severity={f.severity} />
              <span style={s.miniTitle}>{f.title}</span>
              <span style={s.miniLoc}>{t("column.location", { file: f.file, line: f.start_line })}</span>
              <AlsoFlaggedBy run={run} runId={column.run_id} findingId={f.id} onShowGroup={onShowGroup} />
            </div>
          ))}
      </div>
      <div style={s.foot}>
        <button type="button" style={s.link} onClick={() => onViewTrace(column.run_id)}>
          {t("viewTrace")}
        </button>
        <span>{t("column.findingsCount", { count: column.findings.length })}</span>
      </div>
    </section>
  );
}

/**
 * Columns view of a multi-agent run: one column per agent run in creation order
 * (SPEC-06 AC-98 to AC-105, AC-132). More than 5 columns scroll horizontally.
 * @param props.run - the multi-agent run
 * @param props.onViewTrace - called with the agent run id of the "View trace" button
 * @param props.onShowGroup - called with a group id from an "Also flagged by" chip
 */
export function ColumnsView({
  run,
  onViewTrace,
  onShowGroup,
}: {
  run: MultiAgentRun;
  onViewTrace: (runId: string) => void;
  onShowGroup: (groupId: string) => void;
}) {
  return (
    <div style={s.row(run.columns.length > MAX_FIT_COLUMNS)} data-testid="columns-row">
      {run.columns.map((column, index) => (
        <Column
          key={column.run_id}
          run={run}
          column={column}
          index={index}
          onViewTrace={onViewTrace}
          onShowGroup={onShowGroup}
        />
      ))}
    </div>
  );
}
