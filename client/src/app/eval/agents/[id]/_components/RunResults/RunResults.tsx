"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRun } from "@devdigest/shared";
import { useEvalRun } from "@/lib/hooks/eval";
import { EvalStatusLabel, formatCost, formatRatio, shortHash } from "@/components/eval-run";
import { formatSeconds } from "./helpers";
import { CaseResult } from "./_components/CaseResult/CaseResult";
import { s } from "./styles";

export interface RunResultsProps {
  /** The run to show. */
  runId: string;
  /** Called by the "Back to history" button; the button is hidden without it. */
  onClose?: () => void;
}

/**
 * Results panel of one eval run: mechanical metrics (with reviewed recall and precision once a
 * verdict exists), then every case with its pairs, manual verdict actions and the case-fix dialog.
 * Mounted by the agent page as a panel, not a modal (SPEC-05 AC-96, AC-104, D29).
 * @param props.runId The run to load through `useEvalRun`.
 * @param props.onClose Optional close handler for the panel.
 * @returns The panel, or a loading or error state.
 */
export function RunResults({ runId, onClose }: RunResultsProps) {
  const t = useTranslations("eval.results");
  const c = useTranslations("eval.common");
  const { data: run, isLoading, isError, refetch } = useEvalRun(runId);

  /**
   * @param ratio A 0..1 value.
   * @returns The percentage or the dash.
   */
  const pct = (ratio: number | null | undefined) => formatRatio(ratio) ?? c("dash");

  if (isLoading) return <div style={s.state} role="status">{t("loading")}</div>;
  if (isError || !run) {
    return (
      <div style={s.stateError} role="alert">
        {t("loadError")}
        <Button kind="secondary" size="sm" onClick={() => void refetch()}>
          {c("retry")}
        </Button>
      </div>
    );
  }

  const m: EvalRun = run.metrics;
  const scored = m.cases_passed + m.cases_failed;
  const cost = formatCost(m.cost_usd) ?? c("dash");
  const seconds = formatSeconds(m.duration_ms);
  const reviewed = m.pairs_reviewed > 0;
  const reviewedLabel = c("reviewed", { reviewed: m.pairs_reviewed, total: m.pairs_total });
  const results = [...run.results].sort((a, b) => a.position - b.position);

  const metrics: { label: string; value: string; reviewed?: boolean }[] = [
    { label: c("metrics.recall"), value: pct(m.recall) },
    { label: c("metrics.precision"), value: pct(m.precision) },
    { label: c("metrics.citationAccuracy"), value: pct(m.citation_accuracy) },
    { label: c("metrics.casesPassed"), value: c("passRatio", { passed: m.cases_passed, scored }) },
    { label: c("metrics.errors"), value: String(m.cases_error) },
    { label: c("metrics.invalidCitations"), value: String(m.invalid_citations) },
    { label: c("metrics.nearMisses"), value: String(m.near_misses) },
    { label: c("metrics.unlabelled"), value: String(m.unlabelled) },
    { label: c("metrics.cost"), value: cost },
    { label: c("metrics.duration"), value: seconds == null ? c("dash") : c("durationSeconds", { seconds }) },
  ];
  if (reviewed) {
    metrics.splice(
      2,
      0,
      { label: c("reviewedMetric", { metric: c("metrics.recall") }), value: pct(m.reviewed_recall), reviewed: true },
      { label: c("reviewedMetric", { metric: c("metrics.precision") }), value: pct(m.reviewed_precision), reviewed: true },
    );
  }

  return (
    <section style={s.root} aria-labelledby={`run-results-${runId}`}>
      <div style={s.head}>
        <h2 id={`run-results-${runId}`} style={s.title}>
          {t("title")}
        </h2>
        <EvalStatusLabel status={run.status} scope="run" />
        <span style={s.meta}>
          {c("runMeta", { version: run.agent_version, model: run.model, hash: shortHash(run.config_hash) ?? c("dash") })}
        </span>
        <span style={s.spacer} />
        {onClose ? (
          <Button kind="ghost" size="sm" onClick={onClose}>
            {t("back")}
          </Button>
        ) : null}
      </div>
      <div style={s.metrics}>
        {metrics.map((x) => (
          <div key={x.label} style={s.metric}>
            <span style={s.metricLabel}>{x.label}</span>
            <span style={s.metricValue}>{x.value}</span>
            {x.reviewed ? <span style={s.reviewedLabel}>{reviewedLabel}</span> : null}
          </div>
        ))}
      </div>
      <ul style={s.cases}>
        {results.map((r) => (
          <CaseResult key={r.id} runId={runId} result={r} />
        ))}
      </ul>
    </section>
  );
}
