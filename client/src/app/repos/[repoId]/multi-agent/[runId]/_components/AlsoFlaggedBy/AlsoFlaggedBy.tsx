"use client";

import { useTranslations } from "next-intl";
import type { MultiAgentRun } from "@devdigest/shared";
import { AgentMarker } from "../../../_components/AgentMarker";
import { groupByFindingId, otherAgentsInGroup } from "../../../_lib/groups";
import { s } from "./styles";

/**
 * "Also flagged by": one chip per other agent that flagged the same group as the finding
 * (SPEC-06 AC-132). Renders nothing when no other agent flagged it. Agent names are plain text.
 * @param props.run - the multi-agent run holding the columns and groups
 * @param props.runId - the agent run whose column shows the finding
 * @param props.findingId - the finding shown in that column
 * @param props.onShowGroup - called with the group id when a chip is activated
 */
export function AlsoFlaggedBy({
  run,
  runId,
  findingId,
  onShowGroup,
}: {
  run: MultiAgentRun;
  runId: string;
  findingId: string;
  onShowGroup: (groupId: string) => void;
}) {
  const t = useTranslations("runs");
  const group = groupByFindingId(run.groups).get(findingId);
  const others = otherAgentsInGroup(group, runId);
  if (!group || others.length === 0) return null;
  return (
    <div style={s.root}>
      <span style={s.label}>{t("alsoFlagged.label")}</span>
      {others.map((take) => {
        const name = take.agent_name ?? t("deletedAgent");
        const index = Math.max(0, run.columns.findIndex((c) => c.run_id === take.run_id));
        return (
          <button
            key={take.run_id}
            type="button"
            style={s.chip}
            aria-label={t("alsoFlagged.chip", { agent: name })}
            onClick={() => onShowGroup(group.id)}
          >
            <AgentMarker name={name} index={index} />
          </button>
        );
      })}
    </div>
  );
}
