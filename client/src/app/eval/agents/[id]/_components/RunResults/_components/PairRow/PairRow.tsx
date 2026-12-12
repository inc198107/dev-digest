"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Markdown } from "@devdigest/ui";
import type { EvalCaseResult, EvalPair, EvalPairVerdict } from "@devdigest/shared";
import { useSetEvalVerdict } from "@/lib/hooks/eval";
import { PAIR_KIND_VISUAL } from "../../constants";
import { verdictForKind } from "../../helpers";
import { FixCaseDialog } from "../FixCaseDialog/FixCaseDialog";
import { s } from "../../styles";

/**
 * One expectation/finding pair: "expected title ↔ actual title" with both locations, the
 * near-miss label, the finding's rationale and suggestion as Markdown, and the verdict actions
 * (SPEC-05 AC-96, AC-98, AC-99, AC-100, AC-105, AC-147). Titles come from the result's frozen
 * `expectations` and `findings` by the pair's indexes; nothing is recomputed.
 * @param props.runId The run, for the verdict mutation.
 * @param props.result The case result the pair belongs to.
 * @param props.pair The pair.
 * @param props.pairIndex The pair's position in `result.pairs`.
 * @returns The list item, or null when an index points outside the stored lists.
 */
export function PairRow({
  runId,
  result,
  pair,
  pairIndex,
}: {
  runId: string;
  result: EvalCaseResult;
  pair: EvalPair;
  pairIndex: number;
}) {
  const t = useTranslations("eval.results");
  const verdictMutation = useSetEvalVerdict(runId);
  const [fixOpen, setFixOpen] = React.useState(false);
  const expectation = result.expectations[pair.expectation_index];
  const finding = result.findings[pair.finding_index];
  if (!expectation || !finding) return null;
  const visual = PAIR_KIND_VISUAL[pair.kind];

  /**
   * @param verdict The verdict to store, or null to undo.
   * @returns Nothing; fires the mutation.
   */
  const send = (verdict: EvalPairVerdict | null) =>
    verdictMutation.mutate({ result_id: result.id, pair_index: pairIndex, verdict });

  return (
    <li style={s.pair}>
      <div style={s.pairHead}>
        <Badge icon={visual.icon} color={visual.color} bg={visual.bg}>
          {t(`kind.${pair.kind}`)}
        </Badge>
        {pair.kind === "near_miss" ? <span style={s.nearMissNote}>{t("nearMissLabel")}</span> : null}
      </div>
      <div style={s.sides}>
        <div style={s.side}>
          <span style={s.sideLabel}>{t("expected")}</span>
          <span style={s.sideTitle}>{expectation.title ?? expectation.file}</span>
          <span style={s.sideLoc}>
            {t("location", { file: expectation.file, start: expectation.start_line, end: expectation.end_line })}
          </span>
        </div>
        <div style={s.side}>
          <span style={s.sideLabel}>{t("actual")}</span>
          <span style={s.sideTitle}>{finding.title}</span>
          <span style={s.sideLoc}>
            {t("location", { file: finding.file, start: finding.start_line, end: finding.end_line })}
          </span>
        </div>
      </div>
      <div style={s.prose}>
        <Markdown>{finding.rationale}</Markdown>
        <Markdown>{finding.suggestion}</Markdown>
      </div>
      <div style={s.actions}>
        {pair.verdict ? (
          <>
            <span style={s.verdict}>{t(`verdict.${pair.verdict}`)}</span>
            <Button kind="ghost" size="sm" loading={verdictMutation.isPending} onClick={() => send(null)}>
              {t("undoVerdict")}
            </Button>
            <Button kind="secondary" size="sm" onClick={() => setFixOpen(true)}>
              {t("fixCase")}
            </Button>
          </>
        ) : (
          <Button kind="secondary" size="sm" loading={verdictMutation.isPending} onClick={() => send(verdictForKind(pair.kind))}>
            {pair.kind === "near_miss" ? t("actuallyCorrect") : t("wrongIssue")}
          </Button>
        )}
      </div>
      {verdictMutation.error ? (
        <div role="alert" style={s.inlineError}>
          {verdictMutation.error.message}
        </div>
      ) : null}
      {fixOpen && pair.verdict ? (
        <FixCaseDialog result={result} pair={pair} verdict={pair.verdict} onClose={() => setFixOpen(false)} />
      ) : null}
    </li>
  );
}
