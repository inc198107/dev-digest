/* ReviewFocusCard — where the reviewer should read first, in model order (`path:line — reason`).
   The reason is model text and is rendered as a plain text node. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import type { ReviewFocusItem } from "@devdigest/shared";
import { s } from "./styles";

interface ReviewFocusCardProps {
  /** Items of the shown brief; null renders the skeleton (generation without a stored brief). */
  items: readonly ReviewFocusItem[] | null;
  /** Opens a file of the diff at a line; the Overview decides whether the file is in the loaded set. */
  onOpen: (file: string, line: number) => void;
}

/**
 * @param props.items - Focus items in model order, or null while a first generation is running.
 * @param props.onOpen - Called with the file and line of the clicked item.
 * @returns The full-width Review focus card.
 */
export function ReviewFocusCard({ items, onOpen }: ReviewFocusCardProps) {
  const t = useTranslations("brief");
  const titleId = React.useId();

  return (
    <section aria-labelledby={titleId} style={s.card}>
      <div style={s.header}>
        <span style={s.icon} aria-hidden="true">
          <Icon.ListChecks size={14} />
        </span>
        <h2 id={titleId} style={s.title}>
          {t("reviewFocus.title")}
        </h2>
        {items !== null && (
          <Badge color="var(--accent-text)" bg="var(--accent-bg)">
            {items.length}
          </Badge>
        )}
      </div>
      {items === null ? (
        <div style={s.skeletonStack} role="status" aria-label={t("reviewFocus.loading")}>
          <Skeleton height={14} width="80%" />
          <Skeleton height={14} width="65%" />
          <Skeleton height={14} width="72%" />
        </div>
      ) : items.length === 0 ? (
        <p style={s.muted}>{t("reviewFocus.empty")}</p>
      ) : (
        <ol style={s.list}>
          {items.map((item, i) => (
            <li key={`${i}-${item.file}-${item.line}`}>
              <button type="button" style={s.item} onClick={() => onOpen(item.file, item.line)}>
                <span style={s.arrow} aria-hidden="true">
                  ▸
                </span>
                <span className="mono" style={s.where}>
                  {`${item.file}:${item.line}`}
                </span>
                <span style={s.reason}>{`— ${item.reason}`}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
