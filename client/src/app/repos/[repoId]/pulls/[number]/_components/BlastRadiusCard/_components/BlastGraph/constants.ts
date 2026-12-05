import { s } from "../../styles";

/** Kind of a node in the blast graph. */
export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

/** Layout and truncation numbers of the static blast graph (SVG user units). */
export const GRAPH = {
  /** Total drawing width; the SVG scales to its container through the viewBox. */
  width: 760,
  padding: 12,
  nodeHeight: 24,
  /** Vertical distance between two node centers in a column. */
  rowHeight: 32,
  symbolWidth: 170,
  callerWidth: 210,
  endpointWidth: 230,
  /** Horizontal text inset inside a node. */
  textInset: 8,
  /** Characters of a label kept before it is cut with an ellipsis (the full text stays in <title>). */
  symbolChars: 22,
  callerChars: 28,
  endpointChars: 30,
} as const;

/** Ellipsis appended to a truncated label. */
export const ELLIPSIS = "…";

/** Characters kept per node kind before a label is truncated. */
export const LABEL_CHARS: Record<GraphNodeKind, number> = {
  symbol: GRAPH.symbolChars,
  caller: GRAPH.callerChars,
  endpoint: GRAPH.endpointChars,
  cron: GRAPH.endpointChars,
};

/** Node rectangle style per kind. */
export const NODE_STYLE = {
  symbol: s.graphNodeSymbol,
  caller: s.graphNodeCaller,
  endpoint: s.graphNodeEndpoint,
  cron: s.graphNodeCron,
} as const;

/** Legend swatch style per kind. */
export const SWATCH_STYLE = {
  symbol: s.legendSwatchSymbol,
  caller: s.legendSwatchCaller,
  endpoint: s.legendSwatchEndpoint,
  cron: s.legendSwatchCron,
} as const;

/** Legend entries in display order. */
export const LEGEND: readonly GraphNodeKind[] = ["symbol", "caller", "endpoint", "cron"];

