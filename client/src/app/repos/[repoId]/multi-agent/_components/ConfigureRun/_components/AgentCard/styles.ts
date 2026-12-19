import type { CSSProperties } from "react";

/** Co-located styles of one agent card on the Configure run page. */
export const s = {
  card: (checked: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    padding: "10px 12px",
    border: "1px solid " + (checked ? "var(--accent)" : "var(--border)"),
    borderRadius: 8,
    background: "var(--bg-elevated)",
  }),
  body: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 } satisfies CSSProperties,
  desc: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  estimate: { fontSize: 12.5, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
};
