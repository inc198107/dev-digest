"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, CAT, SeverityBadge } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EvalStatusLabel } from "@/components/eval-run";
import { isInlineEvalError, useDeleteEvalCase, useStartEvalRun } from "@/lib/hooks/eval";
import { caseStatusKey } from "../../helpers";
import { s } from "./styles";

/**
 * One row of the eval case list: name and type, first expectation, last-result label and
 * summary, and always-visible Run, Edit and Delete buttons (SPEC-05 AC-24..AC-29, AC-50, AC-55,
 * AC-74, AC-141, AC-145).
 * @param props.item The case list row.
 * @param props.agentId The owning agent.
 * @param props.running True while a run of the agent is `running`: Run is disabled.
 * @param props.onEdit Called with the case id when Edit is activated.
 * @returns The list item.
 */
export function EvalCaseRow({
  item,
  agentId,
  running,
  onEdit,
}: {
  item: EvalCaseSummary;
  agentId: string;
  running: boolean;
  onEdit: (id: string) => void;
}) {
  const t = useTranslations("eval");
  const hintId = React.useId();
  const [confirming, setConfirming] = React.useState(false);
  const start = useStartEvalRun(agentId);
  const del = useDeleteEvalCase();

  const first = item.expected_output[0];
  const more = item.expected_output.length - 1;
  const last = item.last_result;
  const isDraft = item.status === "draft";
  const runHint = isDraft ? t("evalsTab.confirmDraftFirst") : running ? t("common.runInProgress") : null;
  const startError = start.error && isInlineEvalError(start.error) ? start.error.message : null;
  const delError = del.error && isInlineEvalError(del.error) ? del.error.message : null;

  const summary = last
    ? [
        item.type === "must_find"
          ? t("evalsTab.summaryMustFind", { expected: last.expected, matched: last.matched })
          : t("evalsTab.summaryMustNotFlag", { expected: last.expected, flagged: last.matched }),
        last.near_misses > 0 ? t("evalsTab.summaryNearMisses", { count: last.near_misses }) : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  return (
    <li style={s.row}>
      <div style={s.main}>
        <div style={s.line}>
          <span className="mono" style={s.name}>
            {item.name}
          </span>
          <Badge>{t(`common.type.${item.type}`)}</Badge>
          <EvalStatusLabel status={caseStatusKey(item)} />
        </div>
        <div style={s.line}>
          {first ? (
            <>
              <Badge icon={CAT[first.category].icon}>{CAT[first.category].label}</Badge>
              {first.severity ? <SeverityBadge severity={first.severity} compact /> : null}
              {more > 0 ? <span style={s.more}>{t("evalsTab.moreExpectations", { count: more })}</span> : null}
            </>
          ) : null}
          {summary ? <span style={s.summary}>{summary}</span> : null}
        </div>
      </div>
      <div style={s.actions}>
        <Button
          size="sm"
          icon="Play"
          loading={start.isPending}
          aria-disabled={runHint ? "true" : undefined}
          title={runHint ?? undefined}
          aria-label={t("evalsTab.runLabel", { name: item.name })}
          aria-describedby={runHint ? hintId : undefined}
          onClick={() => {
            if (runHint) return;
            start.mutate({ caseIds: [item.id] });
          }}
        >
          {t("evalsTab.run")}
        </Button>
        {runHint ? (
          <span id={hintId} style={s.hint}>
            {runHint}
          </span>
        ) : null}
        <Button
          size="sm"
          kind="ghost"
          icon="Edit"
          aria-label={t("evalsTab.editLabel", { name: item.name })}
          onClick={() => onEdit(item.id)}
        >
          {t("evalsTab.edit")}
        </Button>
        <Button
          size="sm"
          kind="danger"
          icon="Trash"
          aria-label={t("evalsTab.deleteLabel", { name: item.name })}
          onClick={() => {
            del.reset();
            setConfirming(true);
          }}
        >
          {t("evalsTab.delete")}
        </Button>
      </div>
      {startError ? (
        <div role="alert" style={s.error}>
          {startError}
        </div>
      ) : null}
      {confirming ? (
        <ConfirmDialog
          title={t("evalsTab.deleteTitle")}
          body={t("evalsTab.deleteBody", { name: item.name })}
          confirmLabel={t("evalsTab.deleteConfirm")}
          cancelLabel={t("evalsTab.deleteCancel")}
          confirmKind="danger"
          pending={del.isPending}
          error={delError}
          onCancel={() => setConfirming(false)}
          onConfirm={() => del.mutate({ id: item.id, agentId }, { onSuccess: () => setConfirming(false) })}
        />
      ) : null}
    </li>
  );
}
