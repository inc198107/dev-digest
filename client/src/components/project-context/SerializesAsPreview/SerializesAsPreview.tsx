import React from "react";
import { useTranslations } from "next-intl";
import type { ContextOutlineGroup } from "@devdigest/shared";
import { formatTokenSize } from "@/lib/format-tokens";
import { s } from "./styles";

/**
 * The "Serializes as" block of the agent Context tab and the skill Project context tab: what a review
 * run would put into its `## Project context` section, as plain text (group headings with a token
 * subtotal, then one `- <path>` line per document). Headings and paths are shown as the API sent them.
 * @param props.outline Groups in prompt order; an empty list renders nothing.
 * @returns The block, or null when there is nothing to serialize.
 */
export function SerializesAsPreview({ outline }: { outline: ContextOutlineGroup[] }) {
  const t = useTranslations("context.preview");
  const titleId = React.useId();
  if (outline.length === 0) return null;
  return (
    <section style={s.root} aria-labelledby={titleId}>
      <h3 id={titleId} style={s.title}>
        {t("label")}
      </h3>
      <pre className="mono" style={s.pre}>
        <span style={s.line}>## Project context</span>
        {outline.map((g) => (
          <React.Fragment key={g.type}>
            <span style={{ ...s.line, ...s.headingRow }}>
              <span>{`### ${g.heading}`}</span>
              <span style={s.subtotal}>{t("groupTokens", { tokens: formatTokenSize(g.tokens) })}</span>
            </span>
            {g.paths.map((path) => (
              <span key={path} style={s.line}>
                {`- ${path}`}
              </span>
            ))}
          </React.Fragment>
        ))}
      </pre>
    </section>
  );
}
