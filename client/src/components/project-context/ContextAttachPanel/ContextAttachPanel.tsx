import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, SelectInput } from "@devdigest/ui";
import { formatTokenSize } from "@/lib/format-tokens";
import { useContextDocuments } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { CONTEXT_TOKEN_SOFT_CAP } from "../constants";
import { ContextDocRow } from "../ContextDocRow";
import { ContextStateView } from "../ContextStateView";
import { DocPreviewDrawer } from "../DocPreviewDrawer";
import { SerializesAsPreview } from "../SerializesAsPreview";
import { attachCounts, buildRows, matchesQuery, nextPaths } from "../helpers";
import { s } from "./styles";
import { useOwnerContext, type ContextOwner } from "./useOwnerContext";

/**
 * Whole content of the agent "Context" tab and the skill "Project context" tab: repo selector, search,
 * the document list with attach checkboxes, inherited documents (agents), the token total with the soft-cap
 * warning, the preview drawer and the shared list states. Check and uncheck save at once (optimistic).
 * @param props.owner The agent or skill whose attachments are edited.
 * @returns The tab content.
 */
export function ContextAttachPanel({ owner }: { owner: ContextOwner }) {
  const t = useTranslations("context.panel");
  const { repos, repoId: activeRepoId, reposLoaded } = useActiveRepo();
  const [chosenRepoId, setChosenRepoId] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);

  const repoId = chosenRepoId ?? activeRepoId;
  const list = useContextDocuments(repoId);
  const own = useOwnerContext(owner, repoId);
  const isAgent = owner.kind === "agent";

  const documents = list.data?.documents ?? [];
  const rows = buildRows(documents, own.attached).filter((r) => matchesQuery(r.path, query));
  const inheritedRows = own.inherited.filter((a) => matchesQuery(a.path, query));
  const counts = attachCounts(documents, own.attached);
  const attachedPaths = own.attached.map((a) => a.path);
  const over = own.totalTokens > CONTEXT_TOKEN_SOFT_CAP;
  const combined = {
    data: list.data,
    isLoading: list.isLoading || own.query.isLoading,
    isError: list.isError || own.query.isError,
    error: list.error ?? own.query.error,
    refetch: () => {
      void list.refetch();
      void own.query.refetch();
    },
  };

  /**
   * @param path The document.
   * @param attach True to attach it as the last entry, false to detach it.
   */
  const setAttached = (path: string, attach: boolean) => own.save(nextPaths(attachedPaths, path, attach));

  return (
    <div style={s.root}>
      <div style={s.header}>
        <h2 style={s.heading}>{isAgent ? t("agentHeading") : t("skillHeading")}</h2>
        {list.data && (
          <Badge color="var(--accent-text)" bg="var(--accent-bg)">
            {isAgent
              ? t("agentCount", { attached: counts.attached, total: counts.total })
              : t("skillCount", { count: counts.attached })}
          </Badge>
        )}
        <div style={s.search}>
          <Icon.Search size={13} />
          <input
            style={s.searchInput}
            aria-label={t("searchLabel")}
            placeholder={t("searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      {!isAgent && <p style={s.note}>{t("skillNote")}</p>}

      <label style={s.repoField}>
        <span style={s.repoLabel}>{t("repoLabel")}</span>
        <SelectInput
          mono={false}
          value={repoId ?? ""}
          onChange={setChosenRepoId}
          options={repos.map((r) => ({ value: r.id, label: r.full_name }))}
        />
      </label>

      <ContextStateView
        repoId={repoId}
        noRepos={reposLoaded && repos.length === 0}
        query={combined}
        hasExtraRows={own.attached.length > 0 || own.inherited.length > 0}
      >
        {rows.length === 0 && inheritedRows.length === 0 ? (
          <p style={s.noMatches}>{t("noMatches")}</p>
        ) : (
          <div style={s.list}>
            {rows.map((row) => (
              <ContextDocRow
                key={row.path}
                row={row}
                onToggle={(path) => setAttached(path, !row.attached)}
                onPreview={setPreviewPath}
                onDetach={(path) => setAttached(path, false)}
              />
            ))}
          </div>
        )}
        {isAgent && inheritedRows.length > 0 && (
          <section style={s.group} aria-label={t("inheritedHeading")}>
            <h3 style={s.groupTitle}>{t("inheritedHeading")}</h3>
            <p style={s.groupNote}>{t("inheritedNote")}</p>
            <div style={s.list}>
              {inheritedRows.map((a) => (
                <ContextDocRow
                  key={`${a.skill_id}:${a.path}`}
                  row={{ path: a.path, type: a.type, tokens: a.tokens, status: a.status, attached: true }}
                  viaSkill={a.skill_name}
                />
              ))}
            </div>
          </section>
        )}
        <SerializesAsPreview outline={own.outline} />
      </ContextStateView>

      {list.data && (
        <div style={s.footer}>
          <span className="mono" style={s.total(over)}>
            {t("total", { tokens: formatTokenSize(own.totalTokens) })}
          </span>
          {over && (
            <Badge color="var(--crit)" bg="var(--crit-bg)" icon="AlertTriangle">
              {t("overCap", { cap: formatTokenSize(CONTEXT_TOKEN_SOFT_CAP) })}
            </Badge>
          )}
        </div>
      )}

      {previewPath !== null && repoId && (
        <DocPreviewDrawer
          repoId={repoId}
          path={previewPath}
          attached={attachedPaths.includes(previewPath)}
          onToggle={() => setAttached(previewPath, !attachedPaths.includes(previewPath))}
          onClose={() => setPreviewPath(null)}
        />
      )}
    </div>
  );
}
