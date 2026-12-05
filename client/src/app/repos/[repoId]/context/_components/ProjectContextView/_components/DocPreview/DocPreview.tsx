import { useTranslations } from "next-intl";
import type { ContextDocument } from "@devdigest/shared";
import { Markdown, Skeleton } from "@devdigest/ui";
import { DocTypeBadge } from "@/components/project-context";
import { formatTokenSize } from "@/lib/format-tokens";
import { useContextDocument } from "@/lib/hooks/project-context";
import { s } from "../../styles";

/**
 * Preview panel of the selected document. A readable document shows its rendered markdown (raw HTML is
 * shown as text), path, type, token size and agent usage; a too large or unreadable one shows the
 * path, type, the reason and agent usage only.
 * @param props.repoId Repository id.
 * @param props.doc The selected list entry.
 * @returns The panel.
 */
export function DocPreview({ repoId, doc }: { repoId: string; doc: ContextDocument }) {
  const t = useTranslations("context.page");
  const readable = doc.status === "ok";
  const { data, isLoading, isError } = useContextDocument(repoId, readable ? doc.path : null);

  return (
    <section aria-label={doc.path} style={s.previewPane}>
      <div style={s.previewHead}>
        <span className="mono" style={s.previewPath}>
          {doc.path}
        </span>
        <DocTypeBadge type={doc.type} />
        {readable && data && (
          <span className="mono" style={s.previewMeta}>
            {t("tokens", { size: formatTokenSize(data.tokens) })}
          </span>
        )}
        <span style={s.usedBy}>{t("usedBy", { count: doc.used_by_agents })}</span>
      </div>
      <div style={s.previewBody}>
        {!readable && (
          <p style={s.note}>
            {t(doc.status === "too_large" ? "previewUnavailable.too_large" : "previewUnavailable.unreadable")}
          </p>
        )}
        {readable && isLoading && <Skeleton height={160} />}
        {readable && isError && (
          <p role="alert" style={s.note}>
            {t("previewError")}
          </p>
        )}
        {readable && data && <Markdown doc>{data.text}</Markdown>}
      </div>
    </section>
  );
}
