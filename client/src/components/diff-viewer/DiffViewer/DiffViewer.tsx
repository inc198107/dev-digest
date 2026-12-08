/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrFile } from "@/lib/types";
import { type DiffCommentApi } from "../comments";
import type { DiffAnnotationsApi } from "../annotations";
import { s } from "../styles";
import { FileCard } from "../FileCard";

export function DiffViewer({
  files,
  commenting,
  annotations,
  defaultOpen,
  target,
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  annotations?: DiffAnnotationsApi;
  /** Initial open state per file path; omitted keeps the size-based auto-expand. */
  defaultOpen?: (path: string) => boolean;
  /** Deep-link target: the matching card expands, scrolls to the line and highlights it. */
  target?: { file: string; line: number | null } | null;
}) {
  const t = useTranslations("shell");
  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }
  return (
    <div style={s.list}>
      {files.map((f) => (
        <FileCard
          key={f.path}
          file={f}
          commenting={commenting}
          annotations={annotations?.forFile(f.path)}
          annotationsVisible={annotations?.visible}
          unmatchedLabel={annotations?.unmatchedLabel}
          defaultOpen={defaultOpen?.(f.path)}
          target={target && target.file === f.path ? target : undefined}
        />
      ))}
    </div>
  );
}
