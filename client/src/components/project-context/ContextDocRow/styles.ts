import type { CSSProperties } from "react";

/** Styles of ContextDocRow (design: docs/design/context_docs.jsx ContextDocRow). */
export const s = {
  row: (attached: boolean, compact: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 11,
    padding: compact ? "8px 10px" : "10px 12px",
    borderRadius: 7,
    border: "1px solid var(--border)",
    background: attached ? "var(--bg-hover)" : "var(--bg-elevated)",
  }),
  checkbox: {
    width: 16,
    height: 16,
    flexShrink: 0,
    margin: 0,
    accentColor: "var(--accent)",
    cursor: "pointer",
  } satisfies CSSProperties,
  path: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    fontWeight: 600,
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  via: { fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  size: { fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  statusLabel: (status: "missing" | "too_large" | "unreadable"): CSSProperties => ({
    color: status === "missing" ? "var(--warn)" : "var(--text-secondary)",
    background: status === "missing" ? "var(--warn-bg)" : "var(--bg-hover)",
  }),
} as const;
