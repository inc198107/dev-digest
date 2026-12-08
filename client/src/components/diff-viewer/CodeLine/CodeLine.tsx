/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { commentTargetFor, lineKey, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import type { DiffAnnotation } from "../annotations";
import { s, as, lineRowFor, lineSignFor, annotationBarFor } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

const NO_ANNOTATIONS: DiffAnnotation[] = [];

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  annotations = NO_ANNOTATIONS,
  highlighted = false,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  /** Already filtered by visibility; empty draws nothing. */
  annotations?: DiffAnnotation[];
  /** Briefly emphasises the row (deep-link target). */
  highlighted?: boolean;
}) {
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const first = annotations[0];
  const showAdd = hover && !!target && !composing;
  const rowKey = ln.kind === "add" || ln.kind === "ctx" ? lineKey("RIGHT", ln.newNo) : null;
  const rowStyle = {
    ...lineRowFor(ln.kind),
    ...(first ? annotationBarFor(first.color) : null),
    ...(highlighted ? s.lineHighlight : null),
  };

  return (
    <div
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div data-diff-line={rowKey ?? undefined} style={rowStyle}>
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {annotations.map((a) => (
          <span key={a.id} style={{ ...as.caption, color: a.color }}>
            {a.label}
          </span>
        ))}
      </div>

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {annotations.length > 0 && (
        <div style={as.slot}>
          {annotations.map((a) => (
            <React.Fragment key={a.id}>{a.render()}</React.Fragment>
          ))}
        </div>
      )}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
