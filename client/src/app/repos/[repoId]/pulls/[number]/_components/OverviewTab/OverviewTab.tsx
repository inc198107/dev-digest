"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { IntentCard } from "../IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null | undefined;
  /** True once the PR detail has loaded; gates the lazy intent computation. */
  enabled: boolean;
}

export function OverviewTab({ prBody, prId, enabled }: OverviewTabProps) {
  return (
    <>
      <IntentCard prId={prId} enabled={enabled} />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
