"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, SearchableSelect, Skeleton, formatUsd } from "@devdigest/ui";
import type { AgentRunEstimate } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { useAgents, usePulls, useRunEstimates, useRunReview } from "@/lib/hooks";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { MAX_AGENTS_PER_RUN, formatSeconds, hasEstimate, totalEstimate } from "@/lib/run-estimates";
import { AgentCard } from "./_components/AgentCard";
import { checkedInOrder, parseAgentsParam, runLabelKey, selectablePulls } from "./helpers";
import { s } from "./styles";

/**
 * Configure run page body (SPEC-06 AC-71…AC-88): pick a pull request and the agents, see the
 * estimate and start a (multi-)agent review.
 * @param props.repoId - repository id from the route
 * @param props.initialPr - the `?pr=` query value (PR number), or null
 * @param props.initialAgents - the `?agents=` query value (comma separated agent ids), or null
 * @returns the page content inside the app shell
 */
export function ConfigureRun({
  repoId,
  initialPr,
  initialAgents,
}: {
  repoId: string;
  initialPr: string | null;
  initialAgents: string | null;
}) {
  const t = useTranslations("runs");
  const router = useRouter();
  const hintId = React.useId();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  const pulls = usePulls(repoId);
  const agents = useAgents();
  const estimates = useRunEstimates();
  const run = useRunReview();
  const [prChoice, setPrChoice] = React.useState<string | undefined>(undefined);
  const [override, setOverride] = React.useState<ReadonlySet<string> | null>(null);

  const crumb = [{ label: activeRepo?.full_name ?? repoId, mono: true }, { label: t("results.title") }];
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const pullList = pulls.data ?? [];
  const wantedPr = prChoice ?? initialPr ?? "";
  const pr = pullList.find((p) => String(p.number) === wantedPr);
  const prNotFound = prChoice === undefined && initialPr !== null && pulls.data !== undefined && !pr;
  const prOptions = selectablePulls(pullList, pr).map((p) => ({
    value: String(p.number),
    label: t("configure.prItem", { number: p.number, title: p.title }),
  }));

  const enabled = (agents.data ?? []).filter((a) => a.enabled);
  const enabledIds = enabled.map((a) => a.id);
  const wantedAgents = parseAgentsParam(initialAgents);
  const checked: ReadonlySet<string> = override ?? new Set(wantedAgents ?? enabledIds);
  const selectedIds = pr ? checkedInOrder(enabledIds, checked) : [];
  const count = selectedIds.length;
  const estimateById = new Map<string, AgentRunEstimate>((estimates.data ?? []).map((e) => [e.agent_id, e]));
  const total = totalEstimate(selectedIds.map((id) => estimateById.get(id)));

  const tooMany = count > MAX_AGENTS_PER_RUN;
  const unavailable = !pr?.id || count === 0;
  const label = run.isPending ? t("configure.running") : t(`configure.${runLabelKey(count)}`, { count });

  /**
   * Toggle one agent card.
   * @param id - agent id
   * @param on - the new checked state
   */
  const toggle = (id: string, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(id);
    else next.delete(id);
    setOverride(next);
  };

  /** Start the review; ignored while a request is pending or the selection is not runnable. */
  const start = () => {
    if (run.isPending || unavailable || tooMany || !pr?.id) return;
    run.mutate(
      { prId: pr.id, agentIds: selectedIds },
      {
        onSuccess: (res) => {
          router.push(
            res.multi_agent_run_id
              ? `/repos/${repoId}/multi-agent/${res.multi_agent_run_id}`
              : `/repos/${repoId}/pulls/${pr.number}?tab=findings`,
          );
        },
      },
    );
  };

  /** Reload whichever of the two lists failed. */
  const retry = () => {
    if (pulls.isError) void pulls.refetch();
    if (agents.isError) void agents.refetch();
  };

  let body: React.ReactNode;
  if (pulls.isLoading || agents.isLoading) {
    body = <Skeleton height={120} />;
  } else if (pulls.isError || agents.isError) {
    body = <ErrorState title={t("configure.loadError")} onRetry={retry} />;
  } else if (enabled.length === 0) {
    body = (
      <EmptyState
        icon="Users"
        title={t("configure.noAgents.title")}
        body={t("configure.noAgents.body")}
        cta={t("configure.noAgents.cta")}
        onCta={() => router.push("/agents")}
      />
    );
  } else {
    body = (
      <>
        <section aria-labelledby={`${hintId}-step1`} style={s.step}>
          <h2 id={`${hintId}-step1`} style={s.stepTitle}>
            {t("configure.step1")}
          </h2>
          {pullList.length === 0 ? (
            <>
              <p style={s.muted}>{t("configure.noPulls")}</p>
              <Link href={`/repos/${repoId}/pulls`} style={s.link}>
                {t("configure.openPulls")}
              </Link>
            </>
          ) : (
            <SearchableSelect
              value={pr ? String(pr.number) : ""}
              options={prOptions}
              placeholder={t("configure.prPlaceholder")}
              ariaLabel={t("configure.prLabel")}
              mono={false}
              onChange={(v) => {
                setPrChoice(v);
                setOverride(null);
              }}
            />
          )}
          {prNotFound && (
            <p role="status" style={s.notice}>
              {t("configure.prNotInRepo", { number: initialPr })}
            </p>
          )}
        </section>

        <section aria-labelledby={`${hintId}-step2`} style={s.step}>
          <div style={s.stepHeader}>
            <h2 id={`${hintId}-step2`} style={s.stepTitle}>
              {t("configure.step2")}
            </h2>
            {pr && (
              <div style={s.bulk}>
                <Button size="sm" kind="ghost" onClick={() => setOverride(new Set(enabledIds))}>
                  {t("configure.selectAll")}
                </Button>
                <Button size="sm" kind="ghost" onClick={() => setOverride(new Set())}>
                  {t("configure.clearAll")}
                </Button>
              </div>
            )}
          </div>
          {pr ? (
            <div style={s.cards}>
              {enabled.map((a, i) => {
                const e = estimateById.get(a.id);
                const text = hasEstimate(e)
                  ? t("configure.estimate", {
                      seconds: e.median_duration_ms === null ? "—" : formatSeconds(e.median_duration_ms),
                      cost: formatUsd(e.median_cost_usd),
                    })
                  : t("configure.noEstimate");
                return (
                  <AgentCard
                    key={a.id}
                    name={a.name}
                    description={a.description}
                    index={i}
                    checked={checked.has(a.id)}
                    estimate={text}
                    onChange={(on) => toggle(a.id, on)}
                  />
                );
              })}
            </div>
          ) : (
            <p style={s.muted}>{t("configure.pickPrFirst")}</p>
          )}
        </section>

        <div style={s.footer}>
          <span style={s.total}>
            {pr && count > 0 && (
              <>
                {t("configure.total", {
                  seconds: total.seconds === null ? "—" : total.seconds.toFixed(1),
                  cost: formatUsd(total.costUsd),
                })}
                {total.withoutEstimate > 0 && ` ${t("configure.totalWithout", { count: total.withoutEstimate })}`}
              </>
            )}
          </span>
          <div style={s.actions}>
            <Button
              kind="primary"
              loading={run.isPending}
              disabled={unavailable}
              aria-disabled={tooMany ? "true" : undefined}
              aria-describedby={tooMany ? hintId : undefined}
              onClick={start}
            >
              {label}
            </Button>
            {tooMany && (
              <span id={hintId} style={s.hint}>
                {t("configure.maxHint")}
              </span>
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <h1 style={s.title}>{t("configure.title")}</h1>
        {body}
      </div>
    </AppShell>
  );
}
