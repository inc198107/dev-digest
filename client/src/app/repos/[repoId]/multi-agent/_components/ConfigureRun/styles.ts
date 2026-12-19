import type { CSSProperties } from "react";

/** Co-located styles of the Configure run page. */
export const s = {
  page: { display: "flex", flexDirection: "column", gap: 20, maxWidth: 860, margin: "0 auto", padding: "24px 32px 44px" } satisfies CSSProperties,
  title: { margin: 0, fontSize: 22, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  step: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 18,
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  stepHeader: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  stepTitle: { margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
  notice: { margin: 0, fontSize: 13, color: "var(--warn)" } satisfies CSSProperties,
  link: { fontSize: 14, color: "var(--accent-text)" } satisfies CSSProperties,
  bulk: { display: "flex", gap: 8 } satisfies CSSProperties,
  cards: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" } satisfies CSSProperties,
  total: { fontSize: 13.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  hint: { fontSize: 12.5, color: "var(--warn)" } satisfies CSSProperties,
  actions: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 } satisfies CSSProperties,
};
