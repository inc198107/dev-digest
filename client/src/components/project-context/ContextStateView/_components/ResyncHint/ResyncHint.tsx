import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useContextResync } from "@/lib/hooks/project-context";
import { s } from "../../styles";

/**
 * Hint that upstream document changes appear after a resync, with the Resync action. The document list
 * reloads on its own once the resync finishes.
 * @param props.repoId Repository id.
 * @returns The hint bar.
 */
export function ResyncHint({ repoId }: { repoId: string }) {
  const t = useTranslations("context.state");
  const { start, isPending, isWaiting, timedOut } = useContextResync(repoId);
  const busy = isPending || isWaiting;
  return (
    <div style={s.resync}>
      <span style={s.resyncText} role={timedOut ? "status" : undefined}>
        {timedOut ? t("resyncTimedOut") : t("resyncHint")}
      </span>
      <Button kind="secondary" size="sm" icon="RefreshCw" onClick={start} loading={busy}>
        {busy ? t("resyncing") : t("resync")}
      </Button>
    </div>
  );
}
