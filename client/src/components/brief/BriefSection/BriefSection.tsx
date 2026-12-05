/* BriefSection — the "PR Brief" block at the top of the Overview: summary, notes, footer and the
   generate / regenerate controls. All brief text is rendered as plain text nodes (no HTML/Markdown). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, Icon, Skeleton } from "@devdigest/ui";
import type { PrBriefRecord, ReviewRecord, Verdict } from "@devdigest/shared";
import { VerdictBanner } from "@/components/verdict-banner";
import { formatComputedAt } from "@/lib/computed-time";
import { formatTokenSize } from "@/lib/format-tokens";
import { countBlockers, formatCost } from "./helpers";
import { s } from "./styles";

interface BriefSectionProps {
  /** The stored brief; null when there is none. */
  record: PrBriefRecord | null;
  /** True while the first `GET` of the brief is in flight. */
  isLoading: boolean;
  /** True when the `GET` failed (network error or 5xx) and nothing is cached. */
  isError: boolean;
  /** True while a generation runs (this client's POST or one reported by the server). */
  generating: boolean;
  onGenerate: () => void;
  onRetry: () => void;
  /** Newest persisted review of the PR (first of the reviews list); drives the verdict banner. */
  review?: ReviewRecord | null;
}

/**
 * @param props.record - Stored brief or null.
 * @param props.isLoading - First load in flight.
 * @param props.isError - Load failed without cached data.
 * @param props.generating - A generation is running.
 * @param props.onGenerate - Starts a generation (Generate / Regenerate).
 * @param props.onRetry - Refetches the brief after a load error.
 * @param props.review - Newest review; with a verdict the brief shows a verdict banner.
 * @returns The PR Brief section.
 */
export function BriefSection({
  record,
  isLoading,
  isError,
  generating,
  onGenerate,
  onRetry,
  review = null,
}: BriefSectionProps) {
  const t = useTranslations("brief");
  const titleId = React.useId();
  const dropped = record ? record.dropped.risks + record.dropped.review_focus : 0;
  const verdict = record && review?.verdict ? review : null;

  const stale = record?.stale ? (
    <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
      {t("section.stale")}
    </Badge>
  ) : null;
  const refresh = record ? (
    <Button
      kind="secondary"
      size="sm"
      icon="RefreshCw"
      loading={generating}
      disabled={generating}
      aria-label={t("section.regenerate")}
      title={t("section.regenerate")}
      onClick={onGenerate}
    />
  ) : null;

  let body: React.ReactNode;
  if (record) {
    body = (
      <>
        {verdict && (
          <div style={s.banner}>
            <VerdictBanner
              verdict={verdict.verdict as Verdict}
              summary={record.brief.summary}
              score={verdict.score}
              findingsCount={verdict.findings.length}
              blockers={countBlockers(verdict.findings)}
              agentName={verdict.agent_name}
              actions={
                <>
                  {stale}
                  {refresh}
                </>
              }
            />
          </div>
        )}
        <div style={s.card}>
          {!verdict && <p style={s.summary}>{record.brief.summary}</p>}
          {record.missing.length > 0 && (
            <ul style={s.notes}>
              {record.missing.map((note, i) => (
                <li key={`${i}-${note}`}>{note}</li>
              ))}
            </ul>
          )}
          {dropped > 0 && <p style={s.removed}>{t("removed", { count: dropped })}</p>}
          <div style={s.footer}>
            <span>{t("footer.model", { model: record.model })}</span>
            <span>
              {t("footer.tokens", {
                tokensIn: formatTokenSize(record.tokens_in),
                tokensOut: formatTokenSize(record.tokens_out),
              })}
            </span>
            {record.cost_usd !== null && <span>{t("footer.cost", { cost: formatCost(record.cost_usd) })}</span>}
            <span title={record.generated_at}>
              {t("footer.generated", { time: formatComputedAt(record.generated_at, Date.now()) })}
            </span>
          </div>
        </div>
      </>
    );
  } else if (generating || isLoading) {
    body = (
      <div style={s.card}>
        {generating && (
          <div style={s.generateRow}>
            <Button kind="primary" size="sm" loading disabled onClick={onGenerate}>
              {t("section.generate")}
            </Button>
          </div>
        )}
        <div
          style={s.skeletonStack}
          role="status"
          aria-label={generating ? t("section.generating") : t("section.loading")}
        >
          <Skeleton height={14} />
          <Skeleton height={14} width="85%" />
          <Skeleton height={14} width="60%" />
        </div>
      </div>
    );
  } else if (isError) {
    body = (
      <div role="alert" style={s.error}>
        <span>{t("section.loadError")}</span>
        <Button kind="secondary" size="sm" onClick={onRetry}>
          {t("section.retry")}
        </Button>
      </div>
    );
  } else {
    body = (
      <div style={s.card}>
        <EmptyState
          icon="FileText"
          title={t("section.emptyTitle")}
          body={t("section.emptyBody")}
          cta={t("section.generate")}
          onCta={onGenerate}
        />
      </div>
    );
  }

  return (
    <section aria-labelledby={titleId}>
      <div style={s.header}>
        <span style={s.icon} aria-hidden="true">
          <Icon.FileText size={14} />
        </span>
        <h2 id={titleId} style={s.title}>
          {t("section.title")}
        </h2>
        {!verdict && (
          <>
            <span style={s.spacer} />
            {stale}
            {refresh}
          </>
        )}
      </div>
      {body}
    </section>
  );
}
