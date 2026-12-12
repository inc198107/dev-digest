import type { CSSProperties } from "react";
import { AGENT_ROW_COLS } from "./constants";

/** Co-located styles for EvalOverview, AgentRow and RecentRuns. */
export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1100, margin: "0 auto" } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 20 } satisfies CSSProperties,
  h2: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", margin: "24px 0 10px" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 8, listStyle: "none", padding: 0, margin: 0 } satisfies CSSProperties,
  rowLink: {
    display: "grid",
    gridTemplateColumns: AGENT_ROW_COLS,
    alignItems: "center",
    gap: 14,
    padding: "12px 16px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
    textDecoration: "none",
  } satisfies CSSProperties,
  cell: { minWidth: 0 } satisfies CSSProperties,
  name: {
    display: "block",
    fontSize: 14,
    fontWeight: 600,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  model: {
    display: "block",
    fontSize: 12,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  headline: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  metric: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 2,
    fontSize: 13,
    fontVariantNumeric: "tabular-nums",
  } satisfies CSSProperties,
  /** Caption above a headline metric value, so the three numbers of a row are told apart. */
  metricLabel: { fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    padding: "6px 10px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  td: { padding: "8px 10px", borderBottom: "1px solid var(--border)", fontVariantNumeric: "tabular-nums" } satisfies CSSProperties,
  muted: { color: "var(--text-muted)", fontSize: 13 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  emptyLink: { color: "var(--accent)", textDecoration: "underline" } satisfies CSSProperties,
};
