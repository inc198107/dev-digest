"use client";

import React from "react";
import { TextInput } from "@devdigest/ui";
import { useNow, useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { ContextStateView, DocTypeBadge } from "@/components/project-context";
import { RepoNotFound } from "@/components/repo-not-found";
import { formatTokenSize } from "@/lib/format-tokens";
import { useContextDocuments } from "@/lib/hooks/project-context";
import { agoSince } from "@/lib/relative-time";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { DocPreview } from "./_components/DocPreview";
import { filterDocuments, isPlaceholderRepo, statusLabelKey } from "./helpers";
import { s } from "./styles";

/** How often the "refreshed … ago" text updates (ms). */
const NOW_REFRESH_MS = 60_000;

/**
 * Project Context page of a repo: a searchable list of its markdown documents and a preview panel.
 * Read-only; loading, error, empty and no-clone states come from the shared state view.
 * @param props.repoId Repository id from the route.
 * @returns The page content inside the app shell.
 */
export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("context");
  const now = useNow({ updateInterval: NOW_REFRESH_MS });
  const { activeRepo, repos, reposLoaded } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId) || isPlaceholderRepo(repoId);
  const query = useContextDocuments(repoNotFound ? null : repoId);
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState<string | null>(null);

  const crumb = [{ label: t("page.crumb") }];
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  const list = query.data;
  const documents = list?.documents ?? [];
  const visible = filterDocuments(documents, search);
  const selectedDoc = documents.find((d) => d.path === selected) ?? null;
  const ago = list ? agoSince(list.generated_at, now) : null;

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <div style={s.header}>
          <h1 style={s.title}>{t("page.heading")}</h1>
          <p style={s.subtitle}>
            {t("page.subtitle", { repo: activeRepo?.full_name ?? activeRepo?.name ?? t("page.repoFallback") })}
          </p>
        </div>
        <ContextStateView
          repoId={repoId}
          noRepos={reposLoaded && repos.length === 0}
          query={query}
        >
          <div style={s.body}>
            <div style={s.listPane}>
              <div style={s.search}>
                <label htmlFor="context-search" style={s.searchLabel}>
                  {t("page.searchLabel")}
                </label>
                <TextInput id="context-search" value={search} placeholder={t("page.searchPlaceholder")} onChange={setSearch} />
              </div>
              <div style={s.list}>
                {visible.length === 0 && <p style={s.noMatches}>{t("page.noMatches")}</p>}
                {visible.map((d) => {
                  const labelKey = statusLabelKey(d.status);
                  return (
                    <button
                      key={d.path}
                      type="button"
                      style={s.item(d.path === selected)}
                      aria-pressed={d.path === selected}
                      onClick={() => setSelected(d.path)}
                    >
                      <span className="mono" style={s.itemPath}>
                        {d.path}
                      </span>
                      <DocTypeBadge type={d.type} />
                      {labelKey !== null ? (
                        <span style={s.itemMeta}>{t(`row.status.${labelKey}`)}</span>
                      ) : (
                        d.tokens !== null && (
                          <span className="mono tnum" style={s.itemMeta}>
                            {formatTokenSize(d.tokens)}
                          </span>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
              {list && ago && (
                <div style={s.footer}>
                  <span style={s.dot} />
                  {t("page.footer", {
                    count: documents.length,
                    tokens: formatTokenSize(list.total_tokens),
                    ago: t(`page.ago.${ago.unit}`, { count: ago.count }),
                  })}
                </div>
              )}
            </div>
            {selectedDoc ? (
              <DocPreview key={selectedDoc.path} repoId={repoId} doc={selectedDoc} />
            ) : (
              <div style={s.previewBody}>
                <p style={s.note}>{t("page.selectPrompt")}</p>
              </div>
            )}
          </div>
        </ContextStateView>
      </div>
    </AppShell>
  );
}
