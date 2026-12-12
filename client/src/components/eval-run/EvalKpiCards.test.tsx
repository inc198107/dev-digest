/**
 * Covers:
 * - ratio cards show values, pp deltas and a dash for null (AC-33, AC-130)
 * - with trends on, recall, precision and citation accuracy each draw a sparkline following the trend, nulls skipped (AC-130)
 * - without trends no sparkline is drawn (AC-130)
 * - no headline run gives dashes and the empty text (AC-34)
 * - reviewed metrics appear once a verdict exists (AC-104)
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalRun, EvalRunHistory } from "@devdigest/shared";
import messages from "../../../messages/en/eval.json";
import { EvalKpiCards } from "./EvalKpiCards";

afterEach(cleanup);

const METRICS: EvalRun = {
  recall: 0.8,
  precision: null,
  citation_accuracy: 0.95,
  reviewed_recall: 0.7,
  reviewed_precision: 0.9,
  cases_passed: 7,
  cases_failed: 2,
  cases_error: 1,
  invalid_citations: 3,
  near_misses: 0,
  unlabelled: 0,
  pairs_total: 10,
  pairs_reviewed: 0,
  duration_ms: null,
  cost_usd: null,
};

const HISTORY: EvalRunHistory = {
  runs: [],
  headline: METRICS,
  previous: METRICS,
  deltas: { recall: 3, precision: null, citation_accuracy: -1.5, pass_rate: 5 },
  trend: [0.6, 0.8].map((recall, i) => ({
    run_id: `r${i}`,
    ran_at: "2026-12-12T10:00:00Z",
    agent_version: 1,
    recall,
    precision: null,
    citation_accuracy: 0.9,
    pass_rate: 0.7,
    cost_usd: null,
    dataset_fingerprint: "abc",
    dataset_changed: false,
  })),
  last_known_cost_usd: null,
};

/**
 * @param history The history to show.
 * @param withTrend Whether sparklines are on.
 */
function renderCards(history: EvalRunHistory, withTrend = false) {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <EvalKpiCards history={history} withTrend={withTrend} />
    </NextIntlClientProvider>,
  );
}

describe("EvalKpiCards", () => {
  it("SPEC-05 AC-33 AC-130 shows ratios, p / s, errors and invalid citations with pp deltas, and a dash for null", () => {
    renderCards(HISTORY, true);

    expect(screen.getByText("Recall")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("+3.0 pp")).toBeInTheDocument();
    expect(screen.getByText("95%")).toBeInTheDocument();
    expect(screen.getByText("-1.5 pp")).toBeInTheDocument();
    /** passed 7, failed 2 → scored 9; error is not scored. */
    expect(screen.getByText("7 / 9")).toBeInTheDocument();
    expect(screen.getByText("+5.0 pp")).toBeInTheDocument();
    expect(screen.getByText("Errors")).toBeInTheDocument();
    expect(screen.getByText("Invalid citations")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    /** precision is null → dash and no delta. */
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText(/Reviewed/)).not.toBeInTheDocument();
  });

  it("SPEC-05 AC-130 with trends each ratio card draws a sparkline following its trend, null points skipped", () => {
    const point = (i: number, recall: number | null, precision: number | null, citation: number | null) => ({
      run_id: `r${i}`,
      ran_at: "2026-12-12T10:00:00Z",
      agent_version: 1,
      recall,
      precision,
      citation_accuracy: citation,
      pass_rate: 0.7,
      cost_usd: null,
      dataset_fingerprint: "abc",
      dataset_changed: false,
    });
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalKpiCards
          history={{
            ...HISTORY,
            trend: [point(0, 0.5, null, 0.9), point(1, 0.6, 0.7, 0.9), point(2, 0.8, 0.9, 0.95)],
          }}
          withTrend
        />
      </NextIntlClientProvider>,
    );

    const vertices = [...container.querySelectorAll("svg[width=\"56\"] path")].map((p) => p.getAttribute("d")!.match(/[ML]/g)!.length);
    /** recall, precision, citation accuracy and pass rate each draw one line */
    expect(vertices).toHaveLength(4);
    /** the precision line skips its null point, the others plot all three */
    expect(vertices.filter((n) => n === 2)).toHaveLength(1);
    expect(vertices.filter((n) => n === 3)).toHaveLength(3);
  });

  it("SPEC-05 AC-130 without trends no sparkline is drawn", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalKpiCards history={HISTORY} />
      </NextIntlClientProvider>,
    );

    /** a card without trend data renders no sparkline (the 56 x 20 trend svg) */
    expect(container.querySelectorAll('svg[width="56"]')).toHaveLength(0);
  });

  it("SPEC-05 AC-34 without a headline run every card is a dash and the empty text shows", () => {
    renderCards({ ...HISTORY, headline: null, previous: null, deltas: null, trend: [] });

    expect(screen.getByText("No eval runs yet")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(6);
  });

  it("SPEC-05 AC-104 reviewed recall and precision appear with the pair label once a verdict exists", () => {
    renderCards({ ...HISTORY, headline: { ...METRICS, pairs_reviewed: 4 } });

    expect(screen.getByText("Reviewed Recall")).toBeInTheDocument();
    expect(screen.getByText("Reviewed Precision")).toBeInTheDocument();
    expect(screen.getAllByText("Reviewed · 4 of 10 pairs")).toHaveLength(2);
    expect(screen.getByText("70%")).toBeInTheDocument();
    expect(screen.getByText("90%")).toBeInTheDocument();
  });
});
