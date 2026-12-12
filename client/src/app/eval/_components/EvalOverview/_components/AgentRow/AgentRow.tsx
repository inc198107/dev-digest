import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalDashboardAgent, EvalRunRecord } from "@devdigest/shared";
import { formatRatio } from "@/components/eval-run";
import { AGENT_EVAL_HREF, SPARKLINE_SIZE } from "../../constants";
import { formatWhen, headlineRun, passCounts } from "../../helpers";
import { s } from "../../styles";

/**
 * One agent of the overview: name, model, headline, recall sparkline and the headline metrics;
 * the whole row is a link to the agent's eval dashboard (SPEC-05 AC-125..AC-127).
 * @param props.agent The dashboard agent.
 * @param props.runs The recent runs, used to find the headline run's version and date.
 * @returns The row.
 */
export function AgentRow({ agent, runs }: { agent: EvalDashboardAgent; runs: EvalRunRecord[] }) {
  const t = useTranslations("eval");
  const dash = t("common.dash");
  const h = agent.headline;
  const run = headlineRun(agent, runs);
  const pct = (v: number | null | undefined) => formatRatio(v) ?? dash;

  let headline: string;
  if (!h) {
    headline = t("common.noRunsYet");
  } else {
    const { passed, scored } = passCounts(h);
    const line = run
      ? t("dashboard.headlineLine", { version: run.agent_version, date: formatWhen(run.ran_at), passed, scored })
      : t("common.passRatio", { passed, scored });
    headline = h.cases_error > 0 ? line + t("dashboard.headlineErrors", { count: h.cases_error }) : line;
  }

  return (
    <li>
      <Link
        href={`${AGENT_EVAL_HREF}${agent.agent_id}`}
        aria-label={t("dashboard.openAgent", { name: agent.agent_name })}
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
        <span style={s.metric}>{pct(h?.recall)}</span>
        <span style={s.metric}>{pct(h?.precision)}</span>
        <span style={s.metric}>{pct(h?.citation_accuracy)}</span>
      </Link>
    </li>
  );
}
