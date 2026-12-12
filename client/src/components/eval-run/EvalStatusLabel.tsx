import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { RUN_FAILED_KEY, STATUS_VISUAL, type EvalStatusKey, type EvalStatusScope } from "./constants";
import { s } from "./styles";

/**
 * A case or run status as an icon plus a text label, never colour alone (SPEC-05 AC-26, AC-145).
 * @param props.status The status key.
 * @param props.scope `run` makes `failed` read as the run label; default `case`.
 * @returns The badge.
 */
export function EvalStatusLabel({ status, scope = "case" }: { status: EvalStatusKey; scope?: EvalStatusScope }) {
  const t = useTranslations("eval.common.status");
  const v = STATUS_VISUAL[status];
  const key = scope === "run" && status === "failed" ? RUN_FAILED_KEY : v.messageKey;
  return (
    <Badge icon={v.icon} color={v.color} bg={v.bg} style={s.status}>
      {t(key)}
    </Badge>
  );
}
