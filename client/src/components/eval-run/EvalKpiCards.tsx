import React from "react";
import { useTranslations } from "next-intl";
import { MetricCard } from "@devdigest/ui";
import type { EvalRunHistory } from "@devdigest/shared";
import { formatPp, formatRatio } from "./format";
import { s } from "./styles";

type TrendKey = "recall" | "precision" | "citation_accuracy" | "pass_rate";

/**
 * KPI cards of the headline run: recall, precision, citation accuracy, cases passed "p / s",
 * errors and invalid citations, with pp deltas against the previous headline run and an optional
 * sparkline per ratio. Reviewed recall and precision appear once a verdict exists (SPEC-05 AC-33,
 * AC-34, AC-104, AC-130).
 * @param props.history The agent's run history response.
 * @param props.withTrend Show a sparkline on the ratio cards.
 * @returns The card grid, or dashes with "No eval runs yet" without a headline run.
 */
export function EvalKpiCards({ history, withTrend = false }: { history: EvalRunHistory; withTrend?: boolean }) {
  const t = useTranslations("eval.common");
  const dash = t("dash");
  const h = history.headline;
  const deltas = history.deltas;

  /**
   * @param key The trend metric.
   * @returns The chronological series, or undefined when trends are off.
   */
  const trendOf = (key: TrendKey) => (withTrend ? history.trend.map((p) => p[key]) : undefined);

  /**
   * @param ratio A 0..1 value.
   * @returns The formatted percentage or the dash.
   */
  const pct = (ratio: number | null | undefined) => formatRatio(ratio) ?? dash;

  /**
   * @param pp A delta in percentage points.
   * @returns Delta props for MetricCard, empty when unknown.
   */
  const deltaProps = (pp: number | null | undefined) => {
    const text = formatPp(pp);
    return pp == null || text == null ? {} : { delta: pp, deltaText: t("deltaPp", { value: text }) };
  };

  if (!h) {
    const labels = [
      t("metrics.recall"),
      t("metrics.precision"),
      t("metrics.citationAccuracy"),
      t("metrics.casesPassed"),
      t("metrics.errors"),
      t("metrics.invalidCitations"),
    ];
    return (
      <div style={s.kpiRoot}>
        <div style={s.kpiRow}>
          {labels.map((label) => (
            <div key={label} style={s.kpiCell}>
              <MetricCard label={label} value={dash} />
            </div>
          ))}
        </div>
        <div style={s.kpiEmpty}>{t("noRunsYet")}</div>
      </div>
    );
  }

  const scored = h.cases_passed + h.cases_failed;
  const reviewedFooter = (
    <span style={s.reviewedLabel}>{t("reviewed", { reviewed: h.pairs_reviewed, total: h.pairs_total })}</span>
  );

  return (
    <div style={s.kpiRoot}>
      <div style={s.kpiRow}>
        <div style={s.kpiCell}>
          <MetricCard label={t("metrics.recall")} value={pct(h.recall)} trend={trendOf("recall")} {...deltaProps(deltas?.recall)} />
        </div>
        <div style={s.kpiCell}>
          <MetricCard
            label={t("metrics.precision")}
            value={pct(h.precision)}
            trend={trendOf("precision")}
            {...deltaProps(deltas?.precision)}
          />
        </div>
        <div style={s.kpiCell}>
          <MetricCard
            label={t("metrics.citationAccuracy")}
            value={pct(h.citation_accuracy)}
            trend={trendOf("citation_accuracy")}
            {...deltaProps(deltas?.citation_accuracy)}
          />
        </div>
        <div style={s.kpiCell}>
          <MetricCard
            label={t("metrics.casesPassed")}
            value={t("passRatio", { passed: h.cases_passed, scored })}
            trend={trendOf("pass_rate")}
            {...deltaProps(deltas?.pass_rate)}
          />
        </div>
        <div style={s.kpiCell}>
          <MetricCard label={t("metrics.errors")} value={h.cases_error} />
        </div>
        <div style={s.kpiCell}>
          <MetricCard label={t("metrics.invalidCitations")} value={h.invalid_citations} />
        </div>
      </div>
      {h.pairs_reviewed > 0 ? (
        <div style={s.kpiRow}>
          <div style={s.kpiCell}>
            <MetricCard
              label={t("reviewedMetric", { metric: t("metrics.recall") })}
              value={pct(h.reviewed_recall)}
              footer={reviewedFooter}
            />
          </div>
          <div style={s.kpiCell}>
            <MetricCard
              label={t("reviewedMetric", { metric: t("metrics.precision") })}
              value={pct(h.reviewed_precision)}
              footer={reviewedFooter}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
