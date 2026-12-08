import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useContextResync } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { s } from "../../styles";

/**
 * Hint that upstream document changes appear after a resync, with the Rescan and Resync actions. Rescan
 * re-reads the clone as it is and is disabled while a resync runs; Resync stays available during a rescan.
 * The document list reloads on its own once the resync finishes.
 * @param props.repoId Repository id.
 * @param props.onRescan Starts a rescan of the repo.
 * @param props.isRescanning True while a rescan request is in flight.
 * @returns The hint bar.
 */
export function ResyncHint({
  repoId,
  onRescan,
  isRescanning,
}: {
  repoId: string;
  onRescan: () => void;
  isRescanning: boolean;
}) {
  const t = useTranslations("context");
  const { repos } = useActiveRepo();
  const { start, isPending, isWaiting, timedOut } = useContextResync(repoId);
  const busy = isPending || isWaiting;
  const repo = repos.find((r) => r.id === repoId)?.full_name ?? t("page.repoFallback");
  return (
    <div style={s.resync}>
      <span style={s.resyncText} role={timedOut ? "status" : undefined}>
        {timedOut ? t("state.resyncTimedOut") : t("state.resyncHint")}
      </span>
      <Button
        kind="secondary"
        size="sm"
        icon="FileText"
        onClick={onRescan}
        loading={isRescanning}
        disabled={busy}
        aria-busy={isRescanning}
        aria-label={t("state.rescanLabel", { repo })}
      >
        {t("state.rescan")}
      </Button>
      <Button kind="secondary" size="sm" icon="RefreshCw" onClick={start} loading={busy}>
        {busy ? t("state.resyncing") : t("state.resync")}
      </Button>
    </div>
  );
}
