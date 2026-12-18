import type { CSSProperties } from "react";

/** Co-located styles of the trend chart. */
export const s = {
  root: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  title: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  legend: { display: "flex", gap: 16, fontSize: 12, color: "var(--text-secondary)", flexWrap: "wrap" } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: { width: 10, height: 10, borderRadius: 2, display: "inline-block" } satisfies CSSProperties,
};
