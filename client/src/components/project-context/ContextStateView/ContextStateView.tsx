import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ContextDocumentList } from "@devdigest/shared";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useContextRescan } from "@/lib/hooks/project-context";
import { ResyncHint } from "./_components/ResyncHint";
import { s } from "./styles";

/** Placeholder rows while the list loads. */
const SKELETON_ROWS = 4;

/** The slice of a React Query result the state view needs. */
export interface ContextListQuery {
  data: ContextDocumentList | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

/**
 * Picks the state of a document list: loading, inline error with Retry, no repo, no clone (text only),
 * empty folders, truncated notice, and the Rescan and Resync hint while a clone exists. The document rows or
 * preview are passed as `children` and shown when there is something to list. It owns the rescan mutation
 * and a persistent polite live region (in every state) that announces the new document count, so the
 * announcement survives the hint unmounting when the clone turns out to be gone.
 * @param props.repoId Selected repository id, or null.
 * @param props.noRepos True when the workspace has no connected repo.
 * @param props.query The document list query (merge other queries into it to share loading and error).
 * @param props.hasExtraRows True when `children` still has rows to show with an empty list, e.g. attachments.
 * @param props.children The list content.
 * @returns The state or the content.
 */
export function ContextStateView({
  repoId,
  noRepos,
  query,
  hasExtraRows = false,
  children,
}: {
  repoId: string | null;
  noRepos: boolean;
  query: ContextListQuery;
  hasExtraRows?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("context.state");
  const router = useRouter();
  const rescan = useContextRescan();
  const [announcement, setAnnouncement] = useState("");

  /**
   * Starts a rescan; the announcement is cleared first so an identical message is read out again.
   * @param id Repository id.
   */
  const startRescan = (id: string) => {
    if (rescan.isPending) return;
    setAnnouncement("");
    rescan.mutate(id, {
      onSuccess: (updated) => setAnnouncement(t("rescanDone", { count: updated.documents.length })),
    });
  };

  const live = (
    <p role="status" aria-live="polite" className="sr-only">
      {announcement}
    </p>
  );

  if (noRepos) {
    return (
      <>
        <EmptyState
          icon="Folder"
          title={t("noRepo.title")}
          body={t("noRepo.body")}
          cta={t("noRepo.cta")}
          onCta={() => router.push("/onboarding")}
        />
        {live}
      </>
    );
  }
  if (query.isLoading || !repoId) {
    return (
      <>
        <div role="status" aria-busy="true" aria-label={t("loading")} style={s.loading}>
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <Skeleton key={i} height={40} />
          ))}
        </div>
        {live}
      </>
    );
  }
  if (query.isError || !query.data) {
    return (
      <>
        <ErrorState
          title={t("loadError")}
          body={query.error instanceof ApiError ? query.error.message : undefined}
          onRetry={() => void query.refetch()}
        />
        {live}
      </>
    );
  }

  const list = query.data;
  if (list.state === "no_clone") {
    return (
      <>
        <EmptyState title={t("noClone.title")} body={t("noClone.body")} />
        {hasExtraRows && children}
        {live}
      </>
    );
  }

  const empty = list.documents.length === 0 && !hasExtraRows;
  return (
    <>
      {list.truncated && (
        <p role="status" style={s.notice}>
          {t("truncated", { count: list.documents.length })}
        </p>
      )}
      {empty ? (
        <EmptyState
          icon="Folder"
          title={t("empty.title", { folders: list.folders.map((f) => `${f}/`).join(", ") })}
          body={t("empty.body")}
        />
      ) : (
        children
      )}
      <ResyncHint repoId={repoId} onRescan={() => startRescan(repoId)} isRescanning={rescan.isPending} />
      {live}
    </>
  );
}
