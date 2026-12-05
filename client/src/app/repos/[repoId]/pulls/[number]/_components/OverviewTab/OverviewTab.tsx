"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { PrFile } from "@devdigest/shared";
import { usePrBrief, useGenerateBrief } from "@/lib/hooks/brief";
import { usePrBlast } from "@/lib/hooks/blast";
import { usePrReviews } from "@/lib/hooks/reviews";
import { IntentCard } from "../IntentCard";
import { BlastRadiusCard } from "../BlastRadiusCard";
import { BriefSection, FileNotInDiffNotice, ReviewFocusCard, RiskAreas } from "@/components/brief";
import { openTarget } from "./helpers";
import { s } from "./styles";

/** The brief link the user clicked that points outside the loaded diff; `key` re-mounts the notice on every click. */
interface MissingTarget {
  key: number;
  path: string;
  line?: number;
}

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null | undefined;
  /** True once the PR detail has loaded; gates the lazy intent computation. */
  enabled: boolean;
  repoId: string;
  /** owner/repo for GitHub links; null until the repo is loaded. */
  repoFullName: string | null;
  headSha: string;
  /** The loaded file set of the PR; brief links to other paths show a notice instead of navigating. */
  files: PrFile[];
  /** Opens Files changed at a file (and line); the page pushes a history entry. */
  onOpenDiff: (file: string, line?: number) => void;
}

export function OverviewTab({
  prBody,
  prId,
  enabled,
  repoId,
  repoFullName,
  headSha,
  files,
  onOpenDiff,
}: OverviewTabProps) {
  const t = useTranslations("brief");
  const briefQuery = usePrBrief(prId);
  const generate = useGenerateBrief(prId ?? "", { rateLimitMessage: t("rateLimited") });
  const reviewsQuery = usePrReviews(prId);
  const blastQuery = usePrBlast(prId, headSha, enabled);
  const [missing, setMissing] = React.useState<MissingTarget | null>(null);

  const record = briefQuery.data?.brief ?? null;
  /** Reviews arrive newest first, as on the Agent runs tab. */
  const latestReview = reviewsQuery.data?.[0] ?? null;
  /** Links are pinned to the indexed commit when there is one, else to the brief head. */
  const linkSha = blastQuery.data?.indexed_sha ?? record?.head_sha ?? headSha;
  const generating = generate.isPending || briefQuery.data?.generating === true;
  /** Risks and Review focus show once there is a brief, or a skeleton while the first one is generated. */
  const showBriefBlocks = record !== null || generating;

  const onGenerate = () => {
    if (prId) generate.mutate();
  };
  const open = (path: string, line?: number) => {
    if (openTarget(files, path, line, onOpenDiff)) setMissing(null);
    else setMissing((m) => ({ key: (m?.key ?? 0) + 1, path, line }));
  };

  return (
    <>
      <BriefSection
        record={record}
        isLoading={briefQuery.isLoading}
        isError={briefQuery.isError && !briefQuery.data}
        generating={generating}
        onGenerate={onGenerate}
        onRetry={() => briefQuery.refetch()}
        review={latestReview}
      />
      {missing && (
        <FileNotInDiffNotice
          key={missing.key}
          onClose={() => setMissing(null)}
          repoFullName={repoFullName}
          sha={linkSha}
          path={missing.path}
          line={missing.line}
        />
      )}
      <div style={s.row}>
        <IntentCard
          prId={prId}
          enabled={enabled}
          risks={showBriefBlocks ? <RiskAreas risks={record?.brief.risks.risks ?? null} onOpen={open} /> : undefined}
        />
        <BlastRadiusCard
          prId={prId}
          repoId={repoId}
          repoFullName={repoFullName}
          headSha={headSha}
          enabled={enabled}
        />
      </div>
      {showBriefBlocks && (
        <ReviewFocusCard items={record?.brief.review_focus ?? null} onOpen={(file, line) => open(file, line)} />
      )}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
