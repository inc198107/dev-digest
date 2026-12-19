"use client";

import { useTranslations } from "next-intl";
import type { AgentColumn, FindingGroup } from "@devdigest/shared";
import { TakeCell } from "../TakeCell";
import { s } from "./styles";

/**
 * One finding group: `file:start–end`, the first finding's title, a text conflict marker and
 * one cell per column (SPEC-06 AC-120, AC-124, AC-141). The card is a focus target (AC-133).
 * @param props.group - the group, as returned by the API
 * @param props.columns - columns of the run, in order; give each take its marker colour
 */
export function GroupCard({ group, columns }: { group: FindingGroup; columns: readonly AgentColumn[] }) {
  const t = useTranslations("runs");
  const headingId = `ma-group-title-${group.id}`;
  return (
    <article id={`ma-group-${group.id}`} tabIndex={-1} aria-labelledby={headingId} style={s.root} data-conflict={group.is_conflict}>
      <div style={s.header}>
        <span style={s.location}>{t("conflicts.location", { file: group.file, start: group.start_line, end: group.end_line })}</span>
        {group.is_conflict && <span style={s.conflict}>{t("conflicts.title")}</span>}
      </div>
      <h4 id={headingId} style={s.title}>
        {group.title}
      </h4>
      <div style={s.cells}>
        {group.takes.map((take) => {
          const index = columns.findIndex((c) => c.run_id === take.run_id);
          const finding = group.findings.find((f) => f.id === take.finding_id);
          return <TakeCell key={take.run_id} take={take} finding={finding} index={Math.max(index, 0)} />;
        })}
      </div>
    </article>
  );
}
