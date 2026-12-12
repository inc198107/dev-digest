"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { EvalCompare, EvalCompareCase } from "@devdigest/shared";
import { useEvalCompare } from "@/lib/hooks/eval";
import { EvalStatusLabel } from "@/components/eval-run";
import { formatCostDelta, metricsOf, ppText, promptDiff, ratioText, skillVersions, type MetricsMode } from "./helpers";
import { s } from "./styles";

/**
 * Compare modal of two runs: old / new / delta table (mechanical by default, switch to reviewed),
 * dataset and configuration changes, status flips and the cases that cannot be compared. Every
 * number comes from the server, which computes them over the cases scored in both runs
 * (SPEC-05 AC-115..AC-122, AC-146, AC-151).
 * @param props.oldId The earlier-started run.
 * @param props.newId The later-started run.
 * @param props.onClose Called on Escape, the close button and the backdrop.
 * @returns The modal.
 */
export function CompareModal({ oldId, newId, onClose }: { oldId: string; newId: string; onClose: () => void }) {
  const t = useTranslations("eval");
  const { data, isLoading, isError, refetch } = useEvalCompare(oldId, newId);

  let content: React.ReactNode;
  if (isLoading) {
    content = (
      <div style={s.state} role="status">
        {t("compare.loading")}
      </div>
    );
  } else if (isError || !data) {
    content = (
      <div style={s.stateError} role="alert">
        {t("compare.loadError")}
        <Button kind="secondary" size="sm" onClick={() => void refetch()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  } else {
    content = <CompareBody data={data} />;
  }

  return (
    <Modal
      trapFocus
      width={880}
      title={t("compare.title")}
      subtitle={data ? t("compare.subtitle", { old: data.old.agent_version, new: data.new.agent_version }) : undefined}
      onClose={onClose}
    >
      {content}
    </Modal>
  );
}

/**
 * @param props.data The loaded comparison.
 * @returns The modal body.
 */
function CompareBody({ data }: { data: EvalCompare }) {
  const t = useTranslations("eval");
  const [mode, setMode] = React.useState<MetricsMode>("mechanical");
  const dash = t("common.dash");
  const m = metricsOf(data, mode);
  const diff = data.config.same ? null : promptDiff(data.old.config_snapshot, data.new.config_snapshot);
  const oldCfg = data.old.config_snapshot;
  const newCfg = data.new.config_snapshot;

  const rows: { label: string; old: string; new: string; delta: string }[] = [
    { label: t("common.metrics.recall"), ...ratioRow(m.recall, dash, t("common.deltaPp", { value: ppText(m.recall.delta) ?? "" })) },
    { label: t("common.metrics.precision"), ...ratioRow(m.precision, dash, t("common.deltaPp", { value: ppText(m.precision.delta) ?? "" })) },
    {
      label: t("common.metrics.citationAccuracy"),
      ...ratioRow(m.citation_accuracy, dash, t("common.deltaPp", { value: ppText(m.citation_accuracy.delta) ?? "" })),
    },
    {
      label: t("common.metrics.cost"),
      old: formatCostDelta(m.cost_usd.old)?.replace(/^\+/, "") ?? dash,
      new: formatCostDelta(m.cost_usd.new)?.replace(/^\+/, "") ?? dash,
      delta: formatCostDelta(m.cost_usd.delta) ?? dash,
    },
  ];

  return (
    <div style={s.body}>
      <div style={s.topRow}>
        <span style={s.muted}>{t("compare.comparableCount", { count: data.comparable_cases })}</span>
        <div style={s.switchGroup} role="group" aria-label={t("compare.metricsSwitch")}>
          {(["mechanical", "reviewed"] as const).map((k) => (
            <Button key={k} size="sm" kind={mode === k ? "primary" : "ghost"} aria-pressed={mode === k} onClick={() => setMode(k)}>
              {t(`compare.${k}`)}
            </Button>
          ))}
        </div>
      </div>
      {data.comparable_cases === 0 ? <span style={s.muted}>{t("compare.noComparable")}</span> : null}

      <table style={s.table}>
        <thead>
          <tr>
            <th style={s.th} scope="col">
              {t("compare.metric")}
            </th>
            <th style={s.th} scope="col">
              {t("compare.old")}
            </th>
            <th style={s.th} scope="col">
              {t("compare.new")}
            </th>
            <th style={s.th} scope="col">
              {t("compare.delta")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th style={s.rowHead} scope="row">
                {r.label}
              </th>
              <td style={s.td}>{r.old}</td>
              <td style={s.td}>{r.new}</td>
              <td style={s.td}>{r.delta}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section style={s.section}>
        <div>
          {data.dataset.same
            ? t("compare.sameDataset")
            : t("compare.datasetChanged", { added: data.dataset.added, removed: data.dataset.removed, edited: data.dataset.edited })}
        </div>
        {data.config.same ? (
          <div>{t("compare.sameConfig")}</div>
        ) : (
          <>
            {oldCfg.provider !== newCfg.provider ? <div>{t("compare.providerChange", { old: oldCfg.provider, new: newCfg.provider })}</div> : null}
            {oldCfg.model !== newCfg.model ? <div>{t("compare.modelChange", { old: oldCfg.model, new: newCfg.model })}</div> : null}
            {oldCfg.strategy !== newCfg.strategy ? <div>{t("compare.strategyChange", { old: oldCfg.strategy, new: newCfg.strategy })}</div> : null}
            {diff ? (
              <>
                <h3 style={s.h3}>{t("compare.systemPrompt")}</h3>
                <div style={s.diff} role="region" aria-label={t("compare.systemPrompt")} tabIndex={0}>
                  {diff.map((row, i) =>
                    row.kind === "skip" ? (
                      <div key={`skip-${i}`} style={s.diffSkip}>
                        {t("compare.unchangedLines", { count: row.count })}
                      </div>
                    ) : (
                      <div
                        key={`${row.oldNo ?? "-"}:${row.newNo ?? "-"}`}
                        data-diff={row.kind}
                        style={{ ...s.diffLine, ...(row.kind === "add" ? s.diffAdd : row.kind === "del" ? s.diffDel : null) }}
                      >
                        <span style={s.diffMark} aria-hidden="true">
                          {row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "}
                        </span>
                        <span>{row.text}</span>
                      </div>
                    ),
                  )}
                </div>
              </>
            ) : null}
            <SkillList title={t("compare.skillsAdded")} items={data.config.skills_added} />
            <SkillList title={t("compare.skillsRemoved")} items={data.config.skills_removed} />
            <SkillList
              title={t("compare.skillsChanged")}
              items={data.config.skills_changed.map((name) => {
                const v = skillVersions(name, oldCfg, newCfg);
                return v.old != null && v.new != null ? t("compare.skillVersionChange", { name, old: v.old, new: v.new }) : name;
              })}
            />
          </>
        )}
      </section>

      <CaseList title={t("compare.flips")} cases={data.flips} emptyText={t("compare.noFlips")} />
      {data.not_comparable.length > 0 ? <CaseList title={t("compare.notComparable")} cases={data.not_comparable} /> : null}
    </div>
  );
}

/**
 * @param v One metric on both sides.
 * @param dash The translated dash.
 * @param delta The already formatted delta text.
 * @returns The three cells of a percentage row; a missing value shows the dash.
 */
function ratioRow(v: { old: number | null; new: number | null; delta: number | null }, dash: string, delta: string) {
  return {
    old: ratioText(v.old) ?? dash,
    new: ratioText(v.new) ?? dash,
    delta: v.delta == null ? dash : delta,
  };
}

/**
 * @param props.title The list heading.
 * @param props.items Plain-text entries.
 * @returns The list, or nothing when empty.
 */
function SkillList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div style={s.section}>
      <h3 style={s.h3}>{title}</h3>
      <ul style={s.list}>
        {items.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * @param props.title The list heading.
 * @param props.cases Cases with their outcome on each side.
 * @param props.emptyText Text for an empty list; omitted renders only the heading.
 * @returns A list of case names with an old and a new status, each an icon plus text.
 */
function CaseList({ title, cases, emptyText }: { title: string; cases: EvalCompareCase[]; emptyText?: string }) {
  return (
    <section style={s.section}>
      <h3 style={s.h3}>{title}</h3>
      {cases.length === 0 ? (
        emptyText ? <span style={s.muted}>{emptyText}</span> : null
      ) : (
        <ul style={s.list}>
          {cases.map((c, i) => (
            <li key={`${c.case_id ?? "deleted"}:${i}`} style={s.caseRow}>
              <span style={s.caseName}>{c.case_name}</span>
              <EvalStatusLabel status={c.old} />
              <span style={s.arrow} aria-hidden="true">
                →
              </span>
              <EvalStatusLabel status={c.new} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
