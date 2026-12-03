/**
 * BlastGraph - static SVG of the blast map in three columns: changed symbol, its callers,
 * affected endpoints and cron jobs. No interaction and no dependencies; the layout is computed from
 * the response by `buildGraphLayout`.
 */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import { LABEL_CHARS, LEGEND, NODE_STYLE, SWATCH_STYLE, GRAPH } from "./constants";
import { buildGraphLayout, edgePath, truncate } from "./helpers";
import type { GraphNode } from "./helpers";
import { s } from "../../styles";

interface BlastGraphProps {
  blast: BlastRadius;
}

/**
 * Static SVG graph with a legend.
 * @param props Blast map.
 * @returns The graph element, or an empty note without downstream callers.
 */
export function BlastGraph({ blast }: BlastGraphProps) {
  const t = useTranslations("blast");
  const layout = React.useMemo(() => buildGraphLayout(blast), [blast]);

  if (blast.downstream.length === 0) {
    return <p style={s.muted}>{t("graph.empty")}</p>;
  }

  return (
    <div style={s.graphWrap}>
      <svg
        role="img"
        aria-label={t("graph.ariaLabel")}
        viewBox={`0 0 ${GRAPH.width} ${layout.height}`}
        width="100%"
        style={s.graphSvg}
      >
        <g fill="none">
          {layout.edges.map((edge) => (
            <path
              key={edge.id}
              d={edgePath(edge)}
              style={edge.dashed ? s.graphEdgeDashed : s.graphEdge}
            />
          ))}
        </g>
        {layout.nodes.map((node) => (
          <Node key={node.id} node={node} />
        ))}
      </svg>
      <ul style={s.legend} aria-label={t("graph.legend.label")}>
        {LEGEND.map((kind) => (
          <li key={kind} style={s.legendItem}>
            <span style={SWATCH_STYLE[kind]} aria-hidden="true" />
            {t(`graph.legend.${kind}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * One graph node: rectangle plus truncated label.
 * @param props The laid-out node.
 * @returns The SVG group.
 */
function Node({ node }: { node: GraphNode }) {
  const top = node.y - GRAPH.nodeHeight / 2;
  return (
    <g data-node-kind={node.kind}>
      <title>{node.label}</title>
      <rect
        x={node.x}
        y={top}
        width={node.width}
        height={GRAPH.nodeHeight}
        rx={5}
        style={NODE_STYLE[node.kind]}
      />
      <text
        x={node.x + GRAPH.textInset}
        y={node.y}
        dominantBaseline="central"
        className="mono"
        style={s.graphLabel}
      >
        {truncate(node.label, LABEL_CHARS[node.kind])}
      </text>
    </g>
  );
}
