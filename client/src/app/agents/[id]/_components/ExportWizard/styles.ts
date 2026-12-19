import type { CSSProperties } from "react";

export const s = {
  stepper: { padding: "14px 24px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  body: { padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  reason: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
