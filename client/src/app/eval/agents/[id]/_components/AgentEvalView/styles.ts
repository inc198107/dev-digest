import type { CSSProperties } from "react";

/** Co-located styles of the agent eval page. */
export const s = {
  page: { padding: "24px 32px 44px", maxWidth: 1200, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" } satisfies CSSProperties,
  titleBlock: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flex: 1 } satisfies CSSProperties,
  h1: { fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", overflowWrap: "anywhere" } satisfies CSSProperties,
  model: { fontSize: 13, color: "var(--text-muted)", overflowWrap: "anywhere" } satisfies CSSProperties,
  selector: { display: "block", width: 220 } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", textDecoration: "underline" } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Run-eval button with its blocked reason underneath, so the hint never widens the header row. */
  runAction: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 } satisfies CSSProperties,
};
