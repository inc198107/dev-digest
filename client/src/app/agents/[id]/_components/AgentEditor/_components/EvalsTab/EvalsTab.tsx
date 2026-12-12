/**
 * EvalsTab — the agent's "Evals" tab: KPI cards of the headline run, the mechanical-scoring note,
 * Run all evals with a cost-hint confirm dialog, run progress and the case list with the case
 * editor modal (SPEC-05 AC-22..AC-38, AC-53, AC-68, AC-73, AC-74). The open case lives in the
 * `case` URL parameter.
 */
"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { EvalCaseEditorModal } from "@/components/eval-case-editor";
import { EvalKpiCards, EvalRunConfirmDialog, EvalRunProgress } from "@/components/eval-run";
import { useEvalCase, useEvalCases, useEvalRuns } from "@/lib/hooks/eval";
import { EvalCaseRow } from "./_components/EvalCaseRow";
import { CASE_PARAM } from "./constants";
import { countActive, withCaseParam } from "./helpers";
import { s } from "./styles";

/**
 * @param props.agent The agent being edited.
 * @returns The Evals tab content.
 */
export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const caseId = params.get(CASE_PARAM);
  const runAllHintId = React.useId();
  const [confirmingRun, setConfirmingRun] = React.useState(false);

  const cases = useEvalCases(agent.id);
  const runs = useEvalRuns(agent.id);
  const openCase = useEvalCase(caseId);

  const items = cases.data ?? [];
  const activeCount = countActive(items);
  const activeRun = runs.data?.runs.find((r) => r.status === "running") ?? null;
  const runAllHint = activeRun ? t("common.runInProgress") : activeCount === 0 ? t("common.noActiveCases") : null;
  const caseValid = !!openCase.data && openCase.data.agent_id === agent.id;
  const caseMissing = !!caseId && (openCase.isError || (!!openCase.data && !caseValid));

  /**
   * @param id The case to open, or null to close the editor.
   */
  const go = (id: string | null) => router.replace(`${pathname}?${withCaseParam(params, id)}`);

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <div style={s.titleBox}>
          <h2 style={s.h2}>{t("evalsTab.metricsTitle")}</h2>
          <span style={s.subtitle}>{t("evalsTab.metricsSubtitle")}</span>
        </div>
        <Link href={`/eval/agents/${agent.id}`} style={s.link}>
          {t("evalsTab.viewDashboard")}
        </Link>
        <div style={s.runAction}>
          <Button
            kind="primary"
            icon="Play"
            aria-disabled={runAllHint ? "true" : undefined}
            aria-describedby={runAllHint ? runAllHintId : undefined}
            title={runAllHint ?? undefined}
            onClick={() => {
              if (runAllHint) return;
              setConfirmingRun(true);
            }}
          >
            {t("evalsTab.runAll")}
          </Button>
          {runAllHint ? (
            <span id={runAllHintId} style={s.hint}>
              {runAllHint}
            </span>
          ) : null}
        </div>
      </div>

      {runs.data ? <EvalKpiCards history={runs.data} /> : null}
      <div style={s.note}>{t("evalsTab.scoringNote")}</div>
      {activeRun ? <EvalRunProgress run={activeRun} /> : null}

      {caseMissing ? (
        <div role="alert" style={s.notFound}>
          {t("evalsTab.caseNotFound")}
        </div>
      ) : null}

      <h3 style={s.listHeading}>{t("evalsTab.casesHeading")}</h3>
      {cases.isPending ? (
        <div role="status" style={s.state}>
          {t("evalsTab.loadingCases")}
        </div>
      ) : cases.isError ? (
        <div role="alert" style={s.errorBox}>
          <span>{t("evalsTab.listError")}</span>
          <Button size="sm" kind="ghost" onClick={() => cases.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div style={s.state}>{t("evalsTab.emptyCases")}</div>
      ) : (
        <ul style={s.list}>
          {items.map((item) => (
            <EvalCaseRow key={item.id} item={item} agentId={agent.id} running={!!activeRun} onEdit={go} />
          ))}
        </ul>
      )}

      {confirmingRun ? (
        <EvalRunConfirmDialog
          agentId={agent.id}
          activeCount={activeCount}
          lastKnownCostUsd={runs.data?.last_known_cost_usd ?? null}
          onClose={() => setConfirmingRun(false)}
        />
      ) : null}
      {caseId && caseValid ? <EvalCaseEditorModal caseId={caseId} agentId={agent.id} onClose={() => go(null)} /> : null}
    </div>
  );
}
