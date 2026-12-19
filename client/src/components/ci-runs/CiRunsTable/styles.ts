import type { CSSProperties } from "react";

export const styles = {
  scroll: { position: "relative", overflowX: "auto" } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 } satisfies CSSProperties,
  th: {
    textAlign: "left",
    padding: "8px 12px",
    fontSize: 11.5,
    fontWeight: 600,
    color: "var(--text-secondary)",
    borderBottom: "1px solid var(--border)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  td: {
    padding: "10px 12px",
    borderBottom: "1px solid var(--border)",
    verticalAlign: "top",
  } satisfies CSSProperties,
  row: { cursor: "pointer" } satisfies CSSProperties,
  timeBtn: {
    background: "none",
    border: "none",
    padding: 0,
    color: "var(--accent)",
    font: "inherit",
    cursor: "pointer",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  prCell: { maxWidth: 280 } satisfies CSSProperties,
  prLink: {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "inherit",
  } satisfies CSSProperties,
  mono: { fontFamily: "var(--font-mono, monospace)" } satisfies CSSProperties,
  inline: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  reason: { display: "block", fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 } satisfies CSSProperties,
  muted: { color: "var(--text-secondary)" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "center", padding: 16 } satisfies CSSProperties,
};
