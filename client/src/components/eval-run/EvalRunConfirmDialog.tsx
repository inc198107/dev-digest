import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api";
import { useStartEvalRun } from "@/lib/hooks/eval";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { formatCost } from "./format";
import { s } from "./styles";

/**
 * Confirm dialog of "Run eval" with the cost hint: starts a run of all active cases (no case ids),
 * a missing provider key links to the API key settings, other 4xx errors stay inline
 * (SPEC-05 AC-53, AC-54, AC-66, AC-141, AC-146).
 * @param props.agentId The agent to run.
 * @param props.activeCount Number of active cases, from the caller's case list.
 * @param props.lastKnownCostUsd Cost of the last run that reported one, or null.
 * @param props.onClose Called on cancel, Escape and after the run started.
 * @returns The dialog.
 */
export function EvalRunConfirmDialog({
  agentId,
  activeCount,
  lastKnownCostUsd,
  onClose,
}: {
  agentId: string;
  activeCount: number;
  lastKnownCostUsd: number | null;
  onClose: () => void;
}) {
  const t = useTranslations("eval");
  const start = useStartEvalRun(agentId);
  const cost = formatCost(lastKnownCostUsd);
  const err = start.error;
  const inline = err instanceof ApiError && (err.code === "config_error" || (err.status >= 400 && err.status < 500));

  return (
    <ConfirmDialog
      title={t("runDialog.title")}
      body={
        <>
          <div>{t("runDialog.body", { count: activeCount })}</div>
          {cost ? <div style={s.muted}>{t("runDialog.lastCost", { cost })}</div> : null}
        </>
      }
      confirmLabel={start.isPending ? t("runDialog.starting") : t("runDialog.confirm")}
      cancelLabel={t("runDialog.cancel")}
      pending={start.isPending}
      onCancel={onClose}
      onConfirm={() => start.mutate({}, { onSuccess: onClose })}
      error={
        inline ? (
          <>
            <span>{err.message}</span>
            {err.code === "config_error" ? (
              <Link href="/settings/api-keys" style={s.link}>
                {t("common.settingsApiKeys")}
              </Link>
            ) : null}
          </>
        ) : null
      }
    />
  );
}
