"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import type { MultiAgentColumnStatus, MultiAgentRun } from "@devdigest/shared";
import { statusChanges } from "./helpers";

/**
 * Announces "<agent>: <status>" (plus the findings count for a done run) when an agent run changes
 * status between two polls (SPEC-06 AC-142). The first load is only remembered, never announced.
 * @param run - the loaded multi-agent run, or undefined while loading
 * @param announce - receives the sentence for the polite live region
 */
export function useStatusAnnouncements(run: MultiAgentRun | undefined, announce: (message: string) => void) {
  const t = useTranslations("runs");
  const seen = useRef<ReadonlyMap<string, MultiAgentColumnStatus> | null>(null);

  useEffect(() => {
    if (!run) return;
    const previous = seen.current;
    seen.current = new Map(run.columns.map((c) => [c.run_id, c.status]));
    if (!previous) return;
    const messages = statusChanges(previous, run.columns).map((c) => {
      const agent = c.agent ?? t("deletedAgent");
      const status = t(`status.${c.status}`);
      return c.findings === null
        ? t("results.announce", { agent, status })
        : t("results.announceDone", { agent, status, count: c.findings });
    });
    if (messages.length > 0) announce(messages.join(". "));
  }, [run, announce, t]);
}
