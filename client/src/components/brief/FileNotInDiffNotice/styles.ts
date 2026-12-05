import type { CSSProperties } from "react";

export const s = {
  notice: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    color: "var(--warn)",
    borderRadius: 8,
    padding: "6px 8px 6px 12px",
    fontSize: 13,
  } satisfies CSSProperties,
  text: { flex: 1, overflowWrap: "anywhere" } satisfies CSSProperties,
  link: { color: "var(--accent-text)", fontWeight: 600, whiteSpace: "nowrap" } satisfies CSSProperties,
} as const;
