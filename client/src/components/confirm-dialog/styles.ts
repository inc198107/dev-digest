import type { CSSProperties } from "react";

/** Styles of ConfirmDialog. */
export const s = {
  body: { padding: "16px 24px", display: "flex", flexDirection: "column", gap: 10, fontSize: 14 } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
