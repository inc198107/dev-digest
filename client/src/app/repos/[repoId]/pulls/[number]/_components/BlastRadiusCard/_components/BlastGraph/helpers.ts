import type { BlastRadius } from "@devdigest/shared";
import { symbolKey } from "../../helpers";
import { ELLIPSIS, GRAPH, type GraphNodeKind } from "./constants";

/** A positioned node of the blast graph. */
export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  /** Full text (shown in the SVG title). */
  label: string;
  /** Left edge of the node. */
  x: number;
  /** Vertical center of the node. */
  y: number;
  width: number;
}

/** A directed edge between two graph nodes. */
export interface GraphEdge {
  id: string;
  from: GraphNode;
  to: GraphNode;
  /** Symbol-to-endpoint/cron edges; the contract has no per-caller attribution for these. */
  dashed: boolean;
}

/** Positioned nodes and edges plus the total drawing height. */
export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  height: number;
}

/**
 * Cuts a label to a character budget.
 * @param text Full label.
 * @param max Characters kept, ellipsis included.
 * @returns The text itself when it fits, else a shortened copy ending in an ellipsis.
 */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - ELLIPSIS.length)}${ELLIPSIS}`;
}

/**
 * Assigns vertical centers: nodes keep the order of their desired position and are pushed down
 * until neighbours are one row apart.
 * @param desired Desired center per node id.
 * @returns Final center per node id.
 */
function spread(desired: Map<string, number>): Map<string, number> {
  const ordered = [...desired.entries()].sort((a, b) => a[1] - b[1]);
  const placed = new Map<string, number>();
  let previous = Number.NEGATIVE_INFINITY;
  for (const [id, want] of ordered) {
    const y = Math.max(want, previous + GRAPH.rowHeight);
    placed.set(id, y);
    previous = y;
  }
  return placed;
}

/**
 * Mean of a list of numbers.
 * @param values Non-empty list.
 * @returns The arithmetic mean.
 */
function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/**
 * Builds the three-column layout from the response: one symbol node per downstream group, one
 * caller node per distinct file+name, one endpoint or cron node per distinct label. Every list
 * is taken as the server returned it (already capped); nothing is cut here.
 *
 * Edges: symbol to each of its callers; symbol to each endpoint/cron it affects. The contract
 * attributes endpoints to the changed symbol, not to a single caller, so those edges start at the
 * symbol node (dashed) instead of inventing a caller attribution.
 * @param blast The blast map.
 * @returns Positioned nodes, edges and the drawing height.
 */
export function buildGraphLayout(blast: BlastRadius): GraphLayout {
  const callerRows = new Map<string, { name: string; file: string; row: number }>();
  const symbolCallers = new Map<string, string[]>();
  for (const group of blast.downstream) {
    const ids: string[] = [];
    for (const caller of group.callers) {
      const id = symbolKey(caller.file, caller.name);
      if (!callerRows.has(id)) callerRows.set(id, { name: caller.name, file: caller.file, row: callerRows.size });
      ids.push(id);
    }
    symbolCallers.set(symbolKey(group.file, group.symbol), ids);
  }

  const top = GRAPH.padding + GRAPH.nodeHeight / 2;
  const callerY = spread(new Map([...callerRows.entries()].map(([id, c]) => [id, top + c.row * GRAPH.rowHeight])));

  const symbolDesired = new Map<string, number>();
  blast.downstream.forEach((group, index) => {
    const id = symbolKey(group.file, group.symbol);
    const ys = (symbolCallers.get(id) ?? []).map((c) => callerY.get(c) ?? top);
    symbolDesired.set(id, ys.length > 0 ? mean(ys) : top + index * GRAPH.rowHeight);
  });
  const symbolY = spread(symbolDesired);

  const targetDesired = new Map<string, number>();
  const targetMeta = new Map<string, { kind: "endpoint" | "cron"; label: string; symbols: string[] }>();
  for (const group of blast.downstream) {
    const sid = symbolKey(group.file, group.symbol);
    const add = (kind: "endpoint" | "cron", label: string) => {
      const id = `${kind}\u0000${label}`;
      const meta = targetMeta.get(id) ?? { kind, label, symbols: [] };
      meta.symbols.push(sid);
      targetMeta.set(id, meta);
    };
    group.endpoints_affected.forEach((e) => add("endpoint", e));
    group.crons_affected.forEach((c) => add("cron", c));
  }
  for (const [id, meta] of targetMeta) {
    targetDesired.set(id, mean(meta.symbols.map((sid) => symbolY.get(sid) ?? top)));
  }
  const targetY = spread(targetDesired);

  const callerX = GRAPH.padding + GRAPH.symbolWidth + (GRAPH.width - 2 * GRAPH.padding - GRAPH.symbolWidth - GRAPH.callerWidth - GRAPH.endpointWidth) / 2;
  const endpointX = GRAPH.width - GRAPH.padding - GRAPH.endpointWidth;

  const symbolNodes = new Map<string, GraphNode>();
  for (const group of blast.downstream) {
    const id = symbolKey(group.file, group.symbol);
    symbolNodes.set(id, {
      id: `symbol:${id}`,
      kind: "symbol",
      label: `${group.symbol}()`,
      x: GRAPH.padding,
      y: symbolY.get(id) ?? top,
      width: GRAPH.symbolWidth,
    });
  }
  const callerNodes = new Map<string, GraphNode>();
  for (const [id, c] of callerRows) {
    callerNodes.set(id, {
      id: `caller:${id}`,
      kind: "caller",
      label: c.name,
      x: callerX,
      y: callerY.get(id) ?? top,
      width: GRAPH.callerWidth,
    });
  }
  const targetNodes = new Map<string, GraphNode>();
  for (const [id, meta] of targetMeta) {
    targetNodes.set(id, {
      id: `${meta.kind}:${meta.label}`,
      kind: meta.kind,
      label: meta.label,
      x: endpointX,
      y: targetY.get(id) ?? top,
      width: GRAPH.endpointWidth,
    });
  }

  const edges: GraphEdge[] = [];
  for (const [sid, callerIds] of symbolCallers) {
    const from = symbolNodes.get(sid);
    if (!from) continue;
    for (const cid of new Set(callerIds)) {
      const to = callerNodes.get(cid);
      if (to) edges.push({ id: `${from.id}>${to.id}`, from, to, dashed: false });
    }
  }
  for (const [tid, meta] of targetMeta) {
    const to = targetNodes.get(tid);
    if (!to) continue;
    for (const sid of new Set(meta.symbols)) {
      const from = symbolNodes.get(sid);
      if (from) edges.push({ id: `${from.id}>${to.id}`, from, to, dashed: true });
    }
  }

  const nodes = [...symbolNodes.values(), ...callerNodes.values(), ...targetNodes.values()];
  const bottom = Math.max(0, ...nodes.map((n) => n.y + GRAPH.nodeHeight / 2));
  return { nodes, edges, height: bottom + GRAPH.padding };
}

/**
 * Cubic curve from the right edge of one node to the left edge of another.
 * @param edge The edge to draw.
 * @returns SVG path data.
 */
export function edgePath(edge: GraphEdge): string {
  const x1 = edge.from.x + edge.from.width;
  const x2 = edge.to.x;
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${edge.from.y} C ${mid} ${edge.from.y}, ${mid} ${edge.to.y}, ${x2} ${edge.to.y}`;
}
