/**
 * RunReviewDropdown — the "Run Review" agent picker (SPEC-06).
 * A custom popover (the kit Dropdown has no checkboxes): one checkbox per enabled agent with its
 * estimate, "Select all" / "Clear", and a launch button whose label follows the selection size.
 * Always starts through `POST /pulls/:id/review` with `agentIds` (D16): one agent stays on this
 * page, two or more open the multi-agent results page.
 */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { useRunReview } from "@/lib/hooks/reviews";
import { useRunEstimates } from "@/lib/hooks/multi-agent";
import { formatSeconds, hasEstimate } from "@/lib/run-estimates";
import { PANEL_WIDTH } from "./constants";
import { effectiveSelection, launchMode } from "./helpers";
import { AgentRow } from "./_components/AgentRow";
import { s } from "./styles";

export function RunReviewDropdown({
  prId,
  repoId,
  prNumber,
  size = "sm",
  kind = "primary",
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  /** Repo id of the page; builds the multi-agent and Configure links. */
  repoId: string;
  /** GitHub PR number; preselects the PR on the Configure run page. */
  prNumber: number;
  size?: "sm" | "md" | "lg";
  kind?: "primary" | "secondary";
  /** PR is already merged/closed — dim the trigger and warn, but still allow. */
  warnMerged?: boolean;
  /** Fired when a single-agent run is kicked off (before it completes). */
  onRunStart?: () => void;
  /** Fired with the run ids once a single-agent run was accepted. */
  onRunsStarted?: (runIds: string[]) => void;
  /** Fired when the run request settles (success or error). */
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const router = useRouter();
  const { data: agents } = useAgents();
  const { data: estimates } = useRunEstimates();
  const run = useRunReview();
  const [open, setOpen] = React.useState(false);
  const [stored, setStored] = React.useState<string[] | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLSpanElement>(null);
  const hintId = React.useId();

  const enabled = (agents ?? []).filter((a) => a.enabled);
  const enabledIds = enabled.map((a) => a.id);
  const selected = effectiveSelection(stored, enabledIds);
  const allSelected = enabled.length > 0 && selected.length === enabled.length;
  const mode = launchMode(selected.length);
  const estimateById = new Map((estimates ?? []).map((e) => [e.agent_id, e]));
  const firstSelected = enabled.find((a) => a.id === selected[0]);

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  React.useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLElement>("button")?.focus();
  }, [open]);

  /** Escape closes the popover only while focus is inside it, so an open drawer keeps its own Escape. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.stopPropagation();
    setOpen(false);
    triggerRef.current?.querySelector<HTMLElement>("button")?.focus();
  };

  const toggle = (id: string, next: boolean) => {
    setStored(
      next ? enabledIds.filter((x) => x === id || selected.includes(x)) : selected.filter((x) => x !== id),
    );
  };

  const start = async () => {
    if (run.isPending || (mode !== "one" && mode !== "many")) return;
    const ids = selected;
    if (ids.length === 1) onRunStart?.();
    try {
      const res = await run.mutateAsync({ prId, agentIds: ids });
      setOpen(false);
      if (ids.length >= 2 && res.multi_agent_run_id) {
        router.push(`/repos/${encodeURIComponent(repoId)}/multi-agent/${encodeURIComponent(res.multi_agent_run_id)}`);
      } else {
        onRunsStarted?.(res.runs.map((r) => r.run_id));
      }
    } catch {
      /** The global mutation handler already toasted the error; the page stays as it is. */
    } finally {
      onRunSettled?.();
    }
  };

  const launchLabel = run.isPending
    ? t("runReview.running")
    : mode === "none"
      ? t("runReview.runNone")
      : mode === "one"
        ? t("runReview.runOne", { agent: firstSelected?.name ?? "" })
        : t("runReview.runMany", { count: selected.length });
  const launchBlocked = run.isPending || mode === "none" || mode === "tooMany";

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  return (
    <div ref={rootRef} style={s.root} onKeyDown={onKeyDown}>
      <span
        ref={triggerRef}
        title={warnMerged ? t("runReview.mergedTooltip") : undefined}
        style={warnMerged ? { opacity: 0.6 } : undefined}
      >
        <Button
          kind={kind}
          size={size}
          iconRight="ChevronDown"
          icon="Sparkles"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {t("runReview.runReview")}
        </Button>
      </span>
      {open && (
        <div ref={panelRef} role="group" aria-label={t("runReview.pickAgents")} style={{ ...s.panel, width: PANEL_WIDTH }}>
          {warnMerged && (
            <div style={s.warn}>
              <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
              <span>{t("runReview.mergedWarning")}</span>
            </div>
          )}
          {agents !== undefined && enabled.length === 0 ? (
            <button type="button" style={s.menuItem} onClick={() => go("/agents")}>
              <Icon.Plus size={14} />
              {t("runReview.noEnabledAgents")}
            </button>
          ) : (
            <>
              <div style={s.header}>
                <span style={s.title}>{t("runReview.pickAgents")}</span>
                <button
                  type="button"
                  style={s.link}
                  onClick={() => setStored(allSelected ? [] : enabledIds)}
                >
                  {allSelected ? t("runReview.clear") : t("runReview.selectAll")}
                </button>
              </div>
              <ul style={s.list}>
                {enabled.map((a) => {
                  const est = estimateById.get(a.id);
                  const ms = hasEstimate(est) ? est.median_duration_ms : null;
                  return (
                    <AgentRow
                      key={a.id}
                      name={a.name}
                      checked={selected.includes(a.id)}
                      estimate={
                        ms !== null
                          ? t("runReview.estimate", { seconds: formatSeconds(ms) })
                          : t("runReview.noEstimate")
                      }
                      onChange={(next) => toggle(a.id, next)}
                    />
                  );
                })}
              </ul>
              <div style={s.footer}>
                <Button
                  kind="primary"
                  size="sm"
                  full
                  aria-disabled={launchBlocked}
                  aria-describedby={mode === "tooMany" ? hintId : undefined}
                  onClick={start}
                >
                  {launchLabel}
                </Button>
                {mode === "tooMany" && (
                  <span id={hintId} style={s.hint}>
                    {t("runReview.maxHint")}
                  </span>
                )}
                <button
                  type="button"
                  style={s.menuItem}
                  onClick={() => go(`/repos/${encodeURIComponent(repoId)}/multi-agent?pr=${encodeURIComponent(String(prNumber))}`)}
                >
                  <Icon.Settings size={14} />
                  {t("runReview.configureRun")}
                </button>
                <button type="button" style={s.menuItem} onClick={() => go("/agents")}>
                  <Icon.Settings size={14} />
                  {t("runReview.configureAgents")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
