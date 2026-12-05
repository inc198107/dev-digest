/** SummaryBar — the four totals, the index sha, and the incomplete-index badge with its resync button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Icon } from "@devdigest/ui";
import type { BlastRadius } from "@devdigest/shared";
import type { useBlastResync } from "@/lib/hooks/blast";
import { canResync, shortSha } from "../../helpers";
import { s } from "../../styles";

interface SummaryBarProps {
  blast: BlastRadius;
  resync: ReturnType<typeof useBlastResync>;
  /** False while the PR has no repo id; hides the resync button. */
  resyncAvailable: boolean;
}

/**
 * Totals row plus the degraded-index notice and resync button.
 * @param props Blast map, resync state and availability flag.
 * @returns The summary element.
 */
export function SummaryBar({ blast, resync, resyncAvailable }: SummaryBarProps) {
  const t = useTranslations("blast");
  const { totals, degraded, reason, indexed_sha } = blast;
  const stats = [
    { key: "symbols", Mark: Icon.Code, value: totals.symbols, label: t("stat.symbols", { count: totals.symbols }) },
    { key: "callers", Mark: Icon.CornerDownRight, value: totals.callers, label: t("stat.callers", { count: totals.callers }) },
    { key: "endpoints", Mark: Icon.Globe, value: totals.endpoints, label: t("stat.endpoints", { count: totals.endpoints }) },
    { key: "crons", Mark: Icon.Clock, value: totals.crons, label: t("stat.crons", { count: totals.crons }) },
  ];

  return (
    <div style={s.summary}>
      <ul style={s.stats}>
        {stats.map(({ key, Mark, value, label }) => (
          <li key={key} style={s.stat} aria-label={`${value} ${label}`}>
            <span style={s.statIcon} aria-hidden="true">
              <Mark size={14} />
            </span>
            <span style={s.statValue}>{value}</span>
            <span>{label}</span>
          </li>
        ))}
        {indexed_sha && (
          <li className="mono" style={s.sha}>
            {t("indexedAt", { sha: shortSha(indexed_sha) })}
          </li>
        )}
      </ul>

      {degraded && reason && (
        <div style={s.degraded} role="status">
          <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
            {t("degraded.badge")}
          </Badge>
          <span style={s.degradedText}>{t(`degraded.reason.${reason}`)}</span>
          {resyncAvailable && canResync(reason) && (
            <Button
              kind="secondary"
              size="sm"
              icon="RefreshCw"
              loading={resync.isPending || resync.isWaiting}
              onClick={resync.start}
            >
              {resync.isWaiting ? t("resync.waiting") : t("resync.cta")}
            </Button>
          )}
          {resync.isError && (
            <span role="alert" style={s.inlineError}>
              {t("resync.error")}
            </span>
          )}
          {resync.timedOut && (
            <span role="alert" style={s.inlineError}>
              {t("resync.timeout")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
