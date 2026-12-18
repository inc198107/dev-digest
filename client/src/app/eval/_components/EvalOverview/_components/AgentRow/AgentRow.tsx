import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalDashboardAgent } from "@devdigest/shared";
import { formatRatio } from "@/components/eval-run";
import { AGENT_EVAL_HREF, SPARKLINE_SIZE } from "../../constants";
import { formatWhen, passCounts } from "../../helpers";
import { s } from "../../styles";

/**
 * One agent of the overview: name, model, headline, recall sparkline and the headline metrics;
 * the whole row is a link to the agent's eval dashboard (SPEC-05 AC-125..AC-127). Each metric carries
 * a visible caption, and the link's description repeats them, because its label names only the agent.
 * @param props.agent The dashboard agent.
 * @returns The row.
 */
export function AgentRow({ agent }: { agent: EvalDashboardAgent }) {
  const t = useTranslations("eval");
  const dash = t("common.dash");
  const h = agent.headline;
  const pct = (v: number | null | undefined) => formatRatio(v) ?? dash;
  const idBase = React.useId();
  const metrics = [
    { key: "recall", label: t("common.metrics.recall"), value: pct(h?.recall) },
    { key: "precision", label: t("common.metrics.precision"), value: pct(h?.precision) },
    { key: "citation", label: t("history.columns.citation"), value: pct(h?.citation_accuracy) },
  ].map((m) => ({ ...m, id: `${idBase}-${m.key}` }));

  let headline: string;
  if (!h) {
    headline = t("common.noRunsYet");
  } else {
    const { passed, scored } = passCounts(h);
    const line =
      agent.headline_version !== null && agent.headline_ran_at !== null
        ? t("dashboard.headlineLine", {
            version: agent.headline_version,
            date: formatWhen(agent.headline_ran_at),
            passed,
            scored,
          })
        : t("common.passRatio", { passed, scored });
    headline = h.cases_error > 0 ? line + t("dashboard.headlineErrors", { count: h.cases_error }) : line;
  }

  return (
    <li>
      <Link
        href={`${AGENT_EVAL_HREF}${agent.agent_id}`}
        aria-label={t("dashboard.openAgent", { name: agent.agent_name })}
        aria-describedby={metrics.map((m) => m.id).join(" ")}
        style={s.rowLink}
      >
        <span style={s.cell}>
          <span style={s.name}>{agent.agent_name}</span>
          <span style={s.model}>{agent.model}</span>
        </span>
        <span style={{ ...s.cell, ...s.headline }}>{headline}</span>
        <span style={s.cell} aria-hidden="true">
          <Sparkline data={agent.recall_trend} w={SPARKLINE_SIZE.w} h={SPARKLINE_SIZE.h} />
        </span>
        {metrics.map((m) => (
          <span key={m.key} id={m.id} style={s.metric}>
            <span style={s.metricLabel}>{m.label}</span>{" "}
            <span>{m.value}</span>
          </span>
        ))}
      </Link>
    </li>
  );
}
