"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { IntentCard } from "../IntentCard";
import { BlastRadiusCard } from "../BlastRadiusCard";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null | undefined;
  /** True once the PR detail has loaded; gates the lazy intent computation. */
  enabled: boolean;
  repoId: string;
  /** owner/repo for GitHub links; null until the repo is loaded. */
  repoFullName: string | null;
  headSha: string;
}

export function OverviewTab({ prBody, prId, enabled, repoId, repoFullName, headSha }: OverviewTabProps) {
  return (
    <>
      <IntentCard prId={prId} enabled={enabled} />
      <BlastRadiusCard
        prId={prId}
        repoId={repoId}
        repoFullName={repoFullName}
        headSha={headSha}
        enabled={enabled}
      />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
