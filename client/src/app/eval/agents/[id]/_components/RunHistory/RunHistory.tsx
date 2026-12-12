"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, EmptyState, IconBtn } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { EvalStatusLabel, formatCost, formatRatio, shortHash } from "@/components/eval-run";
import { CompareModal } from "../CompareModal";
import { formatStarted, isTerminal, newestFirst, orderForCompare, toggleSelection } from "./helpers";
import { s } from "./styles";

/**
 * Run history of one agent: a row per run, newest first, with metrics, an "open results" action,
 * a selection checkbox on finished runs and the Compare action for exactly two selected runs
 * (SPEC-05 AC-104, AC-109..AC-115, AC-134, AC-145).
 * @param props.runs The agent's runs.
 * @param props.openRunId The run whose results panel is open, or null.
 * @param props.onOpen Called with a run id when its "Open" action is activated.
 * @returns The table, or the empty state without runs.
 */
export function RunHistory({
  runs,
  openRunId,
  onOpen,
}: {
  runs: EvalRunRecord[];
  openRunId: string | null;
  onOpen: (runId: string) => void;
}) {
  const t = useTranslations("eval");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [compareOpen, setCompareOpen] = React.useState(false);

  if (runs.length === 0) {
    return <EmptyState icon="TrendingUp" title={t("history.empty")} />;
  }

  const rows = newestFirst(runs);
  const finished = new Set(rows.filter(isTerminal).map((r) => r.id));
  const valid = selected.filter((id) => finished.has(id));
  const pair = orderForCompare(runs, valid);
  const dash = t("common.dash");

  /**
   * @param ratio A 0..1 value.
   * @returns The percentage or the dash.
   */
  const pct = (ratio: number | null | undefined) => formatRatio(ratio) ?? dash;

  return (
    <section style={s.root} aria-label={t("history.title")}>
      <div style={s.head}>
        <h2 style={s.title}>{t("history.title")}</h2>
        <Button kind={pair ? "primary" : "ghost"} size="sm" icon="Layers" disabled={!pair} onClick={() => setCompareOpen(true)}>
          {t("history.compare")}
        </Button>
      </div>
      <div style={s.scroll}>
        <table style={s.table}>
          <thead>
            <tr>
              {(["started", "status", "config", "dataset", "recall", "precision", "citation", "casesPassed", "invalid", "nearMisses", "errors", "cost"] as const).map(
                (k) => (
                  <th key={k} style={s.th} scope="col">
                    {t(`history.columns.${k}`)}
                  </th>
                ),
              )}
              <th style={s.th} scope="col">
                <span style={s.srOnly}>{t("history.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((run) => {
              const m = run.metrics;
              const time = formatStarted(run.ran_at);
              const reviewed = m.pairs_reviewed > 0;
              return (
                <tr key={run.id} style={run.id === openRunId ? s.rowOpen : undefined}>
                  <td style={{ ...s.td, ...s.nowrap }}>
                    <time dateTime={run.ran_at}>{time}</time>
                  </td>
                  <td style={s.td}>
                    <EvalStatusLabel status={run.status} scope="run" />
                    {reviewed ? (
                      <span style={s.reviewed}>{t("common.reviewed", { reviewed: m.pairs_reviewed, total: m.pairs_total })}</span>
                    ) : null}
                  </td>
                  <td style={s.td}>
                    <span style={s.meta}>
                      {t("common.runMeta", { version: run.agent_version, model: run.model, hash: shortHash(run.config_hash) ?? dash })}
                    </span>
                  </td>
                  <td style={s.td}>
                    <span style={s.meta}>
                      {t("common.datasetMeta", { hash: shortHash(run.dataset_fingerprint) ?? dash, count: run.cases_total })}
                    </span>
                  </td>
                  <td style={s.td}>
                    {pct(m.recall)}
                    {reviewed ? <span style={s.reviewed}>{t("history.reviewedValue", { value: pct(m.reviewed_recall) })}</span> : null}
                  </td>
                  <td style={s.td}>
                    {pct(m.precision)}
                    {reviewed ? <span style={s.reviewed}>{t("history.reviewedValue", { value: pct(m.reviewed_precision) })}</span> : null}
                  </td>
                  <td style={s.td}>{pct(m.citation_accuracy)}</td>
                  <td style={{ ...s.td, ...s.nowrap }}>{t("common.passRatio", { passed: m.cases_passed, scored: m.cases_passed + m.cases_failed })}</td>
                  <td style={s.td}>{m.invalid_citations}</td>
                  <td style={s.td}>{m.near_misses}</td>
                  <td style={s.td}>{m.cases_error}</td>
                  <td style={s.td}>{formatCost(m.cost_usd) ?? dash}</td>
                  <td style={s.td}>
                    <div style={s.actions}>
                      <IconBtn icon="Eye" label={t("history.open", { time })} active={run.id === openRunId} onClick={() => onOpen(run.id)} />
                      {isTerminal(run) ? (
                        <Checkbox
                          checked={valid.includes(run.id)}
                          onChange={() => setSelected(toggleSelection(valid, run.id))}
                          ariaLabel={t("history.select", { time, version: run.agent_version })}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {compareOpen && pair ? <CompareModal oldId={pair.oldId} newId={pair.newId} onClose={() => setCompareOpen(false)} /> : null}
    </section>
  );
}
