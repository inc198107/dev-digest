import type { CSSProperties } from "react";

/** Co-located styles for one eval case row. */
export const s = {
  row: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
    padding: "10px 12px",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  main: { flex: "1 1 280px", minWidth: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  line: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } satisfies CSSProperties,
  name: { fontSize: 13.5, fontWeight: 600, wordBreak: "break-word" } satisfies CSSProperties,
  more: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  summary: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  error: { flexBasis: "100%", fontSize: 12.5, color: "var(--crit)" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
} as const;
