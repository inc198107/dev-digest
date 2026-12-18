"use client";

import { useEffect, useId } from "react";
import { useTranslations } from "next-intl";
import { Toggle } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { GroupCard } from "./_components/GroupCard";
import { s } from "./styles";

/**
 * The "Where agents disagree" block of the results page (SPEC-06 AC-115, AC-125..AC-130, AC-133, AC-140).
 * Groups keep the API order; the client never re-sorts them.
 * @param props.run - the multi-agent run
 * @param props.onlyConflicts - whether only conflict groups are shown (owned by the parent)
 * @param props.onOnlyConflictsChange - called when the switch is toggled
 * @param props.focusRequest - when it changes, the card of that group is scrolled to and focused
 */
export function AgentDisagreements({
  run,
  onlyConflicts,
  onOnlyConflictsChange,
  focusRequest,
}: {
  run: MultiAgentRun;
  onlyConflicts: boolean;
  onOnlyConflictsChange: (on: boolean) => void;
  focusRequest: { groupId: string; nonce: number } | null;
}) {
  const t = useTranslations("runs");
  const headingId = useId();

  useEffect(() => {
    if (!focusRequest) return;
    const card = document.getElementById(`ma-group-${focusRequest.groupId}`);
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.focus();
  }, [focusRequest]);

  const noFindings = run.groups.length === 0 || run.columns.every((c) => c.findings.length === 0);
  const visible = onlyConflicts ? run.groups.filter((g) => g.is_conflict) : run.groups;

  return (
    <section aria-labelledby={headingId} style={s.root}>
      <div style={s.header}>
        <h3 id={headingId} style={s.heading}>
          {t("conflicts.title")}
        </h3>
        <span style={s.switchRow}>
          <Toggle on={onlyConflicts} onChange={onOnlyConflictsChange} size={14} ariaLabel={t("conflicts.onlyConflicts")} />
          <span aria-hidden="true">{t("conflicts.onlyConflicts")}</span>
        </span>
      </div>
      {noFindings ? (
        <p style={s.empty}>{t("conflicts.noFindings")}</p>
      ) : visible.length === 0 ? (
        <p style={s.empty}>{t("conflicts.empty")}</p>
      ) : (
        <div style={s.list}>
          {visible.map((group) => (
            <GroupCard key={group.id} group={group} columns={run.columns} />
          ))}
        </div>
      )}
    </section>
  );
}
