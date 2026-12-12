"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { LineChart } from "@devdigest/ui";
import type { EvalTrendPoint } from "@devdigest/shared";
import { CHART_SIZE, SERIES_COLORS } from "./constants";
import { buildSeries, chronological, datasetMarkers } from "./helpers";
import { s } from "./styles";

/**
 * Metric trend of the agent's headline runs: recall, precision and citation accuracy on a fixed
 * 0..1 axis, null metrics as gaps, and a marker at each dataset switch (SPEC-05 AC-131, AC-132).
 * @param props.trend The trend points from the run history.
 * @returns The chart with its legend, or nothing without points.
 */
export function TrendChart({ trend }: { trend: EvalTrendPoint[] }) {
  const t = useTranslations("eval");
  if (trend.length === 0) return null;
  const points = chronological(trend);
  const names: [string, string, string] = [
    t("common.metrics.recall"),
    t("common.metrics.precision"),
    t("common.metrics.citationAccuracy"),
  ];
  const colors: [string, string, string] = [SERIES_COLORS.recall, SERIES_COLORS.precision, SERIES_COLORS.citation];

  return (
    <section style={s.root} aria-label={t("agentPage.trendTitle")}>
      <h2 style={s.title}>{t("agentPage.trendTitle")}</h2>
      <div style={s.legend}>
        {names.map((name, i) => (
          <span key={name} style={s.legendItem}>
            <span style={{ ...s.swatch, background: colors[i] }} aria-hidden="true" />
            {name}
          </span>
        ))}
      </div>
      <LineChart
        series={buildSeries(points, names, colors)}
        markers={datasetMarkers(points, t("agentPage.datasetChanged"))}
        yMin={0}
        yMax={1}
        w={CHART_SIZE.w}
        h={CHART_SIZE.h}
        ariaLabel={t("agentPage.trendTitle")}
      />
    </section>
  );
}
