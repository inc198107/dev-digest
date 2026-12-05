/* IntentCard — what the PR is meant to do: summary, in/out of scope, confidence, sources.
   All model/doc text is rendered as plain text (React escapes it; no HTML/Markdown). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import type { IntentSource, PrIntentRecord } from "@devdigest/shared";
import { usePrIntent, useRecomputeIntent } from "@/lib/hooks/intent";
import { CONFIDENCE_COLORS, WARNING_SOURCE_STATUSES } from "./constants";
import { formatComputedAt, isRateLimited } from "@/lib/computed-time";
import { errorMessage } from "./helpers";
import { s } from "./styles";

interface IntentCardProps {
  prId: string | null | undefined;
  /** True once the PR detail has loaded (the server reads `pr_files` filled by that request). */
  enabled: boolean;
  /** Optional block shown at the bottom of the card in every state (loading, data, empty, error) (the brief's Risk areas). */
  risks?: React.ReactNode;
}

export function IntentCard({ prId, enabled, risks }: IntentCardProps) {
  const t = useTranslations("intent");
  const query = usePrIntent(prId, enabled);
  const recompute = useRecomputeIntent();
  const data = query.data;

  const onRecompute = () => {
    if (prId) recompute.mutate(prId);
  };

  if (query.isError && !data) {
    return (
      <section>
        <SectionLabel icon="Target">{t("title")}</SectionLabel>
        <ErrorState
          title={t("error.title")}
          body={errorMessage(query.error) ?? t("error.fallback")}
          onRetry={() => query.refetch()}
        />
        {risks && <div style={s.slot}>{risks}</div>}
      </section>
    );
  }

  if (!data) {
    const loading = query.isLoading || (query.isFetching && !query.isError);
    return (
      <section>
        <SectionLabel icon="Target">{t("title")}</SectionLabel>
        {loading || !enabled ? (
          <div style={s.card} role="status" aria-label={t("loading")}>
            <div style={s.skeletonStack}>
              <Skeleton height={18} width="70%" />
              <Skeleton height={14} />
              <Skeleton height={14} width="85%" />
            </div>
          </div>
        ) : (
          <EmptyState
            icon="Target"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={t("empty.cta")}
            onCta={onRecompute}
            ctaLoading={recompute.isPending}
          />
        )}
        {risks && <div style={s.slot}>{risks}</div>}
      </section>
    );
  }

  return (
    <section>
      <SectionLabel icon="Target">{t("title")}</SectionLabel>
      <div style={s.card}>
        <div style={s.header}>
          <Badge
            color={CONFIDENCE_COLORS[data.confidence].color}
            bg={CONFIDENCE_COLORS[data.confidence].bg}
            dot
          >
            {t("confidence.label", { level: t(`confidence.${data.confidence}`) })}
          </Badge>
          {data.stale && (
            <span title={t("staleHint")}>
              <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
                {t("stale")}
              </Badge>
            </span>
          )}
          <span style={s.spacer} />
          <Button
            kind="secondary"
            size="sm"
            icon="RefreshCw"
            loading={recompute.isPending}
            disabled={recompute.isPending || !prId}
            onClick={onRecompute}
          >
            {t("recompute")}
          </Button>
        </div>

        {recompute.isError && (
          <div role="alert" style={s.inlineError}>
            {isRateLimited(recompute.error)
              ? t("rateLimited")
              : t("recomputeError", { message: errorMessage(recompute.error) ?? t("error.fallback") })}
          </div>
        )}

        <blockquote style={s.quote}>{data.intent}</blockquote>

        <div style={s.columns}>
          <ScopeList
            label={t("inScope")}
            items={data.in_scope}
            tone="ok"
            emptyText={t("noItems")}
          />
          <ScopeList
            label={t("outOfScope")}
            items={data.out_of_scope}
            tone="crit"
            emptyText={t("noItems")}
          />
        </div>

        {risks}

        <SourcesRow sources={data.sources} />

        {data.missing_context.length > 0 && <MissingContext items={data.missing_context} />}

        <Footer data={data} />
      </div>
    </section>
  );
}

function ScopeList({
  label,
  items,
  tone,
  emptyText,
}: {
  label: string;
  items: string[];
  tone: "ok" | "crit";
  emptyText: string;
}) {
  const color = `var(--${tone})`;
  const Mark = tone === "ok" ? Icon.Check : Icon.X;
  return (
    <div style={s.column}>
      <span style={s.listLabel(color)}>{label}</span>
      {items.length === 0 ? (
        <span style={s.muted}>{emptyText}</span>
      ) : (
        <ul style={s.list}>
          {items.map((item, i) => (
            <li key={`${i}-${item}`} style={s.item}>
              <span style={s.itemIcon(color)} aria-hidden="true">
                <Mark size={14} />
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SourcesRow({ sources }: { sources: IntentSource[] }) {
  const t = useTranslations("intent");
  if (sources.length === 0) return null;
  return (
    <div style={s.sourcesRow} aria-label={t("sources.count", { count: sources.length })}>
      <span style={s.sourcesLabel}>{t("sources.label")}</span>
      {sources.map((src, i) => {
        const warn = WARNING_SOURCE_STATUSES[src.status];
        return (
          <Badge
            key={`${i}-${src.kind}-${src.ref}`}
            color={warn ? "var(--warn)" : "var(--text-secondary)"}
            bg={warn ? "var(--warn-bg)" : "var(--bg-hover)"}
            icon={warn ? "AlertTriangle" : undefined}
          >
            {t(`sources.kind.${src.kind}`)}
            <span className="mono" style={s.chipRef} title={src.ref}>
              {src.ref}
            </span>
            {`· ${t(`sources.status.${src.status}`)}`}
          </Badge>
        );
      })}
    </div>
  );
}

function MissingContext({ items }: { items: string[] }) {
  const t = useTranslations("intent");
  return (
    <div style={s.missing}>
      <span style={s.missingTitle}>
        {t("missingContext.label")} · {t("missingContext.count", { count: items.length })}
      </span>
      <ul style={s.list}>
        {items.map((m, i) => (
          <li key={`${i}-${m}`} style={s.item}>
            {m}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Footer({ data }: { data: PrIntentRecord }) {
  const t = useTranslations("intent");
  return (
    <div style={s.footer}>
      <span>{data.model ? t("footer.model", { model: data.model }) : t("footer.modelUnknown")}</span>
      <span title={data.computed_at}>
        {t("footer.computed", { time: formatComputedAt(data.computed_at, Date.now()) })}
      </span>
    </div>
  );
}
