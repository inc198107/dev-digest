/**
 * SymbolTree — collapsible groups: one per changed symbol that has callers, then a folded list
 * of the symbols nothing calls. Order is the server's (rank-sorted); nothing is re-sorted here.
 */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { BlastCaller, BlastRadius, DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { DEFAULT_EXPANDED_GROUPS } from "../../constants";
import { isCapped, symbolKey, symbolsWithoutCallers } from "../../helpers";
import { s } from "../../styles";

interface SymbolTreeProps {
  blast: BlastRadius;
  /** owner/repo for GitHub links; null renders callers as plain text. */
  repoFullName: string | null;
  /** Commit the caller lines refer to (indexed sha, else PR head). */
  linkSha: string;
}

/**
 * Tree of downstream groups with a folded list of symbols without callers.
 * @param props Tree props.
 * @returns The tree element.
 */
export function SymbolTree({ blast, repoFullName, linkSha }: SymbolTreeProps) {
  const t = useTranslations("blast");
  const [toggled, setToggled] = React.useState<Record<string, boolean>>({});
  const [noCallersOpen, setNoCallersOpen] = React.useState(false);
  const withoutCallers = symbolsWithoutCallers(blast);

  return (
    <ul style={s.tree}>
      {blast.downstream.map((group, index) => {
        const key = symbolKey(group.file, group.symbol);
        const open = toggled[key] ?? index < DEFAULT_EXPANDED_GROUPS;
        return (
          <li key={key} style={s.group}>
            <GroupHeader
              group={group}
              open={open}
              onToggle={() => setToggled((prev) => ({ ...prev, [key]: !open }))}
            />
            {open && <GroupBody group={group} repoFullName={repoFullName} linkSha={linkSha} />}
          </li>
        );
      })}

      {withoutCallers.length > 0 && (
        <li style={s.group}>
          <button
            type="button"
            style={s.groupHeader}
            aria-expanded={noCallersOpen}
            onClick={() => setNoCallersOpen((v) => !v)}
          >
            {noCallersOpen ? <Icon.ChevronDown size={14} /> : <Icon.ChevronRight size={14} />}
            <span>{t("noCallersGroup", { count: withoutCallers.length })}</span>
          </button>
          {noCallersOpen && (
            <ul style={s.noCallers}>
              {withoutCallers.map((sym) => (
                <li key={symbolKey(sym.file, sym.name)}>
                  <span className="mono" style={s.symbolName}>
                    {sym.name}
                  </span>
                  {` — ${sym.file}`}
                </li>
              ))}
            </ul>
          )}
        </li>
      )}
    </ul>
  );
}

/**
 * Toggle button of one symbol group.
 * @param props Group, open state and toggle callback.
 * @returns The header button.
 */
function GroupHeader({
  group,
  open,
  onToggle,
}: {
  group: DownstreamImpact;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("blast");
  const symbol = `${group.symbol}()`;
  return (
    <button
      type="button"
      style={s.groupHeader}
      aria-expanded={open}
      aria-label={t(open ? "toggle.collapse" : "toggle.expand", { symbol })}
      onClick={onToggle}
    >
      {open ? <Icon.ChevronDown size={14} /> : <Icon.ChevronRight size={14} />}
      <span className="mono" style={s.symbolName}>
        {symbol}
      </span>
      <span className="mono" style={s.symbolFile} title={group.file}>
        {group.file}
      </span>
      <span style={s.spacer} />
      <span style={s.count}>
        {isCapped(group)
          ? t("callerCountCapped", { shown: group.callers.length, total: group.total_callers })
          : t("callerCount", { count: group.total_callers })}
      </span>
    </button>
  );
}

/**
 * Expanded content of a group: callers, endpoints and cron jobs.
 * @param props Group and link context.
 * @returns The body element.
 */
function GroupBody({
  group,
  repoFullName,
  linkSha,
}: {
  group: DownstreamImpact;
  repoFullName: string | null;
  linkSha: string;
}) {
  const t = useTranslations("blast");
  return (
    <div style={s.groupBody}>
      <ul style={s.callers}>
        {group.callers.map((caller) => (
          <CallerRow
            key={`${caller.file}:${caller.line}:${caller.name}`}
            caller={caller}
            repoFullName={repoFullName}
            linkSha={linkSha}
          />
        ))}
      </ul>
      {group.endpoints_affected.length > 0 && (
        <ul style={s.chips} aria-label={t("endpoints")}>
          {group.endpoints_affected.map((endpoint) => (
            <li key={endpoint} className="mono" style={s.chipEndpoint}>
              {endpoint}
            </li>
          ))}
        </ul>
      )}
      {group.crons_affected.length > 0 && (
        <ul style={s.chips} aria-label={t("crons")}>
          {group.crons_affected.map((cron) => (
            <li key={cron} className="mono" style={s.chipCron}>
              {cron}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One caller line, linked to GitHub when the repo is known.
 * @param props Caller and link context.
 * @returns The list item.
 */
function CallerRow({
  caller,
  repoFullName,
  linkSha,
}: {
  caller: BlastCaller;
  repoFullName: string | null;
  linkSha: string;
}) {
  const t = useTranslations("blast");
  const location = `${caller.file}:${caller.line}`;
  return (
    <li style={s.caller}>
      <span style={s.callerArrow} aria-hidden="true">
        <Icon.CornerDownRight size={13} />
      </span>
      {repoFullName ? (
        <a
          className="mono"
          style={s.link}
          href={githubBlobUrl(repoFullName, linkSha, caller.file, caller.line)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("openOnGithub", { location })}
        >
          {location}
        </a>
      ) : (
        <span className="mono">{location}</span>
      )}
      <span className="mono" style={s.callerName}>
        {caller.name}
      </span>
    </li>
  );
}
