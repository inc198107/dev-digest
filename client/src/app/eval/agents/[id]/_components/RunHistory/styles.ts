import type { CSSProperties } from "react";

/** Co-located styles of the run history table. */
export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  title: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", flex: 1 } satisfies CSSProperties,
  /**
   * `position: relative` makes this the containing block of the sr-only header labels: without it
   * they are positioned against an outer box, escape the horizontal scroll and widen the whole page.
   */
  scroll: {
    position: "relative",
    overflowX: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    fontSize: 12,
    fontWeight: 600,
    color: "var(--text-muted)",
    padding: "8px 10px",
    borderBottom: "1px solid var(--border)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  td: { padding: "8px 10px", borderBottom: "1px solid var(--border)", verticalAlign: "top", fontVariantNumeric: "tabular-nums" } satisfies CSSProperties,
  rowOpen: { background: "var(--bg-hover)" } satisfies CSSProperties,
  nowrap: { whiteSpace: "nowrap" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  reviewed: { display: "block", fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
};
