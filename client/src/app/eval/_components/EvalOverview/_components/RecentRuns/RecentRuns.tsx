import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { EvalStatusLabel, formatRatio } from "@/components/eval-run";
import { formatWhen, passCounts } from "../../helpers";
import { s } from "../../styles";

const COLUMNS = ["agent", "started", "version", "recall", "precision", "citation", "casesPassed", "errors", "status"] as const;

/**
 * The most recent runs across agents (SPEC-05 AC-128, AC-145).
 * @param props.runs The runs to show, newest first, already limited.
 * @returns The table, or a muted note when there are no runs.
 */
export function RecentRuns({ runs }: { runs: EvalRunRecord[] }) {
  const t = useTranslations("eval");
  const dash = t("common.dash");
  const pct = (v: number | null | undefined) => formatRatio(v) ?? dash;

  if (runs.length === 0) return <p style={s.muted}>{t("dashboard.noRecentRuns")}</p>;

  return (
    <table style={s.table}>
      <thead>
        <tr>
          {COLUMNS.map((c) => (
            <th key={c} scope="col" style={s.th}>
              {t(`dashboard.columns.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const { passed, scored } = passCounts(r.metrics);
          return (
            <tr key={r.id}>
              <td style={s.td}>{r.agent_name ?? dash}</td>
              <td style={s.td}>{formatWhen(r.ran_at, true)}</td>
              <td style={s.td}>v{r.agent_version}</td>
              <td style={s.td}>{pct(r.metrics.recall)}</td>
              <td style={s.td}>{pct(r.metrics.precision)}</td>
              <td style={s.td}>{pct(r.metrics.citation_accuracy)}</td>
              <td style={s.td}>{t("common.passRatio", { passed, scored })}</td>
              <td style={s.td}>{r.metrics.cases_error}</td>
              <td style={s.td}>
                <EvalStatusLabel status={r.status} scope="run" />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
