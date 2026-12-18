import type { CSSProperties } from "react";

export const s = {
  card: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    padding: "12px 14px",
    borderRadius: 8,
    border: "1px solid var(--accent)",
    background: "var(--accent-bg)",
  } satisfies CSSProperties,
  cardTitle: { fontSize: 14, fontWeight: 600 } satisfies CSSProperties,
  cardDesc: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  label: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", display: "block", marginBottom: 8 } satisfies CSSProperties,
  message: { fontSize: 13, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  error: { color: "var(--crit)" } satisfies CSSProperties,
  info: { color: "var(--text-secondary)" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  facts: { display: "flex", gap: 24, fontSize: 13, margin: 0 } satisfies CSSProperties,
  factLabel: { color: "var(--text-muted)", marginRight: 6 } satisfies CSSProperties,
  group: { border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  radio: { display: "flex", alignItems: "center", gap: 8, fontSize: 13 } satisfies CSSProperties,
} as const;
