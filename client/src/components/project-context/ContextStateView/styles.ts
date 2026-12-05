import type { CSSProperties } from "react";

/** Styles of ContextStateView and its resync bar. */
export const s = {
  loading: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  notice: {
    fontSize: 12.5,
    color: "var(--text-secondary)",
    padding: "8px 12px",
    marginBottom: 10,
    borderRadius: 7,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  resync: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  resyncText: { flex: 1 } satisfies CSSProperties,
} as const;
