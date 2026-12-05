import type { CSSProperties } from "react";

/** Styles of DocPreviewDrawer (design: docs/design/context_docs.jsx DocPreviewDrawer). */
export const s = {
  title: { display: "inline-flex", alignItems: "center", gap: 9, minWidth: 0 } satisfies CSSProperties,
  path: { fontSize: 14, overflowWrap: "anywhere" } satisfies CSSProperties,
  subtitle: { display: "inline-flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  tokens: { fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
  actions: { display: "flex", marginBottom: 14 } satisfies CSSProperties,
  body: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-surface)",
    padding: "6px 18px 16px",
  } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
