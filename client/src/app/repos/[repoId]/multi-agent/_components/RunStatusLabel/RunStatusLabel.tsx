import { useTranslations } from "next-intl";
import type { MultiAgentColumnStatus } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { statusView } from "../../_lib/status";
import { s } from "./styles";

/**
 * Run status as an icon plus its text (SPEC-06 AC-99, AC-141).
 * @param props.status - status of one agent run
 */
export function RunStatusLabel({ status }: { status: MultiAgentColumnStatus }) {
  const t = useTranslations("runs");
  const view = statusView(status);
  const I = Icon[view.icon];
  return (
    <span style={s.root} data-status={status}>
      <I size={13} style={view.spin ? { animation: "ddspin 1s linear infinite" } : undefined} aria-hidden="true" />
      <span>{t(view.labelKey)}</span>
    </span>
  );
}
