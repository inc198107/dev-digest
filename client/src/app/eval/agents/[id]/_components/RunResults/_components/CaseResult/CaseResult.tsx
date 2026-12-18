"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalCaseResult } from "@devdigest/shared";
import { EvalStatusLabel, formatCost } from "@/components/eval-run";
import { formatSeconds } from "../../helpers";
import { PairRow } from "../PairRow/PairRow";
import { s } from "../../styles";

/**
 * One case of a run: status, name, counters, error text and its pairs (SPEC-05 AC-96, AC-145).
 * Names, titles and messages are rendered as text only (AC-147).
 * @param props.runId The run, passed on to the verdict mutation.
 * @param props.result The case result.
 * @returns The list item.
 */
export function CaseResult({ runId, result }: { runId: string; result: EvalCaseResult }) {
  const t = useTranslations("eval.results");
  const c = useTranslations("eval.common");
  const seconds = formatSeconds(result.duration_ms);
  const cost = formatCost(result.cost_usd);

  return (
    <li style={s.case}>
      <div style={s.caseHead}>
        <EvalStatusLabel status={result.status} />
        <span style={s.caseName}>{result.case_name}</span>
        <span style={s.meta}>{c(`type.${result.case_type}`)}</span>
      </div>
      <div style={s.caseStats}>
        <span>{t("unlabelled", { count: result.unlabelled_count })}</span>
        <span>{t("invalidCitations", { count: result.dropped_count })}</span>
        <span>
          {c("metrics.duration")}: {seconds == null ? c("dash") : c("durationSeconds", { seconds })}
        </span>
        <span>
          {c("metrics.cost")}: {cost ?? c("dash")}
        </span>
      </div>
      {result.status === "error" && result.error ? (
        <div style={s.caseError}>{t("error", { message: result.error })}</div>
      ) : null}
      {result.pairs.length === 0 && result.status !== "error" ? (
        <div style={s.muted}>{t("noPairs")}</div>
      ) : (
        <ul style={s.pairs}>
          {result.pairs.map((p, i) => (
            <PairRow key={`${p.expectation_index}-${p.finding_index}`} runId={runId} result={result} pair={p} pairIndex={i} />
          ))}
        </ul>
      )}
    </li>
  );
}
