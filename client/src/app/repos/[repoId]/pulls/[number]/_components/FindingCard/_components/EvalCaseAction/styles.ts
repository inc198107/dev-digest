import type { CSSProperties } from "react";

/** Co-located styles for EvalCaseAction. */
export const s = {
  wrap: {
    display: "inline-flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 6,
  } satisfies CSSProperties,
  blocked: { opacity: 0.6, cursor: "not-allowed" } satisfies CSSProperties,
  link: {
    display: "inline-flex",
    alignItems: "center",
    padding: "5px 9px",
    fontSize: 12.5,
    fontWeight: 500,
    borderRadius: 6,
    border: "1px solid var(--border-strong)",
    color: "var(--accent)",
    background: "var(--bg-elevated)",
    textDecoration: "none",
  } satisfies CSSProperties,
  error: { fontSize: 12, color: "var(--crit)" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
} as const;
