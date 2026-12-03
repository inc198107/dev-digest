/**
 * BlastRadiusCard — what a PR can break downstream: changed symbols, their callers (GitHub links),
 * and the endpoints and cron jobs that depend on them. Data comes from the persistent repo-intel
 * index through `usePrBlast`; the limits shown are the ones the server applied.
 */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import { useBlastResync, usePrBlast } from "@/lib/hooks/blast";
import { BlastGraph } from "./_components/BlastGraph";
import { ViewToggle } from "./_components/ViewToggle";
import type { BlastView } from "./_components/ViewToggle";
import { SummaryBar } from "./_components/SummaryBar";
import { SymbolTree } from "./_components/SymbolTree";
import { callerLinkSha, errorMessage, symbolsWithoutCallers } from "./helpers";
import { s } from "./styles";

interface BlastRadiusCardProps {
  prId: string | null | undefined;
  repoId: string;
  /** owner/repo for GitHub links; null renders callers as plain text. */
  repoFullName: string | null;
  headSha: string;
  /** True once the PR detail has loaded (the server reads `pr_files` filled by that request). */
  enabled: boolean;
}

/**
 * Card with the PR blast radius: summary, tree or graph view, and limits.
 * @param props Card props.
 * @returns The card element.
 */
export function BlastRadiusCard({ prId, repoId, repoFullName, headSha, enabled }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const query = usePrBlast(prId, headSha, enabled);
  const resync = useBlastResync(repoId, prId);
  const [view, setView] = React.useState<BlastView>("tree");
  const blast = query.data;
  const { refetch: reload } = query;

  if (query.isError && !blast) {
    return (
      <section>
        <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
        <ErrorState
          title={t("error.title")}
          body={errorMessage(query.error) ?? t("error.fallback")}
          onRetry={() => reload()}
        />
      </section>
    );
  }

  if (!blast) {
    return (
      <section>
        <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
        <div style={s.card} role="status" aria-label={t("loading")}>
          <div style={s.skeletonStack}>
            <Skeleton height={18} width="60%" />
            <Skeleton height={14} />
            <Skeleton height={14} width="80%" />
          </div>
        </div>
      </section>
    );
  }

  const hasSymbols = blast.changed_symbols.length > 0;
  const hasDownstream = blast.downstream.length > 0;

  return (
    <section>
      <div style={s.header}>
        <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
        <ViewToggle value={view} onChange={setView} />
      </div>
      <div style={s.card}>
        <SummaryBar blast={blast} resync={resync} resyncAvailable={!!repoId} />

        {!hasSymbols && <p style={s.muted}>{t("noSymbols")}</p>}
        {hasSymbols && !hasDownstream && (
          <p style={s.muted}>{t("noDownstream", { count: blast.changed_symbols.length })}</p>
        )}
        {hasSymbols && view === "graph" && <BlastGraph blast={blast} />}
        {hasSymbols && view === "tree" && (hasDownstream || symbolsWithoutCallers(blast).length > 0) && (
          <SymbolTree blast={blast} repoFullName={repoFullName} linkSha={callerLinkSha(blast, headSha)} />
        )}

        {hasSymbols && (
          <p style={s.footnote}>
            {t("limits", { max: blast.limits.max_callers_per_symbol, depth: blast.limits.bfs_depth })}
          </p>
        )}
      </div>
    </section>
  );
}
