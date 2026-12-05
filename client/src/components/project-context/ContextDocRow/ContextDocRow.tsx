import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import { formatTokenSize } from "@/lib/format-tokens";
import { DocTypeBadge } from "../DocTypeBadge";
import type { DocRowModel } from "../helpers";
import { s } from "./styles";

/** Row states that are shown as a text label instead of a token size. */
const STATUS_KEY = { missing: "missing", too_large: "tooLarge", unreadable: "unreadable" } as const;

/**
 * One document row of the attach panel: native checkbox named "Attach <path>", path, type badge, token
 * size or a text status label, and Preview / Detach actions. With `viaSkill` the row is a read-only
 * inherited one (no checkbox, Preview or Detach).
 * @param props.row The row data.
 * @param props.onToggle Called with the path when the checkbox changes; omit for read-only rows.
 * @param props.onPreview Called with the path when Preview is activated.
 * @param props.onDetach Called with the path when Detach is activated (own missing rows).
 * @param props.viaSkill Name of the skill an inherited row comes from.
 * @returns The row.
 */
export function ContextDocRow({
  row,
  onToggle,
  onPreview,
  onDetach,
  viaSkill,
}: {
  row: DocRowModel;
  onToggle?: (path: string) => void;
  onPreview?: (path: string) => void;
  onDetach?: (path: string) => void;
  viaSkill?: string;
}) {
  const t = useTranslations("context.row");
  const tPanel = useTranslations("context.panel");
  const readOnly = viaSkill !== undefined;
  const unavailable = row.status === "too_large" || row.status === "unreadable";
  const statusKey = row.status === "ok" ? null : STATUS_KEY[row.status];

  return (
    <div style={s.row(row.attached, false)}>
      {!readOnly && (
        <input
          type="checkbox"
          style={s.checkbox}
          aria-label={t("attach", { path: row.path })}
          checked={row.attached}
          disabled={unavailable && !row.attached}
          onChange={() => onToggle?.(row.path)}
        />
      )}
      <span className="mono" style={s.path}>
        {row.path}
      </span>
      {row.type !== null && <DocTypeBadge type={row.type} />}
      {viaSkill !== undefined && <span style={s.via}>{tPanel("via", { skill: viaSkill })}</span>}
      {row.status !== "ok" && statusKey !== null && (
        <Badge icon="AlertTriangle" style={s.statusLabel(row.status)}>
          <span title={t(`statusHint.${statusKey}`)}>{t(`status.${statusKey}`)}</span>
        </Badge>
      )}
      {row.status === "ok" && row.tokens !== null && (
        <span className="mono tnum" style={s.size}>
          {formatTokenSize(row.tokens)}
        </span>
      )}
      {!readOnly && (row.status === "ok" || unavailable) && (
        <Button
          kind="secondary"
          size="sm"
          icon="Eye"
          aria-label={t("previewLabel", { path: row.path })}
          disabled={unavailable}
          onClick={() => onPreview?.(row.path)}
        >
          {t("preview")}
        </Button>
      )}
      {!readOnly && row.status === "missing" && (
        <Button
          kind="ghost"
          size="sm"
          icon="X"
          aria-label={t("detachLabel", { path: row.path })}
          onClick={() => onDetach?.(row.path)}
        >
          {t("detach")}
        </Button>
      )}
    </div>
  );
}
