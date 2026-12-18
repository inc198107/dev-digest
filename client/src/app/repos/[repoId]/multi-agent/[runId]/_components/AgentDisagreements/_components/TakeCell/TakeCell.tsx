"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord, GroupTake } from "@devdigest/shared";
import { AgentMarker } from "../../../../../_components/AgentMarker";
import { RunStatusLabel } from "../../../../../_components/RunStatusLabel";
import { s } from "./styles";

/**
 * One agent's cell inside a group card (SPEC-06 AC-121, AC-122, AC-123, AC-141, AC-146).
 * All finding text is rendered as plain text.
 * @param props.take - the agent run's stance on the group
 * @param props.finding - the agent's own finding when the stance is `flagged`
 * @param props.index - zero-based column position, selects the marker colour
 */
export function TakeCell({ take, finding, index }: { take: GroupTake; finding: FindingRecord | undefined; index: number }) {
  const t = useTranslations("runs");
  const [open, setOpen] = useState(false);
  const rationaleId = useId();
  const name = take.agent_name ?? t("deletedAgent");

  return (
    <div style={s.root} data-stance={take.stance}>
      <AgentMarker name={name} index={index} />
      {take.stance === "flagged" && finding ? (
        <>
          <span style={s.severity}>{t(`severity.${finding.severity.toLowerCase() as "critical" | "warning" | "suggestion"}`)}</span>
          <span style={s.title}>{finding.title}</span>
          <button type="button" style={s.toggle} aria-expanded={open} aria-controls={rationaleId} onClick={() => setOpen((v) => !v)}>
            {open ? t("conflicts.hideRationale") : t("conflicts.showRationale")}
          </button>
          {open && (
            <p id={rationaleId} style={s.rationale}>
              {finding.rationale}
            </p>
          )}
        </>
      ) : take.stance === "no_result" ? (
        <>
          <span style={s.muted}>{t("conflicts.noResult")}</span>
          <RunStatusLabel status={take.run_status} />
        </>
      ) : (
        <span style={s.muted}>{t("conflicts.didNotFlag")}</span>
      )}
    </div>
  );
}
