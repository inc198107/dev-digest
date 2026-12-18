import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { useCancelEvalRun } from "@/lib/hooks/eval";
import { s } from "./styles";

/**
 * Progress of a running run, "k / N cases", with a Cancel button. The run record is refreshed every
 * 3 s by the history hook; a 4xx on cancel shows inline (SPEC-05 AC-73, AC-75, AC-141).
 * @param props.run The run record (status `running`).
 * @returns The progress line.
 */
export function EvalRunProgress({ run }: { run: EvalRunRecord }) {
  const t = useTranslations("eval.common");
  const cancel = useCancelEvalRun();
  return (
    <div style={s.progress}>
      <span role="status" style={s.progressText}>
        {t("progress", { done: run.cases_done, total: run.cases_total })}
      </span>
      <Button kind="ghost" size="sm" loading={cancel.isPending} onClick={() => cancel.mutate(run.id)}>
        {t("cancelRun")}
      </Button>
      {cancel.isError ? (
        <span role="alert" style={s.error}>
          {cancel.error.message}
        </span>
      ) : null}
    </div>
  );
}
