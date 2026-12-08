import type { CSSProperties } from "react";

/** Styles of SerializesAsPreview (design: docs/design/context_docs.jsx "Serializes as" block). */
export const s = {
  root: { marginTop: 18 } satisfies CSSProperties,
  title: {
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: "0.05em",
    color: "var(--text-muted)",
    textTransform: "uppercase",
    margin: "0 0 6px",
  } satisfies CSSProperties,
  pre: {
    margin: 0,
    padding: "10px 12px",
    borderRadius: 7,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    color: "var(--text-secondary)",
    fontSize: 12,
    lineHeight: 1.6,
    overflowX: "auto",
  } satisfies CSSProperties,
  line: { display: "block" } satisfies CSSProperties,
  headingRow: { display: "flex", alignItems: "baseline", gap: 10 } satisfies CSSProperties,
  subtotal: { color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
