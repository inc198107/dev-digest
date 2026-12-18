"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import type { MultiAgentRun } from "@devdigest/shared";
import { CircularScore, formatUsd } from "@devdigest/ui";
import { FindingCard } from "@/components/finding-card";
import { useFindingAction } from "@/lib/hooks";
import { AgentMarker } from "../../../_components/AgentMarker";
import { RunStatusLabel } from "../../../_components/RunStatusLabel";
import { sortFindings } from "../../../_lib/finding-order";
import { formatWallClock } from "../../../_lib/format";
import { AlsoFlaggedBy } from "../AlsoFlaggedBy";
import { s } from "./styles";

/**
 * Tabs view of a multi-agent run: one tab per agent run, the first one open
 * (SPEC-06 AC-107 to AC-114, AC-132). Findings render as full `FindingCard`s; the summary,
 * error and agent names are plain text.
 * @param props.run - the multi-agent run
 * @param props.onViewTrace - called with the agent run id of the "View trace" button
 * @param props.onShowGroup - called with a group id from an "Also flagged by" chip
 */
export function TabsView({
  run,
  onViewTrace,
  onShowGroup,
}: {
  run: MultiAgentRun;
  onViewTrace: (runId: string) => void;
  onShowGroup: (groupId: string) => void;
}) {
  const t = useTranslations("runs");
  const baseId = useId();
  const action = useFindingAction();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [selected, setSelected] = useState(0);
  const count = run.columns.length;
  const active = Math.min(selected, Math.max(0, count - 1));
  const column = run.columns[active];
  if (!column) return null;

  const select = (next: number) => {
    setSelected(next);
    tabRefs.current[next]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = {
      ArrowRight: (active + 1) % count,
      ArrowLeft: (active - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const next = moves[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(next);
  };

  const name = column.agent_name ?? t("deletedAgent");
  const failed = column.status === "failed" || column.status === "cancelled";
  const findings = sortFindings(column.findings);
  const tabId = (i: number) => `${baseId}-tab-${i}`;
  const panelId = `${baseId}-panel`;

  return (
    <div>
      <div role="tablist" aria-label={t("tabs.list")} style={s.list} onKeyDown={onKeyDown}>
        {run.columns.map((c, i) => (
          <button
            key={c.run_id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            id={tabId(i)}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-controls={panelId}
            tabIndex={i === active ? 0 : -1}
            style={s.tab(i === active)}
            onClick={() => setSelected(i)}
          >
            <AgentMarker name={c.agent_name ?? t("deletedAgent")} index={i} />
            {c.status === "done" && c.score != null ? (
              <span style={s.tabMeta}>{t("column.score", { score: c.score })}</span>
            ) : (
              <span style={s.tabMeta}>{t(`status.${c.status}`)}</span>
            )}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(active)} style={s.panel}>
        <div style={s.summary}>
          {column.status === "done" && column.score != null && <CircularScore score={column.score} />}
          <div style={s.summaryMain}>
            <AgentMarker name={name} index={active} />
            <RunStatusLabel status={column.status} />
            {column.status === "done" && <p style={s.summaryText}>{column.summary ?? t("tabs.noSummary")}</p>}
            {failed && <p style={s.note}>{column.error ?? t(`status.${column.status}`)}</p>}
            <div style={s.meta}>
              <button type="button" style={s.link} onClick={() => onViewTrace(column.run_id)}>
                {t("viewTrace")}
              </button>
              {column.status === "done" && column.duration_ms != null && (
                <span>
                  {t("tabs.durationCost", {
                    seconds: formatWallClock(column.duration_ms),
                    cost: formatUsd(column.cost_usd),
                  })}
                </span>
              )}
            </div>
          </div>
        </div>
        {!failed && column.status === "done" && findings.length === 0 && (
          <p style={s.note}>{t("column.noFindings")}</p>
        )}
        {!failed && (
          <div style={s.findings}>
            {findings.map((f) => (
              <div key={f.id}>
                <FindingCard
                  f={f}
                  defaultExpanded
                  learn="unavailable"
                  agentId={f.agent_id ?? column.agent_id}
                  pending={action.isPending}
                  onAction={(kind, reply) =>
                    action.mutate({ findingId: f.id, action: kind, reply, prId: run.pr_id })
                  }
                />
                <AlsoFlaggedBy run={run} runId={column.run_id} findingId={f.id} onShowGroup={onShowGroup} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
