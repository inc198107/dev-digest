/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES, TARGET_HIGHLIGHT_MS, TARGET_SCROLL_DELAY_MS } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import type { DiffAnnotation } from "../annotations";
import { s, as, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

const NO_ANNOTATIONS: DiffAnnotation[] = [];

/** Annotations anchored to a parsed line, deduplicated by id. */
function annotationsForLine(ln: Line, byKey: Map<string, DiffAnnotation[]>): DiffAnnotation[] {
  if (byKey.size === 0) return NO_ANNOTATIONS;
  const seen = new Set<string>();
  const out: DiffAnnotation[] = [];
  for (const key of keysForLine(ln)) {
    for (const a of byKey.get(key) ?? []) {
      if (!seen.has(a.id)) {
        seen.add(a.id);
        out.push(a);
      }
    }
  }
  return out;
}

export function FileCard({
  file,
  commenting,
  annotations = NO_ANNOTATIONS,
  annotationsVisible = true,
  unmatchedLabel,
  defaultOpen,
  target,
}: {
  file: PrFile;
  /** Deep-link target inside this file: forces the card open, scrolls to the line and highlights it. */
  target?: { file: string; line: number | null };
  commenting?: DiffCommentApi;
  /** Annotations already resolved for this file. */
  annotations?: DiffAnnotation[];
  /** False hides bars, captions, cards and the unmatched block; the dot stays. */
  annotationsVisible?: boolean;
  unmatchedLabel?: string;
  /** Initial open state; omitted keeps the size-based auto-expand. */
  defaultOpen?: boolean;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    defaultOpen ?? (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [highlightLine, setHighlightLine] = React.useState<number | null>(null);
  const hasTarget = !!target;
  const targetLine = target?.line ?? null;

  /** Opens the card (open state is only seeded at mount), then scrolls once its lines are rendered. */
  React.useEffect(() => {
    if (!hasTarget) return;
    setOpen(true);
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    const scrollTimer = setTimeout(() => {
      const row =
        targetLine != null
          ? cardRef.current?.querySelector(`[data-diff-line="RIGHT:${targetLine}"]`)
          : null;
      if (row) {
        row.scrollIntoView({ block: "center" });
        setHighlightLine(targetLine);
        clearTimer = setTimeout(() => setHighlightLine(null), TARGET_HIGHLIGHT_MS);
      } else {
        cardRef.current?.scrollIntoView({ block: "center" });
      }
    }, TARGET_SCROLL_DELAY_MS);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
      setHighlightLine(null);
    };
  }, [hasTarget, targetLine]);

  /** Toggles the card from the header on Enter / Space (a nested control keeps its own keys). */
  const onHeaderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen((o) => !o);
    }
  };

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // Same matching as comment threads: by rendered line key; the rest goes to one end block.
  const { byKey, unmatched } = React.useMemo(() => {
    const rendered = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) rendered.add(k);
    const map = new Map<string, DiffAnnotation[]>();
    const rest: DiffAnnotation[] = [];
    for (const a of annotations) {
      if (!rendered.has(a.key)) {
        rest.push(a);
        continue;
      }
      const list = map.get(a.key) ?? [];
      list.push(a);
      map.set(a.key, list);
    }
    return { byKey: map, unmatched: rest };
  }, [annotations, lines]);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div ref={cardRef} style={hasTarget ? { ...s.fileCard, ...s.fileCardTarget } : s.fileCard}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onHeaderKeyDown}
        style={s.fileHeader}
      >
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {annotations.length > 0 && <span data-testid="file-annotation-dot" style={as.dot} />}
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                annotations={annotationsVisible ? annotationsForLine(ln, byKey) : NO_ANNOTATIONS}
                highlighted={highlightLine != null && ln.kind !== "del" && ln.newNo === highlightLine}
              />
            ))
          )}
          {annotationsVisible && unmatched.length > 0 && (
            <div style={as.unmatched}>
              {unmatchedLabel && <div style={as.unmatchedTitle}>{unmatchedLabel}</div>}
              {unmatched.map((a) => (
                <React.Fragment key={a.id}>{a.render()}</React.Fragment>
              ))}
            </div>
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
        </div>
      )}
    </div>
  );
}
