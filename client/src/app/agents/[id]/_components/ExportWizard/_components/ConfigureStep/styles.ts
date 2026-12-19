import type { CSSProperties } from "react";

export const s = {
  section: { display: "flex", flexDirection: "column", gap: 8, border: "none", padding: 0, margin: 0 } satisfies CSSProperties,
  heading: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", padding: 0, marginBottom: 4 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10, fontSize: 13, flexWrap: "wrap" } satisfies CSSProperties,
  muted: { color: "var(--text-muted)", fontSize: 12.5 } satisfies CSSProperties,
  mono: { fontFamily: "var(--font-mono, monospace)", fontSize: 13 } satisfies CSSProperties,
  note: { fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5, margin: 0 } satisfies CSSProperties,
} as const;
