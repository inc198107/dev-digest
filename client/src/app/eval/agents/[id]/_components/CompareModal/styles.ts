import type { CSSProperties } from "react";

/** Co-located styles of the Compare modal. */
export const s = {
  body: { padding: "16px 24px 20px", display: "flex", flexDirection: "column", gap: 18, fontSize: 13 } satisfies CSSProperties,
  state: { padding: "28px 24px", fontSize: 13, color: "var(--text-secondary)", display: "flex", gap: 12, alignItems: "center" } satisfies CSSProperties,
  stateError: { padding: "28px 24px", fontSize: 13, color: "var(--crit)", display: "flex", gap: 12, alignItems: "center" } satisfies CSSProperties,
  topRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  muted: { color: "var(--text-secondary)" } satisfies CSSProperties,
  switchGroup: { display: "inline-flex", gap: 6, alignItems: "center" } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse" } satisfies CSSProperties,
  th: { textAlign: "left", fontSize: 12, fontWeight: 600, color: "var(--text-muted)", padding: "6px 10px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  td: { padding: "8px 10px", borderBottom: "1px solid var(--border)", fontVariantNumeric: "tabular-nums" } satisfies CSSProperties,
  /** Row header (metric name): a `<th>` centres by default, so it is aligned with its column head. */
  rowHead: {
    padding: "8px 10px",
    borderBottom: "1px solid var(--border)",
    textAlign: "left",
    fontWeight: 500,
  } satisfies CSSProperties,
  section: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  h3: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  caseRow: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  caseName: { overflowWrap: "anywhere", flex: "1 1 200px" } satisfies CSSProperties,
  arrow: { color: "var(--text-muted)" } satisfies CSSProperties,
  diff: {
    maxHeight: 280,
    overflow: "auto",
    border: "1px solid var(--border)",
    borderRadius: 6,
    background: "var(--bg-surface)",
    fontFamily: "var(--font-mono, monospace)",
    fontSize: 12,
  } satisfies CSSProperties,
  diffLine: { display: "flex", gap: 8, padding: "1px 10px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" } satisfies CSSProperties,
  diffAdd: { background: "var(--ok-bg)" } satisfies CSSProperties,
  diffDel: { background: "var(--crit-bg)" } satisfies CSSProperties,
  diffSkip: { padding: "2px 10px", color: "var(--text-muted)", fontStyle: "italic" } satisfies CSSProperties,
  diffMark: { flex: "0 0 12px", color: "var(--text-muted)" } satisfies CSSProperties,
};
