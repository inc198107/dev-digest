import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  option: { display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, lineHeight: 1.5 } satisfies CSSProperties,
  optionTitle: { display: "flex", gap: 8, alignItems: "center", fontWeight: 600 } satisfies CSSProperties,
  muted: { fontSize: 12.5, color: "var(--text-secondary)", margin: 0 } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" } satisfies CSSProperties,
  reason: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  problem: { fontSize: 12.5, color: "var(--crit)", margin: 0 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 20, fontSize: 13, lineHeight: 1.7 } satisfies CSSProperties,
  heading: { fontSize: 14, fontWeight: 600, margin: 0 } satisfies CSSProperties,
} as const;
