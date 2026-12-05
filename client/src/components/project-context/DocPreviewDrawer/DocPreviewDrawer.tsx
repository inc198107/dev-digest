import { useTranslations } from "next-intl";
import { Button, Drawer, Icon, Markdown, Skeleton } from "@devdigest/ui";
import { useContextDocument } from "@/lib/hooks/project-context";
import { formatTokenSize } from "@/lib/format-tokens";
import { DocTypeBadge } from "../DocTypeBadge";
import { s } from "./styles";

/** Width of the drawer panel (px). */
const DRAWER_WIDTH = 560;

/**
 * Read-only side drawer with the rendered markdown of one document, its type and token size, and an
 * attach toggle in the current state. Focus stays inside while open and Esc closes it. Raw HTML in the
 * document is shown as text, never turned into elements.
 * @param props.repoId Repository id.
 * @param props.path Repo-relative path of the document (status `ok`).
 * @param props.attached Whether the owner has this document attached right now.
 * @param props.onToggle Called to attach or detach the document.
 * @param props.onClose Called to close the drawer.
 * @returns The drawer.
 */
export function DocPreviewDrawer({
  repoId,
  path,
  attached,
  onToggle,
  onClose,
}: {
  repoId: string;
  path: string;
  attached: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("context.drawer");
  const { data, isLoading, isError } = useContextDocument(repoId, path);

  return (
    <Drawer
      trapFocus
      width={DRAWER_WIDTH}
      onClose={onClose}
      title={
        <span style={s.title}>
          <Icon.FileText size={15} />
          <span className="mono" style={s.path}>
            {path}
          </span>
        </span>
      }
      subtitle={
        data && (
          <span style={s.subtitle}>
            <DocTypeBadge type={data.type} />
            <span className="mono" style={s.tokens}>
              {t("tokens", { size: formatTokenSize(data.tokens) })}
            </span>
          </span>
        )
      }
    >
      <div style={s.actions}>
        <Button
          kind={attached ? "secondary" : "primary"}
          size="sm"
          icon={attached ? "Check" : "Plus"}
          aria-pressed={attached}
          onClick={onToggle}
        >
          {attached ? t("attached") : t("attach")}
        </Button>
      </div>
      <div style={s.body}>
        {isLoading && <Skeleton height={160} />}
        {isError && (
          <p role="alert" style={s.note}>
            {t("loadError")}
          </p>
        )}
        {data && <Markdown doc>{data.text}</Markdown>}
      </div>
    </Drawer>
  );
}
